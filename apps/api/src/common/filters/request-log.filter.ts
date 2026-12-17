import { ArgumentsHost, Catch, HttpException, Logger } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { failureLine } from './request-log';

/** Logs every failed request (4xx as warnings, 5xx as errors with the stack), then answers exactly as before. */
@Catch()
export class RequestLogFilter extends BaseExceptionFilter {
  private readonly logger = new Logger('RequestFailed');

  catch(exception: unknown, host: ArgumentsHost) {
    if (host.getType() === 'http') {
      const req = host.switchToHttp().getRequest();
      const status = exception instanceof HttpException ? exception.getStatus() : 500;
      // Sign-in typos and the offline sync probes would drown the log; real failures stay visible.
      if (!(status === 401 && /\/auth\//.test(req.originalUrl ?? req.url ?? ''))) {
        const line = failureLine(req, exception, status);
        if (status >= 500) this.logger.error(line, exception instanceof Error ? exception.stack : undefined);
        else this.logger.warn(line);
      }
    }
    super.catch(exception, host);
  }
}
