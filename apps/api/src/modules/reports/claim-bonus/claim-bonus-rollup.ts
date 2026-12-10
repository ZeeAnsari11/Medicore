import type { ClaimBonusManufacturerGroup, ClaimBonusRow } from '@medicore/shared-types';

/** Bonus units of one sale line from one batch. */
export interface BonusFlow {
  saleId: string;
  productId: string;
  batchId: string;
  quantity: number;
}

/** What a claim refers to: one sale's bonus of one product from one batch. */
export const bonusKey = (saleId: string, productId: string, batchId: string) => `${saleId}|${productId}|${batchId}`;

export const splitBonusKey = (key: string) => {
  const [saleId, productId, batchId] = key.split('|');
  return { saleId, productId, batchId };
};

/** Bonus given less bonus the customer returned; only what is still left to claim (above 0) is kept. */
export function netBonus(sold: BonusFlow[], returned: BonusFlow[]): Map<string, number> {
  const net = new Map<string, number>();
  for (const f of sold) {
    const key = bonusKey(f.saleId, f.productId, f.batchId);
    net.set(key, (net.get(key) ?? 0) + f.quantity);
  }
  for (const f of returned) {
    const key = bonusKey(f.saleId, f.productId, f.batchId);
    if (net.has(key)) net.set(key, (net.get(key) ?? 0) - f.quantity);
  }
  for (const [key, quantity] of net) if (!(quantity > 0)) net.delete(key);
  return net;
}

/** One bonus line (a sale's bonus of one product from one batch) as the cover allocation sees it. */
export interface CoverableLine {
  key: string;
  productId: string;
  saleDate: string;
  invoiceNumber: string;
  /** Bonus units given on the line (net of returns). */
  given: number;
  claimed: boolean;
  /** For a claimed line: the units that were left out of its claim because the vendor's bonus covered them. */
  coveredAtClaim?: number;
}

/**
 * How many units of each bonus line the vendor's own free units already cover. A product's pool is the free units the
 * vendor gave at purchase; lines use it oldest first (by sale date, then invoice), so a line's covered share does not
 * change with the period or filter being viewed. A claimed line keeps the share it was claimed with, which still uses up the pool.
 */
export function allocateCovered(lines: CoverableLine[], pool: Map<string, number>): Map<string, number> {
  const covered = new Map<string, number>();
  const left = new Map(pool);
  const ordered = [...lines].sort(
    (a, b) => a.saleDate.localeCompare(b.saleDate) || a.invoiceNumber.localeCompare(b.invoiceNumber) || a.key.localeCompare(b.key),
  );
  for (const l of ordered) {
    const available = left.get(l.productId) ?? 0;
    const want = l.claimed ? (l.coveredAtClaim ?? 0) : l.given;
    const take = Math.min(available, want);
    if (!(take > 0)) continue;
    covered.set(l.key, take);
    left.set(l.productId, available - take);
  }
  return covered;
}

const round2 = (n: number) => Number(n.toPrecision(15));

/** Rows grouped by manufacturer, then product, with quantity and value totals (values only when the rows carry them). */
export function groupByManufacturer(rows: ClaimBonusRow[], withValues: boolean) {
  const groups = new Map<string, ClaimBonusManufacturerGroup>();
  const totals = { quantity: 0, valueCp: 0, valueTp: 0 };
  for (const r of rows) {
    const id = r.manufacturerId ?? '';
    let group = groups.get(id);
    if (!group) {
      group = { manufacturerId: r.manufacturerId, manufacturerName: r.manufacturerName, quantity: 0, products: [] };
      if (withValues) {
        group.valueCp = 0;
        group.valueTp = 0;
      }
      groups.set(id, group);
    }
    let product = group.products.find((p) => p.productId === r.productId);
    if (!product) {
      product = { productId: r.productId, productName: r.productName, packing: r.packing, quantity: 0, ...(withValues ? { valueCp: 0, valueTp: 0 } : {}) };
      group.products.push(product);
    }
    group.quantity += r.quantity;
    product.quantity += r.quantity;
    totals.quantity += r.quantity;
    if (withValues) {
      group.valueCp = round2((group.valueCp ?? 0) + (r.valueCp ?? 0));
      group.valueTp = round2((group.valueTp ?? 0) + (r.valueTp ?? 0));
      product.valueCp = round2((product.valueCp ?? 0) + (r.valueCp ?? 0));
      product.valueTp = round2((product.valueTp ?? 0) + (r.valueTp ?? 0));
      totals.valueCp = round2(totals.valueCp + (r.valueCp ?? 0));
      totals.valueTp = round2(totals.valueTp + (r.valueTp ?? 0));
    }
  }
  const sorted = [...groups.values()].sort((a, b) => a.manufacturerName.localeCompare(b.manufacturerName));
  for (const g of sorted) g.products.sort((a, b) => a.productName.localeCompare(b.productName));
  return { groups: sorted, totals: withValues ? totals : { quantity: totals.quantity } };
}
