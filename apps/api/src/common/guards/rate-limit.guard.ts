import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CacheService } from '../cache/cache.service';
import { RequestWithUser } from '../interfaces/request-with-user.interface';

const WINDOW_SECONDS = 60;
const AUTH_ROUTE = /\/auth\/(login|refresh)(\?|$)/;

/**
 * Keeps one noisy client from slowing everyone else: each tenant gets a request budget per minute (shared by its
 * users), and sign-in attempts are limited per IP against password guessing. Counters live in the shared cache.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly tenantLimit: number;
  private readonly authLimit: number;

  constructor(
    private readonly cache: CacheService,
    config: ConfigService,
  ) {
    this.tenantLimit = config.get<number>('rateLimit.tenantPerMinute')!;
    this.authLimit = config.get<number>('rateLimit.authPerMinute')!;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<RequestWithUser>();
    const res = context.switchToHttp().getResponse<{ setHeader: (k: string, v: string) => void }>();
    const url = req.originalUrl ?? req.url ?? '';
    const ip = String(req.headers['x-forwarded-for'] ?? req.ip ?? 'unknown').split(',')[0].trim();

    let key: string;
    let limit: number;
    if (AUTH_ROUTE.test(url)) {
      key = `rl:auth:${ip}`;
      limit = this.authLimit;
    } else if (req.user && !req.user.systemRole) {
      key = `rl:t:${req.user.tenantId}`;
      limit = this.tenantLimit;
    } else {
      return true;
    }

    const count = await this.cache.hit(key, WINDOW_SECONDS);
    if (count > limit) {
      res.setHeader('Retry-After', String(WINDOW_SECONDS));
      throw new HttpException('Too many requests, please wait a moment and try again', HttpStatus.TOO_MANY_REQUESTS);
    }
    return true;
  }
}
