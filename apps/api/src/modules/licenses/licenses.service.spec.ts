import { addMonths, licenseState } from './licenses.service';

const DAY = 86_400_000;
const now = new Date('2026-12-14T10:00:00Z');
const lic = (daysFromNow: number, over: Partial<{ graceDays: number; isSuspended: boolean }> = {}) => ({
  validUntil: new Date(now.getTime() + daysFromNow * DAY),
  graceDays: 5,
  isSuspended: false,
  ...over,
});

describe('licenseState', () => {
  it('is active up to the end date', () => {
    expect(licenseState(lic(10), now)).toBe('ACTIVE');
    expect(licenseState(lic(0), now)).toBe('ACTIVE');
  });
  it('is in grace for the grace days after the end date, then expired', () => {
    expect(licenseState(lic(-1), now)).toBe('GRACE');
    expect(licenseState(lic(-5), now)).toBe('GRACE');
    expect(licenseState(lic(-5.1), now)).toBe('EXPIRED');
  });
  it('expires at once with no grace days', () => {
    expect(licenseState(lic(-0.5, { graceDays: 0 }), now)).toBe('EXPIRED');
  });
  it('is suspended whatever the date', () => {
    expect(licenseState(lic(30, { isSuspended: true }), now)).toBe('SUSPENDED');
  });
});

describe('addMonths', () => {
  it('adds calendar months', () => {
    expect(addMonths(new Date('2026-12-14T00:00:00Z'), 1).toISOString()).toBe('2027-01-14T00:00:00.000Z');
  });
  it('clamps to the end of a shorter month', () => {
    expect(addMonths(new Date('2027-01-31T00:00:00Z'), 1).toISOString()).toBe('2027-02-28T00:00:00.000Z');
  });
});
