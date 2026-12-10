import { roundMoney } from '../../common/money/whole-amount';


/** How a purchase's total is settled: on account (AP), from the vendor's advance, or in cash. */
export function splitPurchaseSettlement(
  grandTotal: number,
  amountPaid: number,
  advanceApplied = 0,
) {
  const apPortion = roundMoney(Math.max(grandTotal - amountPaid, 0));
  const paid = roundMoney(Math.min(amountPaid, grandTotal));
  const advancePortion = roundMoney(Math.min(Math.max(advanceApplied, 0), paid));
  return { apPortion, advancePortion, cashPortion: roundMoney(paid - advancePortion) };
}
