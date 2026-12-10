import { BranchOwnedEntity } from './base';
import { ProductStatus } from './enums';

/** The dealer price is the cost price plus this percentage. */
export const DEALER_PRICE_PERCENT = 6;

/** Dealer price (DP): CP plus 6%, exactly, not rounded (3.5 stays 3.5, 3 stays 3). It is worked out, never stored. */
export const dealerPriceFromCp = (cp: number): number => Number((cp * (1 + DEALER_PRICE_PERCENT / 100)).toPrecision(15));

export interface Product extends BranchOwnedEntity {
  name: string;
  genericName?: string;
  manufacturerId: string;
  manufacturer?: { id: string; name: string };
  categoryId?: string;
  category?: { id: string; name: string };
  barcode?: string;
  unit: string;
  packing?: string;
  /** Free-text description shown on sale invoices (optional). */
  description?: string;
  /** Trade price: default sale price. */
  tp: number;
  /** Cost price: purchase price and the floor for sale prices. */
  cp: number;
  /** Retail price printed on the pack (reference only, optional). */
  rp?: number;
  /** Dealer price: CP plus 6%, worked out by the server (absent from older servers). */
  dp?: number;
  status: ProductStatus;
  minStockLevel?: number;
}

export interface CreateProductRequest {
  /** Branch the product belongs to; branch users are pinned to their own. */
  branchId?: string;
  name: string;
  genericName: string;
  manufacturerId: string;
  categoryId?: string;
  barcode?: string;
  unit: string;
  packing?: string;
  description?: string;
  /** Trade price: default sale price. Optional when creating (stored as 0 until set). */
  tp?: number;
  /** Cost price: purchase price and the floor for sale prices. Optional when creating (stored as 0 until set). */
  cp?: number;
  /** Retail price printed on the pack (reference only, optional). */
  rp?: number;
  minStockLevel?: number;
}

export interface UpdateProductRequest {
  name?: string;
  genericName?: string;
  manufacturerId?: string;
  categoryId?: string;
  barcode?: string;
  unit?: string;
  packing?: string;
  description?: string;
  tp?: number;
  cp?: number;
  rp?: number;
  minStockLevel?: number;
}

export interface UpdateProductStatusRequest {
  status: ProductStatus;
}
