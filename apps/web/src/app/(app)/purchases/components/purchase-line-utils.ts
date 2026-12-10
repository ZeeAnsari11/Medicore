import { roundMoney } from '@/lib/whole-amount';
/** A committed purchase line. */
export interface PurchaseLine {
  key: string;
  productId: string;
  productName: string;
  batchNumber: string;
  expiryDate: string;
  quantity: number;
  /** Free units from the vendor: they go into stock but are not paid for. */
  bonusQuantity?: number;
  purchasePrice: number;
  sellingPrice: number;
  discountPercent?: number;
  taxPercent?: number;
  /** Edit only: the batch this line sits on today, how many of its units are already sold or moved, and how many it had. */
  sourceBatchId?: string;
  sourceBatchNumber?: string;
  sourceQuantity?: number;
  soldQuantity?: number;
}

/** Lines are identical when the product, batch, expiry, rate, discount and tax are all the same. */
const sameLine = (a: PurchaseLine, b: PurchaseLine) =>
  a.productId === b.productId &&
  a.batchNumber.trim().toLowerCase() === b.batchNumber.trim().toLowerCase() &&
  a.expiryDate.slice(0, 10) === b.expiryDate.slice(0, 10) &&
  a.purchasePrice === b.purchasePrice &&
  (a.discountPercent ?? 0) === (b.discountPercent ?? 0) &&
  (a.taxPercent ?? 0) === (b.taxPercent ?? 0);

/** Identical lines become one: the first keeps its place and takes the others' quantity. */
export function mergeIdenticalLines(lines: PurchaseLine[]): PurchaseLine[] {
  const merged: PurchaseLine[] = [];
  for (const line of lines) {
    const twin = merged.find((m) => sameLine(m, line));
    if (!twin) {
      merged.push(line);
      continue;
    }
    twin.quantity += line.quantity;
    if (line.bonusQuantity) twin.bonusQuantity = (twin.bonusQuantity ?? 0) + line.bonusQuantity;
    if (line.sourceQuantity !== undefined) twin.sourceQuantity = (twin.sourceQuantity ?? 0) + line.sourceQuantity;
    if (line.soldQuantity !== undefined) twin.soldQuantity = (twin.soldQuantity ?? 0) + line.soldQuantity;
  }
  return merged;
}

/** A line whose batch number was changed although some of its units are already sold: only the rest moves. */
export const isBatchMove = (l: PurchaseLine) =>
  !!l.sourceBatchId && (l.soldQuantity ?? 0) > 0 && l.batchNumber !== l.sourceBatchNumber;

export function lineTotal(
  line: Pick<PurchaseLine, 'quantity' | 'purchasePrice' | 'discountPercent' | 'taxPercent'>,
): number {
  const subtotal = roundMoney((line.quantity || 0) * (line.purchasePrice || 0));
  const discount = roundMoney(subtotal * ((line.discountPercent || 0) / 100));
  const taxable = roundMoney(subtotal - discount);
  const tax = roundMoney(taxable * ((line.taxPercent || 0) / 100));
  return roundMoney(taxable + tax);
}

export function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
