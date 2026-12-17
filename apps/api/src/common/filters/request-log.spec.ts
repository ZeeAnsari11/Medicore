import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { failureLine } from './request-log';

const req = (body: unknown) =>
  ({ method: 'POST', originalUrl: '/api/sales', body, user: { userId: 'u34', tenantId: 't1', username: 'booker34' } }) as never;

describe('failureLine', () => {
  it('names the user, tenant, route, status, op id and reason', () => {
    const line = failureLine(req({ clientOpId: 'op-9', customerId: 'c1' }), new ForbiddenException('Insufficient stock'), 403);
    expect(line).toContain('POST /api/sales -> 403');
    expect(line).toContain('user=booker34(u34) tenant=t1');
    expect(line).toContain('op=op-9');
    expect(line).toContain('reason="Insufficient stock"');
  });
  it('joins validation messages and logs field names but never values', () => {
    const line = failureLine(req({ password: 'hunter2', qty: 0 }), new BadRequestException(['qty must be positive', 'price required']), 400);
    expect(line).toContain('fields=[password,qty]');
    expect(line).toContain('qty must be positive; price required');
    expect(line).not.toContain('hunter2');
  });
});
