/** A money amount as a whole number, rounded normally (.5 and up goes up, -23.75 becomes -24): "261", never "261.25". */
export function wholeAmount(value: number): string {
  const rounded = Math.sign(value) * Math.round(Math.abs(value));
  return String(rounded === 0 ? 0 : rounded);
}
