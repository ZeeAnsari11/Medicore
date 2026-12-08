import type { ClaimBonusFilters } from './claim-bonus';

/**
 * Claim Discount: the discount given to customers on sales lines, to be claimed back from the product's manufacturer.
 * Works like Claim Bonus: a line is one sale / product / batch, a claim is made per manufacturer and numbered.
 */

export type ClaimDiscountStatus = 'unclaimed' | 'claimed' | 'all';

export interface ClaimDiscountQuery {
  /** Sale-date range, yyyy-mm-dd (business time zone). */
  from: string;
  to: string;
  /** Admins only; branch users are always their own branch. */
  branchId?: string;
  manufacturerId?: string;
  productId?: string;
  /** Default: unclaimed. */
  status?: ClaimDiscountStatus;
}

/** One sale / product / batch with a discount still counted (the part on returned units is already taken off). */
export interface ClaimDiscountRow {
  /** `${saleId}|${productId}|${batchId}`: what a claim refers to. */
  key: string;
  saleId: string;
  invoiceNumber: string;
  saleDate: string;
  customerId?: string;
  customerName?: string;
  orderBookerName?: string;
  manufacturerId?: string;
  manufacturerName: string;
  productId: string;
  productName: string;
  packing?: string;
  batchId: string;
  batchNumber: string;
  expiry?: string;
  /** Units sold with the discount, net of units returned. */
  quantity: number;
  unitPrice: number;
  discountPercent: number;
  /** The discount given on those units (what is claimed). */
  amount: number;
  /** The vendors the batch was bought from. */
  vendors: string[];
  claimed: boolean;
  claimNumber?: number;
}

export interface ClaimDiscountProductTotal {
  productId: string;
  productName: string;
  packing?: string;
  quantity: number;
  amount: number;
}

export interface ClaimDiscountManufacturerGroup {
  manufacturerId?: string;
  manufacturerName: string;
  quantity: number;
  amount: number;
  products: ClaimDiscountProductTotal[];
}

export interface ClaimDiscountReport {
  header: {
    companyName: string;
    branchName: string;
    from: string;
    to: string;
    printedBy: string;
    printedAt: string;
    manufacturer?: string;
    product?: string;
    status: ClaimDiscountStatus;
  };
  rows: ClaimDiscountRow[];
  groups: ClaimDiscountManufacturerGroup[];
  totals: { quantity: number; amount: number };
}

/** The same manufacturer and product pickers as Claim Bonus. */
export type ClaimDiscountFilters = ClaimBonusFilters;

/** Marks these rows as claimed: one claim (with its own number) is made per manufacturer. */
export interface CreateDiscountClaimRequest {
  keys: string[];
  note?: string;
}

export interface DiscountClaimCreated {
  claims: Array<{ claimNumber: number; manufacturerName: string; amount: number }>;
}

/** One claim in the Claims list. */
export interface DiscountClaimSummary {
  claimNumber: number;
  createdAt: string;
  manufacturerName: string;
  note?: string;
  lines: number;
  quantity: number;
  amount: number;
}

export interface DiscountClaimLine {
  invoiceNumber: string;
  saleDate?: string;
  customerName?: string;
  productName: string;
  packing?: string;
  batchNumber: string;
  expiry?: string;
  quantity: number;
  discountPercent?: number;
  amount: number;
  vendors: string[];
}

/** A claim opened like an invoice: header and the discount lines it covers. */
export interface DiscountClaimDetail extends DiscountClaimSummary {
  items: DiscountClaimLine[];
}
