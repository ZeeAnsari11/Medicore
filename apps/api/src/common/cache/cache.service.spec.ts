import { ConfigService } from '@nestjs/config';
import { CacheService } from './cache.service';

const memoryCache = () => new CacheService(new ConfigService({}));

describe('CacheService (in-memory, no REDIS_URL)', () => {
  it('stores and returns values, and reports the memory mode', async () => {
    const cache = memoryCache();
    await cache.set('a', { n: 1 }, 10);
    expect(await cache.get('a')).toEqual({ n: 1 });
    expect(cache.mode).toBe('memory');
  });

  it('wrap loads once and serves the cached value afterwards, null included', async () => {
    const cache = memoryCache();
    const load = jest.fn().mockResolvedValue(null);
    expect(await cache.wrap('k', 10, load)).toBeNull();
    expect(await cache.wrap('k', 10, load)).toBeNull();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('does not cache an undefined result', async () => {
    const cache = memoryCache();
    const load = jest.fn().mockResolvedValue(undefined);
    await cache.wrap('k', 10, load);
    await cache.wrap('k', 10, load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('del and delPrefix remove entries', async () => {
    const cache = memoryCache();
    await cache.set('perm:1', 1, 10);
    await cache.set('perm:2', 2, 10);
    await cache.set('u:1', 3, 10);
    await cache.del('u:1');
    await cache.delPrefix('perm:');
    expect(await cache.get('perm:1')).toBeUndefined();
    expect(await cache.get('perm:2')).toBeUndefined();
    expect(await cache.get('u:1')).toBeUndefined();
  });

  it('expires entries after their time', async () => {
    jest.useFakeTimers();
    try {
      const cache = memoryCache();
      await cache.set('a', 1, 5);
      jest.advanceTimersByTime(6_000);
      expect(await cache.get('a')).toBeUndefined();
    } finally {
      jest.useRealTimers();
    }
  });

  it('hit counts within a window', async () => {
    const cache = memoryCache();
    expect(await cache.hit('rl:x', 60)).toBe(1);
    expect(await cache.hit('rl:x', 60)).toBe(2);
    expect(await cache.hit('rl:other', 60)).toBe(1);
  });
});
