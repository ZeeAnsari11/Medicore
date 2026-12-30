/**
 * A product's packing as "10's": every plain number gets 's, and several numbers (separated by commas or spaces) are
 * spaced out: "10,15" -> "10's 15's", "10's" stays "10's". Anything else ("100ml", "10x10") is left as typed.
 */
export function formatPacking(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((part) => (/^\d+(?:['’]?s)?$/i.test(part) ? `${part.replace(/['’]?s$/i, '')}'s` : part))
    .join(' ');
}
