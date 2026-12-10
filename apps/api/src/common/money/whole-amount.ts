/** A money amount as a whole number, rounded normally (.5 and up goes up, -23.75 becomes -24), with thousands separators: "116,407", "1,261", never "1261.25". */
export function wholeAmount(value: number): string {
  return roundWhole(value).toLocaleString('en-US', { maximumFractionDigits: 0 });
}

/** A money amount rounded to a whole number for storage and arithmetic (a number, no separators, never -0). */
export function roundWhole(value: number): number {
  const rounded = Math.sign(value) * Math.round(Math.abs(value));
  return rounded === 0 ? 0 : rounded;
}

/** A unit price (TP, CP, DP) rounded to at most 2 decimals for storage: 3.5 stays 3.5 and 3 stays 3 (a number, never padded to "3.00"). */
export function roundPrice(value: number): number {
  const rounded = Math.sign(value) * (Math.round(Math.abs(value) * 100) / 100);
  return rounded === 0 ? 0 : rounded;
}

/** For `@Transform(toPrice)` on a unit price of a request body: rounded to at most 2 decimals before it is validated and saved. */
export const toPrice = ({ value }: { value: unknown }) => (typeof value === 'number' && Number.isFinite(value) ? roundPrice(value) : value);

/** A money amount rounded to at most 2 decimals for storage and arithmetic: 3.5 stays 3.5, 3 stays 3 (a number, never padded to "3.00", never -0). */
export const roundMoney = roundPrice;

/** A money amount for display with thousands separators and two decimals when it has any (425.70), none when it is whole (425): "116,407", "1,261.25", "3.5". */
export function moneyAmount(value: number): string {
  const rounded = roundMoney(value);
  return rounded.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(rounded) ? 0 : 2, maximumFractionDigits: 2 });
}

/** For `@Transform(toMoney)` on a money field of a request body: rounded to at most 2 decimals before it is validated and saved. */
export const toMoney = toPrice;

/** For `@Transform(toWhole)` on a money field of a request body: a number is rounded to a whole amount before it is validated and saved. */
export const toWhole = ({ value }: { value: unknown }) => (typeof value === 'number' && Number.isFinite(value) ? roundWhole(value) : value);
