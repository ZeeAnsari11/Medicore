/** A money amount as a whole number, rounded normally (.5 and up goes up, -23.75 becomes -24): "261", never "261.25". */
export function wholeAmount(value: number): string {
  const rounded = Math.sign(value) * Math.round(Math.abs(value));
  return String(rounded === 0 ? 0 : rounded);
}

/** "-24" / "+5" for a deduction or addition; a plain "0" when it rounds to nothing (no "-0"). */
export function signedWhole(sign: '-' | '+', value: number): string {
  const whole = wholeAmount(value);
  return whole === '0' ? '0' : `${sign}${whole}`;
}
