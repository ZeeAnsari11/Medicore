import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, catchError, from, of, switchMap, throwError } from 'rxjs';
import { CACHED_GET_KEY } from './cached-get.decorator';
import { CacheService } from './cache.service';
import { RequestWithUser } from '../interfaces/request-with-user.interface';

/** How long a tenant's data version lives; it only has to outlast the longest cached answer. */
const VERSION_TTL_SECONDS = 24 * 60 * 60;

/**
 * Reuses answers of `@CachedGet` handlers, so repeated list/detail/report reads do not hit the database again.
 *
 * Every cached answer is stored under the tenant's current "data version". Any write (POST/PUT/PATCH/DELETE) by a
 * tenant's users bumps that version before the response goes back, which makes all of that tenant's cached answers
 * unreachable straight away: the next read recomputes from the database. The key also holds the user and the
 * selected branch (answers differ by permission and scope) and the full URL with its query.
 * That only holds when the cache is shared by every instance, so on Vercel it is used only with Redis.
 */
@Injectable()
export class ResponseCacheInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly cache: CacheService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest<RequestWithUser>();
    const user = req.user;
    if (!user || user.systemRole) return next.handle();

    const versionKey = `ver:${user.tenantId}`;

    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      const bump = () => from(this.cache.bump(versionKey, VERSION_TTL_SECONDS));
      return next.handle().pipe(
        // Bumped before the answer is returned (and on failure too: a write may have partly happened).
        switchMap((value) => bump().pipe(switchMap(() => of(value)))),
        catchError((err) => bump().pipe(switchMap(() => throwError(() => err)))),
      );
    }

    const ttl = this.reflector.get<number | undefined>(CACHED_GET_KEY, context.getHandler());
    if (!ttl) return next.handle();
    // On serverless without a shared Redis every instance has its own memory: a write handled by one instance
    // cannot make another instance's cached answer stale, so users would read old data (e.g. orders already
    // processed) for the whole TTL. Without Redis there, read straight from the database.
    if (process.env.VERCEL && this.cache.mode !== 'redis') return next.handle();

    const branch = String(req.headers['x-branch-id'] ?? '');
    return from(this.cache.version(versionKey)).pipe(
      switchMap((version) => {
        const key = `r:${user.tenantId}:${version}:${user.userId}:${branch}:${req.originalUrl ?? req.url}`;
        return from(this.cache.get<{ v: unknown }>(key)).pipe(
          switchMap((hit) => {
            if (hit) return of(hit.v);
            return next.handle().pipe(
              switchMap((value) => from(this.cache.set(key, { v: value ?? null }, ttl)).pipe(switchMap(() => of(value)))),
            );
          }),
        );
      }),
    );
  }
}
