import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { RequestWithUser } from '../interfaces/request-with-user.interface';

/** A request slower than this is logged, so a slow screen shows up in the logs before users complain. */
const SLOW_MS = parseInt(process.env.SLOW_REQUEST_MS ?? '1000', 10);

@Injectable()
export class SlowRequestInterceptor implements NestInterceptor {
  private readonly logger = new Logger('SlowRequest');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest<RequestWithUser>();
    const started = Date.now();
    const report = () => {
      const ms = Date.now() - started;
      if (ms >= SLOW_MS) {
        this.logger.warn(`${req.method} ${req.originalUrl ?? req.url} took ${ms}ms (tenant ${req.user?.tenantId ?? '-'})`);
      }
    };
    return next.handle().pipe(tap({ next: report, error: report }));
  }
}
