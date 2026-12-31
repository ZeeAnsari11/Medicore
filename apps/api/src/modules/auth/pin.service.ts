import { randomBytes, pbkdf2, timingSafeEqual } from 'crypto';
import { promisify } from 'util';
import { ForbiddenException, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { User, UserDocument } from '../users/schemas/user.schema';

const pbkdf2Async = promisify(pbkdf2);

// Same scheme as the PWA's local lock (PBKDF2-SHA256, 256 bits), so the PWA can keep a copy and check the PIN offline.
const ITERATIONS = 210_000;
const COOLDOWN_AFTER = 5;
const WIPE_AFTER = 10;

export interface PinRecord {
  salt: string;
  hash: string;
  iterations: number;
}

/**
 * One lock PIN per user, shared by the web app and the PWA. Only a salted hash is stored; the PIN only locks a screen and never
 * replaces the password. Too many wrong guesses cool down, then drop the PIN so only a password sign-in can set a new one.
 */
@Injectable()
export class PinService {
  constructor(@InjectModel(User.name) private readonly userModel: Model<UserDocument>) {}

  private derive(pin: string, salt: Buffer, iterations: number) {
    return pbkdf2Async(pin, salt, iterations, 32, 'sha256');
  }

  private load(userId: string) {
    return this.userModel.findById(userId).select('+pin');
  }

  /** The stored hash (never the PIN) for the signed-in user, so the PWA can verify the PIN offline. */
  async record(userId: string): Promise<{ configured: boolean; record?: PinRecord }> {
    const user = await this.load(userId);
    const pin = user?.pin;
    if (!pin?.hash) return { configured: false };
    return { configured: true, record: { salt: pin.salt, hash: pin.hash, iterations: pin.iterations } };
  }

  async set(userId: string, pin: string): Promise<PinRecord> {
    const salt = randomBytes(16);
    const hash = await this.derive(pin, salt, ITERATIONS);
    const record: PinRecord = { salt: salt.toString('base64'), hash: hash.toString('base64'), iterations: ITERATIONS };
    await this.userModel.updateOne({ _id: userId }, { $set: { pin: { ...record, fails: 0, lockUntil: 0 } } });
    return record;
  }

  async clear(userId: string): Promise<void> {
    await this.userModel.updateOne({ _id: userId }, { $unset: { pin: 1 } });
  }

  async verify(userId: string, pin: string): Promise<void> {
    const user = await this.load(userId);
    const rec = user?.pin;
    if (!rec?.hash) throw new ForbiddenException({ message: 'No PIN is set. Sign in with your password.', code: 'PIN_NOT_SET' });
    const now = Date.now();
    if (rec.lockUntil > now) {
      throw new HttpException(
        { message: `Too many attempts. Try again in ${Math.ceil((rec.lockUntil - now) / 1000)}s.`, code: 'PIN_COOLDOWN' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const hash = await this.derive(pin, Buffer.from(rec.salt, 'base64'), rec.iterations);
    const stored = Buffer.from(rec.hash, 'base64');
    if (hash.length === stored.length && timingSafeEqual(hash, stored)) {
      if (rec.fails || rec.lockUntil) await this.userModel.updateOne({ _id: userId }, { $set: { 'pin.fails': 0, 'pin.lockUntil': 0 } });
      return;
    }
    const fails = rec.fails + 1;
    if (fails >= WIPE_AFTER) {
      await this.clear(userId);
      throw new ForbiddenException({ message: 'Too many wrong PINs. Sign in with your password to continue.', code: 'PIN_LOCKED_OUT' });
    }
    const lockUntil = fails >= COOLDOWN_AFTER ? now + 30_000 * 2 ** (fails - COOLDOWN_AFTER) : 0;
    await this.userModel.updateOne({ _id: userId }, { $set: { 'pin.fails': fails, 'pin.lockUntil': lockUntil } });
    throw new ForbiddenException({
      message: lockUntil ? 'Too many attempts. Please wait.' : `Wrong PIN. ${COOLDOWN_AFTER - fails} attempt(s) left before a delay.`,
      code: 'PIN_WRONG',
    });
  }
}
