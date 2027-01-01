import { BranchOwnedEntity } from './base';
import { AllocationMode, PaymentMethod, PaymentStatus, ReturnStatus, SaleStatus } from './enums';

export interface SaleBatchAllocation {
  batchId: string;
  batchNumber: string;
  expiryDate: string;
  quantity: number;
}

export interface SaleItem {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  /** Sold at neither the product's TP (at the time) nor the customer's last price: the invoice highlights it. Absent on older sales. */
  priceFlagged?: boolean;
  /** A booked order line the stock could not cover (pending orders only): nothing was deducted for it; the admin deletes it before confirming. */
  outOfStock?: boolean;
  /** On an out-of-stock line of a pending order: how many units could be sold now, so the admin can lower the quantity to that. */
  availableQuantity?: number;
  /** A pending order only: the price this customer last paid for the product (absent for a walk-in or a first sale); the review shows the rate above or below it. */
  lastPrice?: number;
  discountPercent?: number;
  taxPercent?: number;
  lineTotal: number;
  allocationMode: AllocationMode;
  batchAllocations: SaleBatchAllocation[];
  /** Free units given on top of `quantity` (a scheme): they leave stock but add nothing to the line total. */
  bonusQuantity?: number;
  /** Batches the bonus units were taken from. */
  bonusAllocations?: SaleBatchAllocation[];
  /** This line came from a delivery challan: its stock was taken out when the challan was made, so the sale did not take it again. */
  fromChallan?: boolean;
  /** The product's current description and packing, added on the detail response for the invoice (absent when empty). */
  productDescription?: string;
  packing?: string;
}

/** `customerId` filter value on the sales list and report that selects sales made without a customer. */
export const WALK_IN_CUSTOMER_ID = 'walkin';

/** Sale is the invoice — no separate Invoice entity. */
export interface Sale extends BranchOwnedEntity {
  customerId?: string;
  customerName?: string;
  /** The customer's address, city and territory, shown on the invoice (absent for walk-in sales and older servers). */
  customerAddress?: string;
  customerCity?: string;
  customerTerritory?: string;
  /** The customer's phone and drug licence (number, expiry), shown on the invoice when set. */
  customerPhone?: string;
  customerLicenseNumber?: string;
  customerLicenseExpiry?: string;
  /**
   * The customer's total outstanding balance now (ledger-derived, never below 0). Only on the detail response, and only
   * when the customer has "show outstanding balance on invoice" switched on; absent otherwise.
   */
  customerOutstandingBalance?: number;
  /** The customer's total outstanding balance (as on the Customers page); `customerOutstandingBalance` is that plus this invoice's Net Total; present together with `customerOutstandingBalance`. */
  customerPreviousBalance?: number;
  /**
   * The customer's advance balance now (never below 0). Only on the detail response, and only when this invoice was paid
   * from the customer's advance (`advanceApplied` > 0); absent otherwise.
   */
  customerAdvanceBalance?: number;
  /** Empty while the sale is a PENDING order: the number is issued on confirmation. */
  invoiceNumber: string;
  /** Absent on sales that predate order processing, which are CONFIRMED. */
  status?: SaleStatus;
  /** PO-{branch code}-000001, set on orders booked as PENDING. */
  orderNumber?: string;
  items: SaleItem[];
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  grandTotal: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  amountPaid: number;
  /** The part of `amountPaid` paid from the customer's advance. */
  /** The customer's outstanding balance when this invoice was created; fixed (absent on older invoices). */
  previousBalance?: number;
  advanceApplied?: number;
  saleDate: string;
  createdBy: string;
  /** The user who placed the sale; the UI shows `orderBookerName`, never the id. */
  orderBookerId: string;
  orderBookerName: string;
  deletedAt: string | null;
  /** Return counters; the original lines and prices are never edited. */
  notes?: string;
  paymentTerms?: string;
  /** False once a payment or return exists, or the sale is voided. */
  isEditable?: boolean;
  lockReason?: string;
  returnedTotal?: number;
  refundedTotal?: number;
  returnStatus?: ReturnStatus;
  /** grandTotal minus returnedTotal. */
  netTotal?: number;
}

export interface CreateSaleItemRequest {
  productId: string;
  quantity: number;
  /** Explicit staff override; otherwise resolved server-side from dealer/batch/product pricing. */
  unitPrice?: number;
  discountPercent?: number;
  taxPercent?: number;
  /** Omit for FEFO (default). Provide to override which batches this line draws from. */
  manualAllocations?: { batchId: string; quantity: number }[];
  /** Free units on top of `quantity`; with `quantity` 0 the line is bonus only. */
  bonusQuantity?: number;
  /** Omit for FEFO. Provide to choose which batches the bonus units come from. */
  bonusManualAllocations?: { batchId: string; quantity: number }[];
}

