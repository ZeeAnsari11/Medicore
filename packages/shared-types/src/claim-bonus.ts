/** Claim Bonus: bonus (free) units given to customers on sales, to be claimed back from the product's manufacturer. */

export type ClaimBonusStatus = 'unclaimed' | 'claimed' | 'all';

export interface ClaimBonusQuery {
  /** Sale-date range, yyyy-mm-dd (business time zone). */
  from: string;
  to: string;
  /** Admins only; branch users are always their own branch. */
  branchId?: string;
  manufacturerId?: string;
  /** Only this product. */
  productId?: string;
  /** Default: unclaimed. */
  status?: ClaimBonusStatus;
}

/** One sale / product / batch with bonus units still counted (bonus returned by the customer is already taken off). */
export interface ClaimBonusRow {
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
  /** Bonus units still to claim (or claimed): given net of returns, less the units the vendor's own purchase bonus covers. */
  quantity: number;
  /** Bonus units given to the customer, net of returns (quantity plus covered). */
  given: number;
  /** Units covered by free units the vendor gave at purchase: already compensated, so never claimed. */
  covered: number;
  /** Cost and trade price of the batch, and quantity times each. Absent without the "view CP/TP values" permission. */
  cp?: number;
  tp?: number;
  valueCp?: number;
  valueTp?: number;
  /** The vendors the batch was bought from. */
  vendors: string[];
  claimed: boolean;
  claimNumber?: number;
}

export interface ClaimBonusProductTotal {
  productId: string;
  productName: string;
  packing?: string;
  quantity: number;
  valueCp?: number;
  valueTp?: number;
}

export interface ClaimBonusManufacturerGroup {
  manufacturerId?: string;
  manufacturerName: string;
  quantity: number;
  valueCp?: number;
  valueTp?: number;
  products: ClaimBonusProductTotal[];
}

export interface ClaimBonusReport {
  header: {
    companyName: string;
    branchName: string;
    from: string;
    to: string;
    printedBy: string;
    printedAt: string;
    manufacturer?: string;
    product?: string;
    status: ClaimBonusStatus;
  };
  /** False when the person lacks the permission: CP/TP and values are left out. */
  canViewCost: boolean;
  rows: ClaimBonusRow[];
  groups: ClaimBonusManufacturerGroup[];
  totals: { quantity: number; valueCp?: number; valueTp?: number };
}

export interface ClaimBonusFilters {
  manufacturers: Array<{ id: string; name: string }>;
  products: Array<{ id: string; name: string; packing?: string; manufacturerId?: string }>;
}

/** Marks these rows as claimed: one claim (with its own number) is made per manufacturer. */
export interface CreateBonusClaimRequest {
  keys: string[];
  note?: string;
}

export interface BonusClaimCreated {
  claims: Array<{ claimNumber: number; manufacturerName: string; quantity: number }>;
}

/** One claim in the Claims list. Values are absent without the "view CP/TP values" permission. */
export interface BonusClaimSummary {
  claimNumber: number;
  createdAt: string;
  manufacturerName: string;
  note?: string;
  lines: number;
  quantity: number;
  valueCp?: number;
  valueTp?: number;
}

export interface BonusClaimLine {
  invoiceNumber: string;
  saleDate?: string;
  customerName?: string;
  productName: string;
  packing?: string;
  batchNumber: string;
  expiry?: string;
  quantity: number;
  cp?: number;
  tp?: number;
  valueCp?: number;
  valueTp?: number;
  vendors: string[];
}

/** A claim opened like an invoice: header and the bonus lines it covers. */
export interface BonusClaimDetail extends BonusClaimSummary {
  canViewCost: boolean;
  items: BonusClaimLine[];
}
