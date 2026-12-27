import { ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of } from 'rxjs';
import { CacheService } from './cache.service';
import { ResponseCacheInterceptor } from './response-cache.interceptor';

const setup = (ttl: number | undefined) => {
  const cache = new CacheService(new ConfigService({}));
  const reflector = { get: jest.fn().mockReturnValue(ttl) } as unknown as Reflector;
  const interceptor = new ResponseCacheInterceptor(reflector, cache);
  const ctx = (method: string, url = '/api/sales?page=1', tenantId = 't1') =>
    ({
      getType: () => 'http',
      getHandler: () => undefined,
      switchToHttp: () => ({
        getRequest: () => ({ method, originalUrl: url, headers: {}, user: { tenantId, userId: 'u1' } }),
      }),
    }) as unknown as ExecutionContext;
  return { interceptor, ctx };
};

describe('ResponseCacheInterceptor', () => {
  it('serves a repeated GET from the cache', async () => {
    const { interceptor, ctx } = setup(30);
    const handler = jest.fn(() => of({ rows: [1] }));
    const call = () => lastValueFrom(interceptor.intercept(ctx('GET'), { handle: handler }));
    expect(await call()).toEqual({ rows: [1] });
    expect(await call()).toEqual({ rows: [1] });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('a write by the tenant makes the cached answer stale at once', async () => {
    const { interceptor, ctx } = setup(30);
    const handler = jest.fn(() => of({ rows: [1] }));
    const read = () => lastValueFrom(interceptor.intercept(ctx('GET'), { handle: handler }));
    await read();
    await lastValueFrom(interceptor.intercept(ctx('POST'), { handle: () => of({ ok: true }) }));
    await read();
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it("another tenant's write leaves the answer cached", async () => {
    const { interceptor, ctx } = setup(30);
    const handler = jest.fn(() => of({ rows: [1] }));
    const read = () => lastValueFrom(interceptor.intercept(ctx('GET'), { handle: handler }));
    await read();
    await lastValueFrom(interceptor.intercept(ctx('POST', '/api/sales', 't2'), { handle: () => of({}) }));
    await read();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('does not cache a GET that is not marked with @CachedGet', async () => {
    const { interceptor, ctx } = setup(undefined);
    const handler = jest.fn(() => of({}));
    await lastValueFrom(interceptor.intercept(ctx('GET'), { handle: handler }));
    await lastValueFrom(interceptor.intercept(ctx('GET'), { handle: handler }));
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('does not cache on serverless without a shared Redis (another instance could not see the write)', async () => {
    process.env.VERCEL = '1';
    try {
      const { interceptor, ctx } = setup(30);
      const handler = jest.fn(() => of({ rows: [1] }));
      const read = () => lastValueFrom(interceptor.intercept(ctx('GET'), { handle: handler }));
      await read();
      await read();
      expect(handler).toHaveBeenCalledTimes(2);
    } finally {
      delete process.env.VERCEL;
    }
  });
});