export interface CreateSaleRequest {
  /** Book the sale for another Order Booker; defaults to the caller. */
  orderBookerId?: string;
  notes?: string;
  paymentTerms?: string;
  branchId?: string;
  customerId?: string;
  paymentMethod: PaymentMethod;
  paymentStatus?: PaymentStatus;
  amountPaid?: number;
  /** Pay (part of) the invoice from the customer's advance; the server decides the amount. */
  applyAdvance?: boolean;
  saleDate?: string;
  /** Lines added on this sale; the lines of the delivery challans below are added by the server. May be empty when challans are given. */
  items: CreateSaleItemRequest[];
  /** Open delivery challans of this customer to put into the sale (their stock is already out, so it is not taken again). */
  deliveryChallanIds?: string[];
}

/** What a cashier needs to offer a customer's advance on a new invoice. */
export interface CustomerAdvanceResponse {
  advanceBalance: number;
  /** False when the caller's sales become pending orders, which cannot spend an advance. */
  canApply: boolean;
}

export interface UpdateSalePaymentRequest {
  paymentStatus: PaymentStatus;
  /** New cumulative amount paid (existing amountPaid + the payment being recorded). */
  amountPaid: number;
  method?: PaymentMethod;
  /** ISO date or date-time of the payment; defaults to now. */
  paymentDate?: string;
  reference?: string;
  notes?: string;
}

/** One row of a sale's payment history. */
export interface SalePaymentRow {
  id: string;
  paymentDate: string;
  /** The payment's own running number (opens it on the Payments / Sale Receipts page); absent for rows with no Payment record. */
  paymentNumber?: string;
  /** The part of the payment applied to this sale. */
  amount: number;
  /** Absent for the amount paid when the sale was created (no separate payment record). */
  method?: PaymentMethod;
  reference?: string;
  notes?: string;
  recordedBy?: string;
  isInitial?: boolean;
  /** The initial amount that was paid from the customer's advance, not cash. */
  isAdvance?: boolean;
  /** Written off at the cash receipt (a difference the customer was not asked to pay). */
  isDifference?: boolean;
  /** The Expenses-list record of that difference (id and its per-tenant number). */
  expenseId?: string;
  expenseNumber?: number;
  /** Money handed back to the customer for a return. */
  isRefund?: boolean;
}

/** Totals over every sale matching the list filters (not just the current page). */
export interface SalesSummary {
  orders: number;
  gross: number;
  returned: number;
  net: number;
  paid: number;
  remaining: number;
}

export interface PaginatedSales {
  items: Sale[];
  total: number;
  page: number;
  limit: number;
  /** Only present when the list is filtered to a customer or an Order Booker. */
  summary?: SalesSummary;
}

/** Editable fields of an unpaid sale; the invoice number never changes. */
export interface UpdateSaleRequest {
  customerId?: string;
  saleDate?: string;
  notes?: string;
  paymentTerms?: string;
  items: CreateSaleItemRequest[];
}

/** A user who can book a sale in a branch (names only). */
export interface OrderBookerOption {
  id: string;
  name: string;
}

/** One Order Booker's pending orders on a day. */
export interface PendingOrderBookerSummary {
  orderBookerId: string;
  orderBookerName: string;
  count: number;
}

/** Orders still waiting to be processed, on any day (the Process Orders menu badge). */
export interface PendingOrderCount {
  count: number;
}

/** One pending order in an Order Booker's list. */
export interface PendingOrderRow {
  id: string;
  orderNumber: string;
  /** When the booker placed the order. */
  placedAt: string;
  customerName?: string;
  /** The Order Booker who placed it (Pending Orders list). */
  orderBookerName?: string;
  itemCount: number;
  /** Lines the stock could not cover when an offline booking synced (absent when none): the admin deletes them before confirming. */
  outOfStockCount?: number;
  grandTotal: number;
  /** What confirming would pay from the customer's advance (absent when none); the invoice is created already paid. */
  advanceWouldCover?: number;
  /** The customer's whole advance on account when the list was loaded (absent when none). */
  customerAdvance?: number;
}

/** Confirm or reject a selection of pending orders in one transaction. */
export interface ProcessOrdersRequest {
  saleIds: string[];
  branchId?: string;
  /** Confirming only: orders to confirm WITHOUT paying them from the customer's advance (the rest use it, as before). */
  noAdvanceSaleIds?: string[];
}

/** Change the unit prices of a pending order's lines before it is confirmed (a line is its position in the order, from 0). */
export interface UpdateOrderPricesRequest {
  branchId?: string;
  lines: Array<{ index: number; unitPrice: number }>;
}

export interface ProcessOrdersResult {
  processed: number;
}

/** Admin-only: move a sale to another Order Booker. */
export interface ReassignOrderBookerRequest {
  orderBookerId: string;
  reason?: string;
}
