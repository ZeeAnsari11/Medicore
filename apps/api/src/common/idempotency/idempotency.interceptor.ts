import {
  CallHandler,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  NestInterceptor,
  OnModuleInit,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import type { Response } from 'express';
import { Connection, Types } from 'mongoose';
import { Observable, catchError, from, mergeMap, of, throwError } from 'rxjs';
import { RequestWithUser } from '../interfaces/request-with-user.interface';

export const IDEMPOTENCY_HEADER = 'idempotency-key';
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** Kept long enough for a phone to come back online after a long trip. */
const TTL_SECONDS = 30 * 24 * 60 * 60;
/** A request still "in progress" after this long most likely died mid-way; the client must decide (see below). */
const STALE_PENDING_MS = 10 * 60 * 1000;

interface ClientOp {
  tenantId: Types.ObjectId;
  key: string;
  method: string;
  path: string;
  status: 'pending' | 'done';
  statusCode?: number;
  response?: unknown;
  createdAt: Date;
}

/**
 * Makes any write safe to send twice. A request carrying an `Idempotency-Key` header (the offline PWA sends its queued
 * operation's id) is recorded before it runs; a repeat of the same key gets the first answer back instead of doing the
 * work again. Writes without the header are untouched.
 *
 * - First time: a `pending` record is inserted (unique per tenant and key), the handler runs, and the record becomes
 *   `done` with the status and body. A failed request removes the record, so the client can fix it and send it again.
 * - Repeat of a finished request: the stored answer is returned and the handler is not called.
 * - Repeat while the first is still running: 425, which the PWA retries later.
 * - Repeat of one that never finished (the server died mid-way): 409 asking the person to check the list, because it
 *   cannot be known whether the first attempt was saved.
 * - The same key reused for a different method or path: 422.
 *
 * Endpoints that already deduplicate atomically inside their transaction (`clientOpId`, cash receipt `batchId`) keep
 * doing so; this guard sits in front of them harmlessly.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor, OnModuleInit {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  private get ops() {
    return this.connection.collection<ClientOp>('client_ops');
  }

  async onModuleInit() {
    await this.ops.createIndexes([
      { key: { tenantId: 1, key: 1 }, unique: true, name: 'tenant_key_unique' },
      { key: { createdAt: 1 }, expireAfterSeconds: TTL_SECONDS, name: 'ttl' },
    ]);
  }

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest<RequestWithUser>();
    const key = req.headers[IDEMPOTENCY_HEADER];
    if (
      !WRITE_METHODS.has(req.method) ||
      typeof key !== 'string' ||
      !key.trim() ||
      !req.user?.tenantId
    )
      return next.handle();
    if (key.length > 128)
      throw new HttpException('Idempotency-Key is too long', HttpStatus.BAD_REQUEST);

    const res = context.switchToHttp().getResponse<Response>();
    const tenantId = new Types.ObjectId(req.user.tenantId);
    const path = (req.originalUrl ?? req.url).split('?')[0];
    const record = { tenantId, key };

    try {
      await this.ops.insertOne({
        tenantId,
        key,
        method: req.method,
        path,
        status: 'pending',
        createdAt: new Date(),
      });
    } catch (err) {
      if ((err as { code?: number }).code !== 11000) throw err;
      const existing = await this.ops.findOne(record);
      if (!existing)
        throw new HttpException('This request is being processed; try again shortly', 425);
      if (existing.method !== req.method || existing.path !== path) {
        throw new HttpException(
          'This Idempotency-Key was already used for a different request',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      if (existing.status === 'done') {
        res.status(existing.statusCode ?? HttpStatus.OK);
        return of(existing.response ?? null);
      }
      if (Date.now() - existing.createdAt.getTime() < STALE_PENDING_MS) {
        throw new HttpException('This request is still being processed; it will be retried', 425);
      }
      throw new HttpException(
        'The server could not confirm whether this was saved. Check the list: discard it if it is there, otherwise retry.',
        HttpStatus.CONFLICT,
      );
    }

    return next.handle().pipe(
      mergeMap((value: unknown) =>
        from(
          this.ops.updateOne(record, {
            $set: { status: 'done', statusCode: res.statusCode, response: value ?? null },
          }),
        ).pipe(mergeMap(() => of(value))),
      ),
      // The write did not happen (its transaction rolled back), so the key is freed for a corrected retry.
      catchError((err: unknown) =>
        from(this.ops.deleteOne(record)).pipe(mergeMap(() => throwError(() => err))),
      ),
    );
  }
}
