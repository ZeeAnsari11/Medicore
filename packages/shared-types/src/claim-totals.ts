/** What was marked as claimed (the money came back from the manufacturers), for the Cash Flow page. */
export interface ClaimTotals {
  /** Bonus claimed in the range, valued at CP. */
  bonusClaimed: number;
  /** Discount claimed in the range. */
  discountClaimed: number;
  /** Bonus (at CP) and discount claimed before the range starts, so Opening Cash carries them. */
  bonusClaimedBefore: number;
  discountClaimedBefore: number;
}
