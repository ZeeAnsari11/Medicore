import { BranchOwnedEntity } from './base';
import type { CreateSaleItemRequest, SaleItem } from './sale';

/** OPEN: goods delivered, not invoiced yet. INVOICED: merged into a sale. CANCELLED: stock put back. */
export type DeliveryChallanStatus = 'OPEN' | 'INVOICED' | 'CANCELLED';

/**
 * Goods handed to a customer before any sale is placed. The stock leaves when the challan is made; there is no amount,
 * payment or ledger entry. The next sale for the customer picks the lines up without taking the stock again.
 */
export interface DeliveryChallan extends BranchOwnedEntity {
  /** DC-{branch code}-000001 */
  challanNumber: string;
  customerId: string;
  customerName?: string;
  status: DeliveryChallanStatus;
  items: SaleItem[];
  /** Σ line totals, for information only (never posted anywhere). */
  total: number;
  notes?: string;
  orderBookerId: string;
  orderBookerName: string;
  /** The sale the challan was merged into. */
  saleId?: string;
  challanDate: string;
}

export interface CreateDeliveryChallanRequest {
  branchId?: string;
  /** Book for another Order Booker (admins only); defaults to the caller. */
  orderBookerId?: string;
  customerId: string;
  notes?: string;
  items: CreateSaleItemRequest[];
}
