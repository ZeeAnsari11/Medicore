/** A money amount as a whole number, rounded normally (.5 and up goes up, -23.75 becomes -24), with lakh-style separators: "1,16,407", "1,261", never "1261.25". */
export function wholeAmount(value: number): string {
  return roundWhole(value).toLocaleString('en-IN', { maximumFractionDigits: 0 });
}

/** A money amount rounded to a whole number for storage and arithmetic (a number, no separators, never -0). */
export function roundWhole(value: number): number {
  const rounded = Math.sign(value) * Math.round(Math.abs(value));
  return rounded === 0 ? 0 : rounded;
}

/**
 * A unit price (TP, CP, DP) exactly as given or worked out: no rounding, 3.5 stays 3.5 and 3 stays 3 (never padded to "3.00").
 * Only binary floating-point noise is dropped (0.1 + 0.2 is 0.3, not 0.30000000000000004), and never -0.
 */
export function roundPrice(value: number): number {
  const exact = Number(value.toPrecision(15));
  return exact === 0 ? 0 : exact;
}

/** For `@Transform(toPrice)` on a unit price of a request body: kept exactly (no rounding) before it is validated and saved. */
export const toPrice = ({ value }: { value: unknown }) => (typeof value === 'number' && Number.isFinite(value) ? roundPrice(value) : value);

/** A money amount kept exactly for storage and arithmetic (no rounding; see roundPrice): 3.5 stays 3.5, 3 stays 3. */
export const roundMoney = roundPrice;

/** A money amount for display with lakh-style separators and every decimal it has, never padded: "1,16,407", "1,261.255", "3.5". */
export function moneyAmount(value: number): string {
  return roundMoney(value).toLocaleString('en-IN', { maximumFractionDigits: 20 });
}

/** For `@Transform(toMoney)` on a money field of a request body: kept exactly (no rounding) before it is validated and saved. */
export const toMoney = toPrice;

/** For `@Transform(toWhole)` on a money field of a request body: a number is rounded to a whole amount before it is validated and saved. */
export const toWhole = ({ value }: { value: unknown }) => (typeof value === 'number' && Number.isFinite(value) ? roundWhole(value) : value);
