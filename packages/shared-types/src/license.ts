/**
 * Branch licensing: every branch has its own monthly license with its own price.
 * ACTIVE: paid up. GRACE: past the end date but still inside the grace days (warning only).
 * EXPIRED: grace over, the branch is blocked. SUSPENDED: blocked by the platform owner regardless of the date.
 */
export type LicenseState = 'ACTIVE' | 'GRACE' | 'EXPIRED' | 'SUSPENDED';

export interface BranchLicensePayment {
  /** What was received for this renewal (same money unit as `monthlyPrice`). */
  amount: number;
  months: number;
  method?: string;
  reference?: string;
  paidAt: string;
  /** The license end date after this renewal. */
  validUntil: string;
}

export interface BranchLicense {
  id: string;
  tenantId: string;
  branchId: string;
  /** Monthly price of this branch, set per branch by the platform owner (any amount). */
  monthlyPrice: number;
  validUntil: string;
  /** Days of full use after `validUntil` before the branch is blocked. */
  graceDays: number;
  isSuspended: boolean;
  notes?: string;
  state: LicenseState;
  /** Whole days until `validUntil` (negative once past). */
  daysLeft: number;
  /** The instant the branch gets blocked (`validUntil` + grace days). */
  blockedAt: string;
  payments: BranchLicensePayment[];
}

export interface BranchLicenseWithDetails extends BranchLicense {
  tenantName: string;
  branchName: string;
  branchCode: string;
}

export interface UpdateBranchLicenseRequest {
  monthlyPrice?: number;
  graceDays?: number;
  isSuspended?: boolean;
  notes?: string;
  /** Set the end date directly (yyyy-mm-dd or ISO). */
  validUntil?: string;
}

export interface RenewBranchLicenseRequest {
  /** Months to add (default 1). Extends from the current end date, or from today when already past. */
  months?: number;
  /** Amount received; defaults to `monthlyPrice` x months. */
  amount?: number;
  method?: string;
  reference?: string;
}

/** What a signed-in user sees about the license of their branch(es), for the warning banner. */
export interface LicenseStatus {
  branchId: string;
  branchName: string;
  state: LicenseState;
  validUntil: string;
  daysLeft: number;
  blockedAt: string;
}
