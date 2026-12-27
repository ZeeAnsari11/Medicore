import { TenantOwnedEntity } from './base';

/**
 * Branch-owned: a customer belongs to the branch it was created in. Offline-creatable (created ad-hoc mid-sale), so it uses a
 * client-generatable UUIDv7 id and soft delete like Sale/Purchase/Batch.
 */
export interface Customer extends TenantOwnedEntity {
  branchId?: string;
  name: string;
  phone?: string;
  address?: string;
  /** Optional customer code (printed on the supply summary); unique per tenant when set. */
  code?: string;
  /** Running customer ID per business: 1, 2, 3, ... */
  customerNumber?: number;
  /** National Tax Number (optional). */
  ntn?: string;
  /** Drug licence number and its expiry date (both optional); printed on the customer's invoices when set. */
  licenseNumber?: string;
  licenseExpiry?: string;
  territory?: string;
  city?: string;
  isDealer: boolean;
  /** Customers are never deleted, only deactivated (no new sales). */
  isActive?: boolean;
  /** Print the customer's total outstanding balance on their sale invoices. Off unless switched on per customer. */
  showOutstandingOnInvoice: boolean;
  /** Print the sale's Remarks, the branch's Notes and the pharmacist stamp on this customer's sale invoices. On unless switched off. */
  showRemarksOnInvoice?: boolean;
  /**
   * @deprecated Not the source of truth for anything financial. Left in
   * place only because removing a populated field is a needless migration
   * risk. The authoritative outstanding balance is always derived from the
   * accounting ledger (see `PartyLedgerResponse` / `/accounting/reports/*`)
   * — do not read this for any balance display or business decision.
   */
  totalDue: number;
  /**
   * Ledger-derived outstanding balance (Accounts Receivable for this
   * customer, as of now). This is the field to display — computed on read
   * from posted journal entries, never stored. Present on list responses;
   * omitted where the caller doesn't need it.
   */
  /** The branch's walk-in customer (one per branch): cannot be edited or deleted, always pays in full. */
  isWalkIn?: boolean;
  outstandingBalance?: number;
  /** Everything sold to this customer and what has been received against it (list view only). */
  totalSold?: number;
  totalReceived?: number;
  /** Invoice number of the customer's most recent sale (list view only). */
  lastSaleNumber?: string;
  deletedAt: string | null;
}

export interface CreateCustomerRequest {
  /** Required for admins; ignored/pinned for branch users. */
  branchId?: string;
  name: string;
  phone?: string;
  /** Address, territory and city are required so customers can be filtered on the supply reports. */
  address: string;
  code?: string;
  ntn?: string;
  licenseNumber?: string;
  /** yyyy-mm-dd */
  licenseExpiry?: string;
  territory: string;
  city: string;
  isDealer?: boolean;
  showOutstandingOnInvoice?: boolean;
  showRemarksOnInvoice?: boolean;
}

export interface UpdateCustomerRequest {
  name?: string;
  phone?: string;
  address?: string;
  code?: string;
  ntn?: string;
  /** An empty string clears it. */
  licenseNumber?: string;
  /** yyyy-mm-dd; null clears it. */
  licenseExpiry?: string | null;
  territory?: string;
  city?: string;
  isDealer?: boolean;
  showOutstandingOnInvoice?: boolean;
  showRemarksOnInvoice?: boolean;
}

export interface UpdateCustomerStatusRequest {
  isActive: boolean;
}
