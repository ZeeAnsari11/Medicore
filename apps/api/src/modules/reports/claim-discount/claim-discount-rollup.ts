import type { ClaimDiscountManufacturerGroup, ClaimDiscountRow } from '@medicore/shared-types';

/** Units sold (or returned) of one sale line from one batch, and the discount on them. */
export interface DiscountFlow {
  saleId: string;
  productId: string;
  batchId: string;
  quantity: number;
  /** The discount given on those units (0 for returns: the returned part is taken pro-rata). */
  amount: number;
}

/** What a claim refers to: one sale's discounted units of one product from one batch. */
export const discountKey = (saleId: string, productId: string, batchId: string) => `${saleId}|${productId}|${batchId}`;

export const splitDiscountKey = (key: string) => {
  const [saleId, productId, batchId] = key.split('|');
  return { saleId, productId, batchId };
};

export const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Discount given less the part on units the customer returned (taken pro-rata to the units returned). Only lines that
 * still have units and a discount left are kept.
 */
export function netDiscount(sold: DiscountFlow[], returned: DiscountFlow[]): Map<string, { quantity: number; amount: number }> {
  const net = new Map<string, { quantity: number; amount: number }>();
  for (const f of sold) {
    const key = discountKey(f.saleId, f.productId, f.batchId);
    const at = net.get(key) ?? { quantity: 0, amount: 0 };
    at.quantity += f.quantity;
    at.amount += f.amount;
    net.set(key, at);
  }
  for (const f of returned) {
    const key = discountKey(f.saleId, f.productId, f.batchId);
    const at = net.get(key);
    if (!at || !(at.quantity > 0)) continue;
    const back = Math.min(f.quantity, at.quantity);
    at.amount -= at.amount * (back / at.quantity);
    at.quantity -= back;
  }
  for (const [key, at] of net) {
    at.amount = round2(at.amount);
    if (!(at.quantity > 0) || !(at.amount > 0)) net.delete(key);
  }
  return net;
}

/** Rows grouped by manufacturer, then product, with quantity and amount totals. */
export function groupByManufacturer(rows: ClaimDiscountRow[]) {
  const groups = new Map<string, ClaimDiscountManufacturerGroup>();
  const totals = { quantity: 0, amount: 0 };
  for (const r of rows) {
    const id = r.manufacturerId ?? '';
    let group = groups.get(id);
    if (!group) {
      group = { manufacturerId: r.manufacturerId, manufacturerName: r.manufacturerName, quantity: 0, amount: 0, products: [] };
      groups.set(id, group);
    }
    let product = group.products.find((p) => p.productId === r.productId);
    if (!product) {
      product = { productId: r.productId, productName: r.productName, packing: r.packing, quantity: 0, amount: 0 };
      group.products.push(product);
    }
    group.quantity += r.quantity;
    group.amount = round2(group.amount + r.amount);
    product.quantity += r.quantity;
    product.amount = round2(product.amount + r.amount);
    totals.quantity += r.quantity;
    totals.amount = round2(totals.amount + r.amount);
  }
  const sorted = [...groups.values()].sort((a, b) => a.manufacturerName.localeCompare(b.manufacturerName));
  for (const g of sorted) g.products.sort((a, b) => a.productName.localeCompare(b.productName));
  return { groups: sorted, totals };
}
