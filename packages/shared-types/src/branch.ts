import { TenantOwnedEntity } from './base';

export interface Branch extends TenantOwnedEntity {
  name: string;
  code: string;
  address?: string;
  phone?: string;
  isMain: boolean;
  isActive: boolean;
  /** Configurations > "Show previous balance on customer invoice": on by default; a new customer of the branch starts with it. */
  showPreviousBalance?: boolean;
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

export interface CreateBranchRequest {
  name: string;
  code: string;
  address?: string;
  phone?: string;
  isMain?: boolean;
}

export interface UpdateBranchRequest {
  name?: string;
  code?: string;
  address?: string;
  phone?: string;
  isMain?: boolean;
}

export interface UpdateBranchStatusRequest {
  isActive: boolean;
}
