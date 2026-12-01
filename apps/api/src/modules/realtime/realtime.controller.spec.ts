import { NotImplementedException } from '@nestjs/common';
import type { Connection } from 'mongoose';
import type { AuthenticatedUser } from '@medicore/shared-types';
import { RealtimeController } from './realtime.controller';
import { RealtimeService } from './realtime.service';

describe('RealtimeController on a serverless deployment', () => {
  const user = { userId: 'u1', tenantId: 't1', tenantRole: 'TENANT_SUPER_ADMIN' } as AuthenticatedUser;
  const original = process.env.VERCEL;

  afterEach(() => {
    if (original === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = original;
  });

  it('answers 501 so clients stop reconnecting and keep polling', () => {
    process.env.VERCEL = '1';
    const service = new RealtimeService({} as Connection);

    expect(service.enabled).toBe(false);
    expect(() => new RealtimeController(service).stream(user)).toThrow(NotImplementedException);
  });

  it('does not open change streams when disabled', () => {
    process.env.VERCEL = '1';
    const connection = { get db() { throw new Error('must not touch the database handle'); } } as unknown as Connection;

    expect(() => new RealtimeService(connection).onModuleInit()).not.toThrow();
  });

  it('streams normally when not on Vercel', () => {
    delete process.env.VERCEL;
    const service = new RealtimeService({} as Connection);

    expect(service.enabled).toBe(true);
    expect(() => new RealtimeController(service).stream(user)).not.toThrow();
  });
});
