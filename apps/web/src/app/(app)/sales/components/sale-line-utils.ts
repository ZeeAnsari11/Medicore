import { roundMoney } from '@/lib/whole-amount';
import type { Batch } from '@medicore/shared-types';

/** A committed sale line. Lines produced by one entry (split across batches) share a groupId. */
export interface SaleLine {
  key: string;
  groupId: string;
  productId: string;
  productName: string;
  batchId: string;
  batchNumber: string;
  quantity: number;
  /** Free units taken from this batch on top of `quantity`; not charged. */
  bonus: number;
  unitPrice: number;
  discountPercent?: number;
  taxPercent?: number;
  /** From a delivery challan: its stock is already out, so the line is locked and takes no stock again. */
  fromChallan?: boolean;
  /** The challan this locked line came from (for the DC tag). */
  challanNumber?: string;
}

/** Identical sale lines: the same product, batch, price, discount and tax (quantity and bonus are what get added). */
const sameSaleLine = (a: SaleLine, b: SaleLine) =>
  a.productId === b.productId &&
  a.batchId === b.batchId &&
  a.unitPrice === b.unitPrice &&
  (a.discountPercent ?? 0) === (b.discountPercent ?? 0) &&
  (a.taxPercent ?? 0) === (b.taxPercent ?? 0);

/** Identical lines become one: the first keeps its place and takes the others' quantity and bonus. */
export function mergeIdenticalSaleLines(lines: SaleLine[]): SaleLine[] {
  const merged: SaleLine[] = [];
  for (const line of lines) {
    // A challan line is locked: it never merges with, or absorbs, another line.
    const twin = line.fromChallan ? undefined : merged.find((m) => !m.fromChallan && sameSaleLine(m, line));
    if (!twin) {
      merged.push(line);
      continue;
    }
    twin.quantity += line.quantity;
    twin.bonus += line.bonus;
  }
  return merged;
}

/** Batches that can still be sold: stock left and not expired, nearest expiry first. */
export function eligibleBatches(batches: Batch[]): Batch[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return batches
    .filter((b) => b.quantity > 0 && new Date(b.expiryDate) >= today)
    .sort((a, b) => new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime());
}

export function lineTotal(line: Pick<SaleLine, 'quantity' | 'unitPrice' | 'discountPercent' | 'taxPercent'>): number {
  const subtotal = roundMoney((line.quantity || 0) * (line.unitPrice || 0));
  const discount = roundMoney(subtotal * ((line.discountPercent || 0) / 100));
  const taxable = roundMoney(subtotal - discount);
  const tax = roundMoney(taxable * ((line.taxPercent || 0) / 100));
  return roundMoney(taxable + tax);
}

/** Quantity already committed per batch, optionally ignoring the group being edited. */
export function usedByBatch(lines: SaleLine[], excludeGroupId?: string | null): Map<string, number> {
  const used = new Map<string, number>();
  for (const line of lines) {
    if (line.groupId === excludeGroupId) continue;
    // A challan line's stock was taken by the challan, not by this sale.
    if (line.fromChallan) continue;
    used.set(line.batchId, (used.get(line.batchId) ?? 0) + line.quantity + line.bonus);
  }
  return used;
}

/** Adds quantity back to batches (an edited sale's original allocations), before eligibility is judged. */
export function restoreStock(batches: Batch[], restore?: Map<string, number>): Batch[] {
  if (!restore || restore.size === 0) return batches;
  return batches.map((b) => ({ ...b, quantity: b.quantity + (restore.get(b.id) ?? 0) }));
}

/** Batches with committed quantity subtracted; fully used batches drop out. */
export function withRemainingStock(batches: Batch[], used: Map<string, number>): Batch[] {
  return batches
    .map((b) => ({ ...b, quantity: b.quantity - (used.get(b.id) ?? 0) }))
    .filter((b) => b.quantity > 0);
}

export interface Allocation {
  batch: Batch;
  quantity: number;
}

/**
 * Covers `quantity` starting at the chosen batch, then the later-expiry batches, then any earlier
 * ones. `unmet` is whatever no batch could cover.
 */
export function allocateAcrossBatches(
  available: Batch[],
  startBatchId: string,
  quantity: number,
): { allocations: Allocation[]; unmet: number } {
  const start = Math.max(
    available.findIndex((b) => b.id === startBatchId),
    0,
  );
  const ordered = [...available.slice(start), ...available.slice(0, start)];
  const allocations: Allocation[] = [];
  let remaining = quantity;
  for (const batch of ordered) {
    if (remaining <= 0) break;
    const take = Math.min(batch.quantity, remaining);
    allocations.push({ batch, quantity: take });
    remaining -= take;
  }
  return { allocations, unmet: Math.max(remaining, 0) };
}

/**
 * Splits allocations made for "paid + bonus" units: the first `paid` units are the sold quantity,
 * the rest are free. One entry per batch, so a batch can carry both (or only bonus).
 */
export function splitPaidAndBonus(allocations: Allocation[], paid: number): Array<{ batch: Batch; quantity: number; bonus: number }> {
  let left = paid;
  return allocations.map(({ batch, quantity }) => {
    const sold = Math.min(quantity, left);
    left -= sold;
    return { batch, quantity: sold, bonus: quantity - sold };
  });
}

/** Highest TP Sale (default): every unit sells at the highest TP among the product's batches in stock. Batch Wise: each batch sells at its own TP, CP and DP. */
export type SaleRateMode = 'HIGHEST_TP' | 'BATCH_WISE';

/** The TP a unit sells at: the batch's own TP when Batch Wise; else the highest TP among the batches in stock (a batch with no TP counts as the product's TP). */
export function saleRate(mode: SaleRateMode, batch: Batch | undefined, inStock: Batch[], productTp: number): number {
  if (mode === 'BATCH_WISE') return batch?.sellingPrice ?? productTp;
  const prices = inStock.filter((b) => b.quantity > 0).map((b) => b.sellingPrice ?? productTp);
  return prices.length ? Math.max(...prices) : productTp;
}

/** The CP the minimum price works from: the batch's own CP when Batch Wise, else the product's CP. */
export const saleCost = (mode: SaleRateMode, batch: Batch | undefined, productCp: number): number =>
  mode === 'BATCH_WISE' ? batch?.purchasePrice ?? productCp : productCp;
