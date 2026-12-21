import { roundPrice } from '../../common/money/whole-amount';

export type SaleRateMode = 'HIGHEST_TP' | 'BATCH_WISE';

interface BatchPrices {
  quantity?: number;
  /** The TP the batch was received at; absent on old and opening-stock batches (the product's TP stands in). */
  sellingPrice?: number | null;
  purchasePrice?: number | null;
}

/** HIGHEST_TP: the highest TP among the batches still in stock (the product's TP when none has one). */
export function highestTp(inStock: BatchPrices[], productTp: number): number {
  const prices = inStock.filter((b) => (b.quantity ?? 1) > 0).map((b) => b.sellingPrice ?? productTp);
  return roundPrice(prices.length ? Math.max(...prices) : productTp);
}

/** BATCH_WISE: the TP of the batch the units are drawn from (the highest one when a line spans several). */
export function batchTp(allocated: BatchPrices[], productTp: number): number {
  return roundPrice(allocated.length ? Math.max(...allocated.map((b) => b.sellingPrice ?? productTp)) : productTp);
}

/** The cost that sets the minimum price: the dearest drawn batch's CP when selling batch-wise, else the product's CP. */
export function floorCp(mode: SaleRateMode, allocated: BatchPrices[], productCp: number): number {
  if (mode !== 'BATCH_WISE' || !allocated.length) return productCp;
  return Math.max(...allocated.map((b) => b.purchasePrice ?? productCp));
}
