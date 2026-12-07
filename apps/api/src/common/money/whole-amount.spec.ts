import { roundWhole, toWhole, wholeAmount } from './whole-amount';

describe('wholeAmount', () => {
  it('rounds normally and groups digits the Pakistani way (3, then 2 by 2)', () => {
    expect(wholeAmount(1000)).toBe('1,000');
    expect(wholeAmount(1261.25)).toBe('1,261');
    expect(wholeAmount(1261.5)).toBe('1,262');
    expect(wholeAmount(116407)).toBe('1,16,407');
    expect(wholeAmount(1234567.4)).toBe('12,34,567');
  });

  it('rounds negatives away from zero at .5 and never prints -0', () => {
    expect(wholeAmount(-23.75)).toBe('-24');
    expect(wholeAmount(-2.5)).toBe('-3');
    expect(wholeAmount(-0.2)).toBe('0');
    expect(wholeAmount(0)).toBe('0');
  });
});

describe('roundWhole', () => {
  it('is a plain number, rounded for storage', () => {
    expect(roundWhole(10.67)).toBe(11);
    expect(roundWhole(10.5)).toBe(11);
    expect(roundWhole(-10.5)).toBe(-11);
    expect(Object.is(roundWhole(-0.4), 0)).toBe(true);
  });
});

describe('toWhole', () => {
  it('rounds a number from a request body and leaves anything else for the validators', () => {
    expect(toWhole({ value: 99.6 })).toBe(100);
    expect(toWhole({ value: undefined })).toBeUndefined();
    expect(toWhole({ value: '12.5' })).toBe('12.5');
    expect(toWhole({ value: Number.NaN })).toBeNaN();
  });
});
