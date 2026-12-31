import { TenantOwnedEntity } from './base';

export interface Branch extends TenantOwnedEntity {
  name: string;
  code: string;
  address?: string;
  phone?: string;
  email?: string;
  licenseNumber?: string;
  isMain: boolean;
  isActive: boolean;
  /** Configurations > "Show previous balance on customer invoice": on by default; a new customer of the branch starts with it. */
  showPreviousBalance?: boolean;
  /**
   * Configurations > "Vendor payment mode": INVOICE_WISE (default) applies a vendor payment only to the bills chosen; LUMP_SUM applies a
   * payment with no bills chosen to the vendor's open bills, oldest first (anything left over stays an advance). Switchable at any time.
   */
  vendorPaymentMode?: 'INVOICE_WISE' | 'LUMP_SUM';
  /**
   * Configurations > "Make paid PO editable": when on, an admin can edit a purchase in place even after money was recorded against it
   * (paid or partly paid). Payments stay as they are and the status follows the new total. Off by default (absent from older servers).
   */
  allowPaidPurchaseEdit?: boolean;
  /**
   * Configurations > "Sale rate": HIGHEST_TP (default) sells every unit of a product at the highest TP among its batches still in stock;
   * BATCH_WISE sells each batch at its own TP, with its own CP and DP (a sale line per batch).
   */
  saleRateMode?: 'HIGHEST_TP' | 'BATCH_WISE';
  /**
   * Configurations > "Show Remarks on Sales Invoice": on by default; a new customer of the branch starts with it, and switching it sets
   * every customer. When on (and the customer has it on) the sale invoice prints the sale's Remarks, the Notes below and the pharmacist stamp.
   */
  showInvoiceRemarks?: boolean;
  /** Note 1 printed on every sale invoice (e.g. the expiry notice). Urdu is fine. One paragraph per line. */
  invoiceNotes?: string;
  /** The standing Remarks printed after "Remarks:" on every sale invoice, before the sale's own remarks. */
  invoiceRemarks?: string;
  /** Note 2 printed on every sale invoice (e.g. the terms). */
  invoiceNotes2?: string;
  /** The stamp block: a title ("PHARMACIST"), the scanned signature image, then the name. */
  stampTitle?: string;
  stampName?: string;
  hasStampImage?: boolean;
  /**
   * Configurations > "Calculate CP / TP on %": when on, a purchase line with no Disc % gets cost price = rate (TP) less `cpPercent`.
   * On with 15 by default (absent from older servers).
   */
  cpPercentEnabled?: boolean;
  cpPercent?: number;
  /** Configurations > "Expiring in X days": the inventory expiring filter. On with 30 days by default (absent from older servers). */
  expiryAlertEnabled?: boolean;
  expiryAlertDays?: number;
}

export interface UpdateBranchCpConfigRequest {
  enabled: boolean;
  /** 0-100. */
  percent: number;
}

export interface UpdateBranchExpiryConfigRequest {
  enabled: boolean;
  /** Whole days, 1-365. */
  days: number;
}

export interface UpdateBranchPaymentModeRequest {
  mode: 'INVOICE_WISE' | 'LUMP_SUM';
}

export interface UpdateBranchInvoiceNotesRequest {
  invoiceNotes?: string;
  invoiceRemarks?: string;
  invoiceNotes2?: string;
  stampTitle?: string;
  stampName?: string;
}

export interface UploadBranchStampRequest {
  /** `data:image/jpeg;base64,...` or png; small (the form shrinks the scan first). */
  dataUrl: string;
}

export interface CreateBranchRequest {
  name: string;
  code: string;
  address?: string;
  phone?: string;
  email?: string;
  licenseNumber?: string;
  isMain?: boolean;
}

export interface UpdateBranchRequest {
  name?: string;
  code?: string;
  address?: string;
  phone?: string;
  email?: string;
  licenseNumber?: string;
  isMain?: boolean;
}

export interface UpdateBranchStatusRequest {
  isActive: boolean;
}

export interface UpdateBranchSaleRateRequest {
  mode: 'HIGHEST_TP' | 'BATCH_WISE';
}
