/** A money amount as a whole number, rounded normally (.5 and up goes up, -23.75 becomes -24), with lakh-style separators: "1,16,407", "1,261", never "1261.25". */
export function wholeAmount(value: number): string {
  return roundWhole(value).toLocaleString('en-IN', { maximumFractionDigits: 0 });
}

/** A money amount rounded to a whole number for storage and arithmetic (a number, no separators, never -0). */
export function roundWhole(value: number): number {
  const rounded = Math.sign(value) * Math.round(Math.abs(value));
  return rounded === 0 ? 0 : rounded;
}

/** For `@Transform(toWhole)` on a money field of a request body: a number is rounded to a whole amount before it is validated and saved. */
export const toWhole = ({ value }: { value: unknown }) => (typeof value === 'number' && Number.isFinite(value) ? roundWhole(value) : value);
