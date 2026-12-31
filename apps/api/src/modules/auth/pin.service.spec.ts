// The real schema needs the DB decorators; the service only uses the model's name.
jest.mock('../users/schemas/user.schema', () => ({ User: { name: 'User' } }));

import { PinService } from './pin.service';

/** A one-user stand-in for the model: enough of findById/updateOne for the PIN fields. */
function fakeModel() {
  const user: { pin?: any } = {};
  const apply = (update: any) => {
    if (update.$unset) delete user.pin;
    for (const [k, v] of Object.entries<any>(update.$set ?? {})) {
      if (k === 'pin') user.pin = v;
      else user.pin[k.replace('pin.', '')] = v;
    }
  };
  return {
    user,
    model: {
      findById: () => ({ select: async () => (user.pin ? { pin: { ...user.pin } } : { pin: undefined }) }),
      updateOne: async (_f: unknown, update: unknown) => apply(update),
    } as any,
  };
}

describe('PinService', () => {
  it('stores only a hash and accepts the right PIN', async () => {
    const { model, user } = fakeModel();
    const svc = new PinService(model);
    await svc.set('u1', '4829');
    expect(JSON.stringify(user.pin)).not.toContain('4829');
    await expect(svc.verify('u1', '4829')).resolves.toBeUndefined();
    expect((await svc.record('u1')).configured).toBe(true);
  });

  it('counts wrong PINs, cools down, then drops the PIN', async () => {
    const { model, user } = fakeModel();
    const svc = new PinService(model);
    await svc.set('u1', '4829');
    for (let i = 0; i < 4; i++) await expect(svc.verify('u1', '1111')).rejects.toMatchObject({ status: 403 });
    await expect(svc.verify('u1', '1111')).rejects.toMatchObject({ status: 403 }); // 5th: cooldown starts
    await expect(svc.verify('u1', '4829')).rejects.toMatchObject({ status: 429 }); // even the right PIN waits
    user.pin.lockUntil = 0;
    for (let i = 0; i < 4; i++) {
      await expect(svc.verify('u1', '1111')).rejects.toBeDefined();
      user.pin.lockUntil = 0;
    }
    await expect(svc.verify('u1', '1111')).rejects.toMatchObject({ response: { code: 'PIN_LOCKED_OUT' } });
    expect((await svc.record('u1')).configured).toBe(false);
  });
});
