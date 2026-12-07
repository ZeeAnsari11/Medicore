import { roundWhole } from '../../common/money/whole-amount';


/** How a purchase's total is settled: on account (AP), from the vendor's advance, or in cash. */
export function splitPurchaseSettlement(
  grandTotal: number,
  amountPaid: number,
  advanceApplied = 0,
) {
  const apPortion = roundWhole(Math.max(grandTotal - amountPaid, 0));
  const paid = roundWhole(Math.min(amountPaid, grandTotal));
  const advancePortion = roundWhole(Math.min(Math.max(advanceApplied, 0), paid));
  return { apPortion, advancePortion, cashPortion: roundWhole(paid - advancePortion) };
}
