import { SetMetadata } from '@nestjs/common';

export const CACHED_GET_KEY = 'cachedGetTtl';

/**
 * Marks a GET handler whose JSON answer may be reused for `ttlSeconds` (default 30) for the same tenant, user,
 * branch and URL. Any write by the tenant makes every cached answer of that tenant stale at once, so a user
 * never reads their own old data. Only for handlers that return plain JSON (never files or streams).
 */
export const CachedGet = (ttlSeconds = 30) => SetMetadata(CACHED_GET_KEY, ttlSeconds);
