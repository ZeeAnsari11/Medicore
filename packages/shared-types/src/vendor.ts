import { TenantOwnedEntity } from './base';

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
