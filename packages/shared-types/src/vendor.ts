import { TenantOwnedEntity } from './base';

/** How a purchase from a vendor was entered: at the TP, at the CP, or with both rates (CP/TP). */
export type VendorRateType = 'TP' | 'CP' | 'BOTH';

export interface Vendor extends TenantOwnedEntity {
  branchId?: string;
  company: string;
  distributorType?: string;
  contactName?: string;
  contactPhone?: string;
  address?: string;
  isActive: boolean;
  /** What we still owe this vendor (list view only; ledger-derived). */
  outstandingBalance?: number;
  /** Everything bought from this vendor and what has been paid against it (list view only). */
  totalPurchased?: number;
  totalPaid?: number;
  /** The rate types its received purchases were entered at (list view only). */
  rateTypes?: VendorRateType[];
}

export interface CreateVendorRequest {
  branchId?: string;
  company: string;
  distributorType?: string;
  contactName?: string;
  contactPhone?: string;
  address?: string;
}

export interface UpdateVendorRequest {
  company?: string;
  distributorType?: string;
  contactName?: string;
  contactPhone?: string;
  address?: string;
}

export interface UpdateVendorStatusRequest {
  isActive: boolean;
}
