import { BadRequestException, CallHandler, ExecutionContext, HttpException } from '@nestjs/common';
import type { Connection } from 'mongoose';
import { Types } from 'mongoose';
import { lastValueFrom, of, throwError } from 'rxjs';
import { IdempotencyInterceptor } from './idempotency.interceptor';

type Row = Record<string, unknown> & { tenantId: Types.ObjectId; key: string };

/** Just enough of a Mongo collection: a unique (tenantId, key) store. */
function fakeConnection() {
  const rows: Row[] = [];
  const find = (f: { tenantId: Types.ObjectId; key: string }) =>
    rows.find((r) => r.tenantId.equals(f.tenantId) && r.key === f.key);
  const collection = {
    insertOne: (doc: Row) => {
      if (find(doc)) return Promise.reject(Object.assign(new Error('dup'), { code: 11000 }));
      rows.push({ ...doc });
      return Promise.resolve();
    },
    findOne: (f: Row) => Promise.resolve(find(f) ?? null),
    updateOne: (f: Row, u: { $set: Record<string, unknown> }) => {
      Object.assign(find(f) ?? {}, u.$set);
      return Promise.resolve();
    },
    deleteOne: (f: Row) => {
      const i = rows.findIndex((r) => r === find(f));
      if (i >= 0) rows.splice(i, 1);
      return Promise.resolve();
    },
  };
  return { connection: { collection: () => collection } as unknown as Connection, rows };
}

const tenantA = String(new Types.ObjectId());
const tenantB = String(new Types.ObjectId());

function http(opts: { tenantId?: string; key?: string; method?: string; url?: string }) {
  const res = {
    statusCode: 201,
    status: jest.fn(function (this: { statusCode: number }, code: number) {
      this.statusCode = code;
      return this;
    }),
  };
  const req = {
    method: opts.method ?? 'POST',
    originalUrl: opts.url ?? '/sales/1/payments',
    headers: opts.key ? { 'idempotency-key': opts.key } : {},
    user: opts.tenantId ? { tenantId: opts.tenantId } : undefined,
  };
  const context = {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
  } as unknown as ExecutionContext;
  return { context, res };
}

const handler = (value: unknown) => {
  const handle = jest.fn(() => of(value));
  return { next: { handle } as CallHandler, handle };
};

async function run(
  interceptor: IdempotencyInterceptor,
  context: ExecutionContext,
  next: CallHandler,
) {
  return lastValueFrom(await interceptor.intercept(context, next));
}

describe('IdempotencyInterceptor', () => {
  it('runs a write once and answers a repeat with the stored response', async () => {
    const { connection, rows } = fakeConnection();
    const interceptor = new IdempotencyInterceptor(connection);
    const first = handler({ id: 'p1', amount: 500 });
    await expect(
      run(interceptor, http({ tenantId: tenantA, key: 'op-1' }).context, first.next),
    ).resolves.toEqual({ id: 'p1', amount: 500 });
    expect(rows[0]).toMatchObject({
      status: 'done',
      statusCode: 201,
      response: { id: 'p1', amount: 500 },
    });

    const again = handler({ id: 'p2' });
    const repeat = http({ tenantId: tenantA, key: 'op-1' });
    await expect(run(interceptor, repeat.context, again.next)).resolves.toEqual({
      id: 'p1',
      amount: 500,
    });
    expect(again.handle).not.toHaveBeenCalled();
    expect(repeat.res.status).toHaveBeenCalledWith(201);
  });

  it('leaves writes without the header, and reads, alone', async () => {
    const { connection, rows } = fakeConnection();
    const interceptor = new IdempotencyInterceptor(connection);
    const a = handler('x');
    await run(interceptor, http({ tenantId: tenantA }).context, a.next);
    const b = handler('y');
    await run(interceptor, http({ tenantId: tenantA, key: 'k', method: 'GET' }).context, b.next);
    expect(a.handle).toHaveBeenCalled();
    expect(b.handle).toHaveBeenCalled();
    expect(rows).toHaveLength(0);
  });

  it('answers 425 while the first attempt is still running, and 409 when it never finished', async () => {
    const { connection, rows } = fakeConnection();
    const interceptor = new IdempotencyInterceptor(connection);
    rows.push({
      tenantId: new Types.ObjectId(tenantA),
      key: 'op-2',
      method: 'POST',
      path: '/sales/1/payments',
      status: 'pending',
      createdAt: new Date(),
    });
    await expect(
      interceptor.intercept(http({ tenantId: tenantA, key: 'op-2' }).context, handler(1).next),
    ).rejects.toMatchObject({ status: 425 });

    rows[0].createdAt = new Date(Date.now() - 60 * 60 * 1000);
    await expect(
      interceptor.intercept(http({ tenantId: tenantA, key: 'op-2' }).context, handler(1).next),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('refuses a key reused for a different request', async () => {
    const { connection } = fakeConnection();
    const interceptor = new IdempotencyInterceptor(connection);
    await run(interceptor, http({ tenantId: tenantA, key: 'op-3' }).context, handler(1).next);
    await expect(
      interceptor.intercept(
        http({ tenantId: tenantA, key: 'op-3', url: '/purchases/9/payments' }).context,
        handler(1).next,
      ),
    ).rejects.toMatchObject({ status: 422 });
  });

  it('frees the key when the write fails, so a corrected retry runs', async () => {
    const { connection, rows } = fakeConnection();
    const interceptor = new IdempotencyInterceptor(connection);
    const failing = {
      handle: () => throwError(() => new BadRequestException('Amount exceeds the balance')),
    } as CallHandler;
    await expect(
      run(interceptor, http({ tenantId: tenantA, key: 'op-4' }).context, failing),
    ).rejects.toBeInstanceOf(HttpException);
    expect(rows).toHaveLength(0);
    const retry = handler({ ok: true });
    await expect(
      run(interceptor, http({ tenantId: tenantA, key: 'op-4' }).context, retry.next),
    ).resolves.toEqual({ ok: true });
  });

  it('keeps tenants apart: the same key in another tenant is a new request', async () => {
    const { connection } = fakeConnection();
    const interceptor = new IdempotencyInterceptor(connection);
    await run(interceptor, http({ tenantId: tenantA, key: 'same' }).context, handler('A').next);
    const b = handler('B');
    await expect(
      run(interceptor, http({ tenantId: tenantB, key: 'same' }).context, b.next),
    ).resolves.toBe('B');
    expect(b.handle).toHaveBeenCalled();
  });
});
