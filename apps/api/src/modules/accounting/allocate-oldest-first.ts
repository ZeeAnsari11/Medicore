import { roundMoney } from '../../common/money/whole-amount';

/**
 * Lump-sum vendor payments: applies `amount` to the open bills in the order given (oldest first), each up to what is still
 * owed on it. Whatever is left after the last bill is not returned here; the caller holds it as an advance.
 */
export function allocateOldestFirst(
  amount: number,
  open: ReadonlyArray<{ id: string; balance: number }>,
): Array<{ id: string; amount: number }> {
  const out: Array<{ id: string; amount: number }> = [];
  let left = roundMoney(amount);
  for (const bill of open) {
    if (left <= 0.005) break;
    if (bill.balance <= 0.005) continue;
    const applied = roundMoney(Math.min(left, bill.balance));
    out.push({ id: bill.id, amount: applied });
    left = roundMoney(left - applied);
  }
  return out;
}
