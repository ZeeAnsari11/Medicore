import { HttpException } from '@nestjs/common';
import type { Request } from 'express';

type LoggedRequest = Request & { user?: { userId?: string; tenantId?: string; username?: string } };

/** The API answers with a message or a list of validation messages; flatten either to one readable string. */
function messageOf(exception: unknown): string {
  if (exception instanceof HttpException) {
    const res = exception.getResponse();
    const m = typeof res === 'string' ? res : (res as { message?: string | string[] }).message;
    return Array.isArray(m) ? m.join('; ') : (m ?? exception.message);
  }
  return exception instanceof Error ? exception.message : String(exception);
}

/**
 * One line that answers "why did user X's request fail": who, which tenant, what was called, the status and the reason.
 * Only field NAMES of the body are logged (never values), so passwords and tokens cannot leak; the client op id is
 * included so an offline order can be traced from the phone to the server.
 */
export function failureLine(req: LoggedRequest, exception: unknown, status: number): string {
  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const fields = Object.keys(body).join(',');
  const op = typeof body.clientOpId === 'string' ? ` op=${body.clientOpId}` : '';
  const who = req.user ? `user=${req.user.username ?? '-'}(${req.user.userId ?? '-'}) tenant=${req.user.tenantId ?? '-'}` : 'user=- tenant=-';
  return `${req.method} ${req.originalUrl ?? req.url} -> ${status} ${who}${op} fields=[${fields}] reason="${messageOf(exception)}"`;
}
