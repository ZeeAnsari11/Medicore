import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

interface Entry {
  value: string;
  expiresAt: number;
}

const MEMORY_LIMIT = 20_000;

/**
 * Small shared cache. With REDIS_URL set, every API instance shares one Redis, so a cached value (and a
 * rate-limit counter) is the same everywhere. Without it, or while Redis is unreachable, each instance falls
 * back to its own in-memory copy: the app keeps working, it just caches per instance.
 * Values are kept short-lived (seconds); writers delete the keys they change.
 */
@Injectable()
export class CacheService implements OnModuleDestroy {
  private readonly logger = new Logger(CacheService.name);
  private readonly memory = new Map<string, Entry>();
  private readonly redis: Redis | null;
  private redisDownLogged = false;

  /** For Mongoose hooks, which cannot be injected: the running instance. */
  static instance: CacheService | null = null;

  constructor(config: ConfigService) {
    CacheService.instance = this;
    const url = config.get<string>('redisUrl');
    if (!url) {
      this.redis = null;
      return;
    }
    this.redis = new Redis(url, {
      // Never let a slow Redis hold up a request: fail fast and use the in-memory copy.
      maxRetriesPerRequest: 1,
      connectTimeout: 2_000,
      commandTimeout: 500,
      enableOfflineQueue: false,
      keyPrefix: 'medicore:',
      lazyConnect: false,
    });
    this.redis.on('error', (e) => {
      if (this.redisDownLogged) return;
      this.redisDownLogged = true;
      this.logger.warn(`Redis unavailable, using the in-memory cache: ${e.message}`);
    });
    this.redis.on('ready', () => {
      if (this.redisDownLogged) this.logger.log('Redis is back');
      this.redisDownLogged = false;
    });
  }

  /** 'redis' while the shared Redis answers, otherwise 'memory' (this instance only). */
  get mode(): 'redis' | 'memory' {
    return this.live() ? 'redis' : 'memory';
  }

  /** A user changed: forget what the guards cached about them (one user, or all when the id is unknown). */
  async invalidateUser(id?: string): Promise<void> {
    if (id) await this.del(`u:${id}`, `perm:${id}`);
    else await Promise.all([this.delPrefix('u:'), this.delPrefix('perm:')]);
  }

  /** A role changed: every user's resolved permissions may have changed. */
  async invalidateRoles(): Promise<void> {
    await this.delPrefix('perm:');
  }

  async onModuleDestroy() {
    await this.redis?.quit().catch(() => undefined);
  }

  private live(): Redis | null {
    return this.redis && this.redis.status === 'ready' ? this.redis : null;
  }

  async get<T>(key: string): Promise<T | undefined> {
    const redis = this.live();
    if (redis) {
      try {
        const raw = await redis.get(key);
        return raw === null ? undefined : (JSON.parse(raw) as T);
      } catch {
        /* fall through to memory */
      }
    }
    const hit = this.memory.get(key);
    if (!hit) return undefined;
    if (hit.expiresAt <= Date.now()) {
      this.memory.delete(key);
      return undefined;
    }
    return JSON.parse(hit.value) as T;
  }

  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    const raw = JSON.stringify(value);
    const redis = this.live();
    if (redis) {
      try {
        await redis.set(key, raw, 'EX', ttlSeconds);
        return;
      } catch {
        /* fall through to memory */
      }
    }
    this.remember(key, raw, ttlSeconds);
  }

  /** Cached result of `load`, computed at most once per `ttlSeconds` per key (undefined results are not cached). */
  async wrap<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
    const hit = await this.get<T>(key);
    if (hit !== undefined) return hit;
    const value = await load();
    if (value !== undefined) await this.set(key, value, ttlSeconds);
    return value;
  }

  async del(...keys: string[]): Promise<void> {
    keys.forEach((k) => this.memory.delete(k));
    const redis = this.live();
    if (redis && keys.length) await redis.del(...keys.map((k) => k)).catch(() => undefined);
  }

  /** Deletes every key that starts with `prefix` (rare writes only, e.g. a role change). */
  async delPrefix(prefix: string): Promise<void> {
    for (const k of this.memory.keys()) if (k.startsWith(prefix)) this.memory.delete(k);
    const redis = this.live();
    if (!redis) return;
    try {
      let cursor = '0';
      do {
        const [next, keys] = await redis.scan(cursor, 'MATCH', `medicore:${prefix}*`, 'COUNT', 200);
        cursor = next;
        // SCAN returns full keys, while del() adds the key prefix itself.
        if (keys.length) await redis.del(...keys.map((k) => k.slice('medicore:'.length)));
      } while (cursor !== '0');
    } catch {
      /* the short TTL clears it anyway */
    }
  }

  /** The current value of a version counter (0 until first bumped). */
  async version(key: string): Promise<number> {
    const n = await this.get<number>(key);
    return typeof n === 'number' ? n : 0;
  }

  /** Adds one to a version counter, so every cache key built from the old number is never read again. */
  async bump(key: string, ttlSeconds: number): Promise<void> {
    const redis = this.live();
    if (redis) {
      try {
        const n = await redis.incr(key);
        await redis.expire(key, ttlSeconds);
        void n;
        return;
      } catch {
        /* fall through to memory */
      }
    }
    await this.set(key, (await this.version(key)) + 1, ttlSeconds);
  }

  /** Counts hits in a window: the first call starts it, later calls add one. Returns the count so far. */
  async hit(key: string, windowSeconds: number): Promise<number> {
    const redis = this.live();
    if (redis) {
      try {
        const n = await redis.incr(key);
        if (n === 1) await redis.expire(key, windowSeconds);
        return n;
      } catch {
        /* fall through to memory */
      }
    }
    const now = Date.now();
    const cur = this.memory.get(key);
    if (!cur || cur.expiresAt <= now) {
      this.remember(key, '1', windowSeconds);
      return 1;
    }
    const n = Number(cur.value) + 1;
    cur.value = String(n);
    return n;
  }

  private remember(key: string, raw: string, ttlSeconds: number) {
    if (this.memory.size >= MEMORY_LIMIT) {
      const now = Date.now();
      for (const [k, v] of this.memory) if (v.expiresAt <= now) this.memory.delete(k);
      // Still full: drop the oldest entries so memory stays bounded.
      if (this.memory.size >= MEMORY_LIMIT) {
        let drop = Math.ceil(MEMORY_LIMIT / 10);
        for (const k of this.memory.keys()) {
          this.memory.delete(k);
          if (--drop <= 0) break;
        }
      }
    }
    this.memory.set(key, { value: raw, expiresAt: Date.now() + ttlSeconds * 1000 });
  }
}
