import { KeyedMutex } from '../../common/concurrency/keyed-mutex';
import { phaseTrace } from '../../common/concurrency/phase-trace';
import { User, UserDocument } from '../users/schemas/user.schema';
import { dayEnd, dayStart } from '../../common/time/karachi-time';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { Sale, SaleDocument } from './schemas/sale.schema';
import { DeliveryChallan, DeliveryChallanDocument } from './schemas/delivery-challan.schema';
import { Batch, BatchDocument } from '../inventory/schemas/batch.schema';
import { StockMovement, StockMovementDocument } from '../inventory/schemas/stock-movement.schema';
import { Product, ProductDocument } from '../products/schemas/product.schema';
import { Customer, CustomerDocument } from '../customers/schemas/customer.schema';
import { Branch, BranchDocument } from '../branches/schemas/branch.schema';
import { BranchScopedRepository } from '../../common/database/branch-scoped.repository';
import { SequenceService } from '../../common/sequence/sequence.service';
import { BatchAllocationService, InsufficientStockException, startOfToday, type AllocationLine } from '../inventory/batch-allocation.service';
import { CreateSaleDto } from './dto/create-sale.dto';
import { UpdateSaleDto } from './dto/update-sale.dto';
import { InvoiceLockService } from '../../common/invoices/invoice-lock.service';
import { InvoiceAuditService } from '../../common/invoices/invoice-audit.service';
import { UpdateSalePaymentDto } from './dto/update-sale-payment.dto';
import { ListSalesQueryDto } from './dto/list-sales-query.dto';
import { DocumentPdfService } from '../../common/pdf/document-pdf.service';
import { TenantsService } from '../tenants/tenants.service';
import { resolvePayment } from '../../common/utils/resolve-payment';
import { AccountingPostingService } from '../accounting/accounting-posting.service';
import { PaymentsService } from '../accounting/payments.service';
import { PartyBalanceService } from '../accounting/party-balance.service';
import { OrderBookersService, type OrderBooker } from './order-bookers.service';
import { NOT_PENDING } from './not-pending';
import { buildSalesReportPdf } from './sales-report-pdf';
import { allocationsOf, splitBonus } from './bonus';
import { belowMinPriceMessage, minSalePrice } from './min-sale-price';
import { batchTp, floorCp, highestTp, type SaleRateMode } from './sale-rate';
import { customerFilter, isWalkInFilter } from './walk-in-filter';
import { orderDayRange, sortOrdersForConfirmation } from './order-processing.util';
import {
  InvoiceType,
  JournalEntrySourceType,
  PartyType,
  PaymentStatus,
  StockMovementType,
  ReturnStatus,
  SaleStatus,
} from '@medicore/shared-types';
import type {
  PendingOrderBookerSummary,
  PendingOrderCount,
  PendingOrderRow,
  Sale as SaleType,
  SalePaymentRow,
  SalesSummary,
} from '@medicore/shared-types';

/** Most sales one PDF report lists; the totals always cover every match. */
const SALES_REPORT_LIMIT = 2000;

export interface PlannedLine {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  discountPercent?: number;
  taxPercent?: number;
  lineSubtotal: number;
  lineDiscount: number;
  lineTax: number;
  lineTotal: number;
  allocationMode: 'FEFO' | 'MANUAL';
  allocations: AllocationLine[];
  /** Free units on top of `quantity`, and the batches they come from. */
  bonusQuantity: number;
  bonusAllocations: AllocationLine[];
  /** Came from a delivery challan: its stock is already out, so nothing is taken for it. */
  fromChallan?: boolean;
  /** A booked order line the stock could not cover: kept on the order with no batches, for the admin to review and delete. */
  outOfStock?: boolean;
}

/** A stored line (of a delivery challan or an invoice) as a planned line: same prices and batches, no stock to take. */
export function plannedFromItem(item: {
  productId: Types.ObjectId | string;
  productName: string;
  quantity: number;
  unitPrice: number;
  discountPercent?: number;
  taxPercent?: number;
  allocationMode: string;
  batchAllocations: AllocationLine[];
  bonusQuantity?: number;
  bonusAllocations?: AllocationLine[];
}): PlannedLine {
  // The same whole-rupee steps as planItems, so the line total is exactly what was printed on the challan.
  const lineSubtotal = roundMoney(item.quantity * item.unitPrice);
  const lineDiscount = roundMoney(lineSubtotal * ((item.discountPercent ?? 0) / 100));
  const taxable = lineSubtotal - lineDiscount;
  const lineTax = roundMoney(taxable * ((item.taxPercent ?? 0) / 100));
  const copy = (a: AllocationLine): AllocationLine => ({ batchId: a.batchId, batchNumber: a.batchNumber, expiryDate: a.expiryDate, quantity: a.quantity });
  return {
    productId: item.productId.toString(),
    productName: item.productName,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    discountPercent: item.discountPercent,
    taxPercent: item.taxPercent,
    lineSubtotal,
    lineDiscount,
    lineTax,
    lineTotal: taxable + lineTax,
    allocationMode: item.allocationMode as PlannedLine['allocationMode'],
    allocations: item.batchAllocations.map(copy),
    bonusQuantity: item.bonusQuantity ?? 0,
    bonusAllocations: (item.bonusAllocations ?? []).map(copy),
  };
}

import { CreateSaleReturnDto } from '../accounting/dto/create-sale-return.dto';
import { ReturnsService } from '../accounting/returns.service';
import { moneyAmount, roundMoney, roundPrice, roundWhole, wholeAmount } from '../../common/money/whole-amount';
import { customerLabel } from '../../common/utils/customer-label';

/** A sale price is usual when it is the product's TP, or what the customer paid for it last time; anything else is unusual. */
export const isUnusualPrice = (price: number, tp: number, lastPaid?: number) =>
  roundMoney(price) !== roundMoney(tp) && (lastPaid === undefined || roundMoney(price) !== roundMoney(lastPaid));

@Injectable()
export class SalesService extends BranchScopedRepository<SaleDocument> {
  constructor(
    @InjectModel(Sale.name) private readonly saleModel: Model<SaleDocument>,
    @InjectModel(Batch.name) private readonly batchModel: Model<BatchDocument>,
    @InjectModel(StockMovement.name)
    private readonly stockMovementModel: Model<StockMovementDocument>,
    @InjectModel(Product.name) private readonly productModel: Model<ProductDocument>,
    @InjectModel(Customer.name) private readonly customerModel: Model<CustomerDocument>,
    @InjectModel(Branch.name) private readonly branchModel: Model<BranchDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(DeliveryChallan.name) private readonly challanModel: Model<DeliveryChallanDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly sequenceService: SequenceService,
    private readonly batchAllocationService: BatchAllocationService,
    private readonly documentPdfService: DocumentPdfService,
    private readonly tenantsService: TenantsService,
    private readonly postingService: AccountingPostingService,
    private readonly paymentsService: PaymentsService,
    private readonly partyBalance: PartyBalanceService,
    private readonly returnsService: ReturnsService,
    private readonly invoiceLock: InvoiceLockService,
    private readonly invoiceAudit: InvoiceAuditService,
    private readonly orderBookers: OrderBookersService,
  ) {
    super(saleModel);
  }

  /**
   * Takes up to `due` out of the customer's advance and returns how much (0 when there is none). The customer row
   * is written first so two invoices at the same moment write-conflict instead of spending one advance twice; the
   * balance is read inside the transaction, so postings made earlier in it (e.g. the previous order of a batch) count.
   */
  private async spendAdvance(
    tenantId: string,
    customerId: string,
    due: number,
    session: ClientSession,
  ): Promise<number> {
    if (!(due > 0.005)) return 0;
    await this.customerModel.updateOne({ _id: customerId }, { $inc: { advanceSeq: 1 } }, { session });
    const available = await this.partyBalance.getCustomerAdvanceBalance(tenantId, customerId, session);
    return roundMoney(Math.min(Math.max(available, 0), due));
  }

  /** The customer's unspent advance, for the "apply it to this invoice?" prompt on a new sale. */
  async getCustomerAdvance(tenantId: string, branchId: string | null, customerId: string): Promise<number> {
    const customer = await this.customerModel.findOne({
      _id: customerId,
      tenantId: new Types.ObjectId(tenantId),
      ...(branchId ? { branchId: new Types.ObjectId(branchId) } : {}),
      deletedAt: null,
    });
    if (!customer) throw new NotFoundException('Customer not found');
    return Math.max(await this.partyBalance.getCustomerAdvanceBalance(tenantId, customerId), 0);
  }

  async getLastPrices(
    tenantId: string,
    branchId: string | null,
    customerId: string,
    productIds: string[],
  ) {
    const ids = productIds.map((p) => new Types.ObjectId(p));
    const match = this.withTenantAndBranch(tenantId, branchId, {
      deletedAt: null,
      ...NOT_PENDING,
      customerId,
      'items.productId': { $in: ids },
    });
    const rows = await this.saleModel.aggregate<{ _id: Types.ObjectId; price: number; date: Date }>([
      { $match: match },
      { $unwind: '$items' },
      { $match: { 'items.productId': { $in: ids } } },
      { $sort: { saleDate: -1, createdAt: -1 } },
      {
        $group: {
          _id: '$items.productId',
          price: { $first: '$items.unitPrice' },
          date: { $first: '$saleDate' },
        },
      },
    ]);
    const byId = new Map(rows.map((r) => [r._id.toString(), r]));
    return productIds.map((productId) => {
      const r = byId.get(productId);
      return { productId, price: r?.price ?? null, date: r?.date ?? null };
    });
  }

  async listForTenant(tenantId: string, branchId: string | null, query: ListSalesQueryDto = {}) {
    const filter = this.buildListFilter(tenantId, branchId, query);
    return this.saleModel
      .find(filter)
      .populate('customerId', 'name address city territory phone licenseNumber licenseExpiry')
      .sort({ createdAt: -1 });
  }

  async listPageForTenant(tenantId: string, branchId: string | null, query: ListSalesQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;
    const filter = this.buildListFilter(tenantId, branchId, query);
    // Totals across every matching invoice, for all customers as well as one customer or Order Booker.
    const [items, total, summary] = await Promise.all([
      this.saleModel
        .find(filter)
        .populate('customerId', 'name address city territory phone licenseNumber licenseExpiry')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      this.saleModel.countDocuments(filter),
      this.summarize(filter),
    ]);
    return { items, total, page, limit, ...(summary ? { summary } : {}) };
  }

  /** Orders, gross, returned, net, paid and remaining for the sales matching `filter`. */
  private async summarize(filter: Record<string, unknown>): Promise<SalesSummary> {
    const [row] = await this.saleModel.aggregate<
      Omit<SalesSummary, 'remaining'> & { remaining: number }
    >([
      { $match: filter },
      {
        $project: {
          grandTotal: 1,
          returned: { $ifNull: ['$returnedTotal', 0] },
          paid: { $ifNull: ['$amountPaid', 0] },
          refunded: { $ifNull: ['$refundedTotal', 0] },
        },
      },
      {
        $project: {
          grandTotal: 1,
          returned: 1,
          paid: 1,
          net: { $subtract: ['$grandTotal', '$returned'] },
          // Per invoice and never below 0, like the Remaining Bal column.
          remaining: {
            $max: [
              0,
              {
                $subtract: [
                  { $subtract: ['$grandTotal', '$returned'] },
                  { $subtract: ['$paid', '$refunded'] },
                ],
              },
            ],
          },
        },
      },
      {
        $group: {
          _id: null,
          orders: { $sum: 1 },
          gross: { $sum: '$grandTotal' },
          returned: { $sum: '$returned' },
          net: { $sum: '$net' },
          paid: { $sum: '$paid' },
          remaining: { $sum: '$remaining' },
        },
      },
    ]);
    return {
      orders: row?.orders ?? 0,
      gross: roundMoney(row?.gross ?? 0),
      returned: roundMoney(row?.returned ?? 0),
      net: roundMoney(row?.net ?? 0),
      paid: roundMoney(row?.paid ?? 0),
      remaining: roundMoney(row?.remaining ?? 0),
    };
  }

  /** One PDF of every sale matching the list filters (capped), with the same totals as the on-screen summary. */
  async buildReportPdf(tenantId: string, branchId: string | null, query: ListSalesQueryDto, printedBy?: string) {
    const filter = this.buildListFilter(tenantId, branchId, query);
    const [docs, total, summary, tenant, branch, customer] = await Promise.all([
      this.saleModel
        .find(filter)
        .populate('customerId', 'name address city territory phone licenseNumber licenseExpiry')
        .sort({ createdAt: -1 })
        .limit(SALES_REPORT_LIMIT),
      this.saleModel.countDocuments(filter),
      this.summarize(filter),
      this.tenantsService.findById(tenantId),
      branchId ? this.branchModel.findById(branchId) : null,
      query.customerId && !isWalkInFilter(query.customerId) ? this.customerModel.findById(query.customerId) : null,
    ]);
    const rows = docs.map((d) => this.toSaleResponse(d));
    const filters: string[] = [];
    if (query.customerId)
      filters.push(`Customer: ${isWalkInFilter(query.customerId) ? 'Walk-in' : (customer?.name ?? 'Selected customer')}`);
    if (query.orderBookerId)
      filters.push(`Order Booker: ${rows[0]?.orderBookerName ?? 'Selected Order Booker'}`);
    if (query.paymentStatus) filters.push(`Payment: ${query.paymentStatus}`);
    if (query.returnStatus) filters.push(`Returns: ${query.returnStatus}`);
    if (query.hasRemarks) filters.push(`Have remarks: ${query.hasRemarks === 'true' ? 'True' : 'False'}`);
    if (query.hasAdvance) filters.push('Advance: True');
    if (query.hasChallan) filters.push('DC: True');
    if (query.search?.trim()) filters.push(`Invoice search: ${query.search.trim()}`);
    filters.push(
      query.startDate || query.endDate
        ? `Period: ${query.startDate ?? 'Start'} to ${query.endDate ?? 'Today'}`
        : 'Period: All dates',
    );
    return buildSalesReportPdf({
      companyName: tenant?.name ?? 'Medicore',
      logo: tenant?.logoImage,
      branchName: branch?.name ?? 'All branches',
      branchCode: branch?.code,
      branchAddress: branch?.address,
      startDate: query.startDate,
      endDate: query.endDate,
      filters,
      generatedAt: new Date(),
      printedBy,
      summary,
      rows,
      columns: query.columns,
      truncatedNote:
        total > rows.length
          ? `Showing the latest ${rows.length} of ${total} sales. Totals above cover all ${total}.`
          : undefined,
    });
  }

  private buildListFilter(tenantId: string, branchId: string | null, query: ListSalesQueryDto) {
    const filter = this.withTenantAndBranch(tenantId, branchId, { deletedAt: null, ...NOT_PENDING });
    const f = filter as Record<string, unknown>;
    if (query.customerId) f.customerId = customerFilter(query.customerId);
    if (query.orderBookerId) f.orderBookerId = new Types.ObjectId(query.orderBookerId);
    if (query.paymentStatus) {
      f.paymentStatus =
        query.paymentStatus === 'OUTSTANDING' ? { $in: [PaymentStatus.UNPAID, PaymentStatus.PARTIAL] } : query.paymentStatus;
    }
    if (query.returnStatus) {
      f.returnStatus =
        query.returnStatus === 'ANY' ? { $in: [ReturnStatus.PARTIAL, ReturnStatus.FULL] } : query.returnStatus;
    }
    // Remarks are the sale's notes; saved trimmed, so "has remarks" is a non-empty value. `$in` null also matches a missing field.
    if (query.hasRemarks === 'true') f.notes = { $exists: true, $nin: [null, ''] };
    else if (query.hasRemarks === 'false') f.notes = { $in: [null, ''] };
    if (query.hasAdvance === 'true') f.advanceApplied = { $gt: 0 };
    // Lines that came from a delivery challan carry `fromChallan` (the "DC" badge on the list).
    if (query.hasChallan === 'true') f['items.fromChallan'] = true;
    if (query.startDate || query.endDate) {
      const range: { $gte?: Date; $lte?: Date } = {};
      if (query.startDate) range.$gte = dayStart(query.startDate);
      if (query.endDate) {
        const to = dayEnd(query.endDate);
        range.$lte = to;
      }
      f.saleDate = range;
    }
    const search = query.search?.trim();
    if (search) f.invoiceNumber = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    return filter;
  }

  /**
   * `ownerId` limits the lookup to that Order Booker's own sales (another person's sale is a 404).
   * A pending order is only found when `includePending` is set: it has no invoice, so nothing that
   * pays, returns, edits or prints an invoice may reach it.
   */
  async findOne(
    tenantId: string,
    branchId: string | null,
    id: string,
    ownerId?: string | null,
    includePending = false,
  ) {
    const filter = this.withTenantAndBranch(tenantId, branchId, {
      _id: id,
      deletedAt: null,
      ...(includePending ? {} : NOT_PENDING),
      ...(ownerId ? { orderBookerId: new Types.ObjectId(ownerId) } : {}),
    });
    const sale = await this.saleModel.findOne(filter).populate('customerId', 'name address city territory phone licenseNumber licenseExpiry');
    if (!sale) {
      throw new NotFoundException('Sale not found');
    }
    return sale;
  }

  /** Pass 1: plan every line (pure reads), aggregating every failure into one error. */
  async planItems(
    tenantId: string,
    branchId: string,
    items: CreateSaleDto['items'],
    session: ClientSession,
    isAdmin = false,
    /** Only for an order booked offline and synced later (its booker saw stock that was gone by then): a line the stock cannot cover is kept, marked out of stock, instead of refusing the whole order. Online bookings always stay strict. */
    allowShort = false,
  ): Promise<PlannedLine[]> {
    const planned: PlannedLine[] = [];
    const errors: string[] = [];
    const saleRateMode: SaleRateMode =
      (await this.branchModel.findOne({ _id: new Types.ObjectId(branchId), tenantId: new Types.ObjectId(tenantId) }).select('saleRateMode').lean().session(session))
        ?.saleRateMode ?? 'HIGHEST_TP';

    for (const item of items) {
      try {
        const product = await this.productModel
          .findOne({
            _id: new Types.ObjectId(item.productId),
            tenantId: new Types.ObjectId(tenantId),
            branchId: new Types.ObjectId(branchId),
          })
          .session(session);
        if (!product) {
          throw new BadRequestException(`Product ${item.productId} not found`);
        }

        const bonusQuantity = item.bonusQuantity ?? 0;
        if (item.quantity + bonusQuantity <= 0) {
          throw new BadRequestException(`Quantity for ${product.name} must be greater than 0`);
        }
        const forProduct = { tenantId, branchId, productId: item.productId, productName: product.name, session };
        let allocationMode: PlannedLine['allocationMode'] = 'FEFO';
        let allocations: AllocationLine[] = [];
        let bonusAllocations: AllocationLine[] = [];
        let outOfStock = false;
        try {
        if (bonusQuantity > 0 && !item.manualAllocations?.length && !item.bonusManualAllocations?.length) {
          // Paid and free units come from the same FEFO run, so they cannot both claim the same stock.
          const all = await this.batchAllocationService.allocate({ ...forProduct, quantity: item.quantity + bonusQuantity });
          ({ paid: allocations, bonus: bonusAllocations } = splitBonus(all.allocations, item.quantity));
        } else {
          if (item.quantity > 0) {
            const paid = await this.batchAllocationService.allocate({
              ...forProduct,
              quantity: item.quantity,
              manualAllocations: item.manualAllocations,
            });
            allocationMode = paid.allocationMode;
            allocations = paid.allocations;
          }
          if (bonusQuantity > 0) {
            const free = await this.batchAllocationService.allocate({
              ...forProduct,
              quantity: bonusQuantity,
              manualAllocations: item.bonusManualAllocations,
            });
            if (item.quantity === 0) allocationMode = free.allocationMode;
            bonusAllocations = free.allocations;
          }
        }
        } catch (shortage) {
          if (!allowShort || !(shortage instanceof InsufficientStockException)) throw shortage;
          outOfStock = true;
          allocationMode = 'FEFO';
          allocations = [];
          bonusAllocations = [];
        }

        // Sales are made at the branch's sale rate unless the caller overrides it: the highest TP among the product's batches in
        // stock (default), or the TP of the batch drawn from (Batch Wise). After discount the price is never below the dealer
        // price (DP, CP + 6%) for an order booker, or below CP for an admin (who lowers a confirmed order's price); batch-wise
        // that is the drawn batch's own CP and DP.
        const drawn = allocations.length
          ? await this.batchModel.find({ _id: { $in: allocations.map((a) => a.batchId) } }).select('sellingPrice purchasePrice').lean().session(session)
          : [];
        const inStock =
          item.unitPrice === undefined && saleRateMode === 'HIGHEST_TP'
            ? await this.batchModel
                .find({
                  tenantId: new Types.ObjectId(tenantId),
                  branchId: new Types.ObjectId(branchId),
                  productId: new Types.ObjectId(item.productId),
                  deletedAt: null,
                  quantity: { $gt: 0 },
                })
                .select('quantity sellingPrice')
                .lean()
                .session(session)
            : [];
        const defaultRate = saleRateMode === 'BATCH_WISE' ? batchTp(drawn, product.tp) : highestTp(inStock, product.tp);
        const unitPrice = roundPrice(item.unitPrice ?? defaultRate);
        const netUnitPrice = unitPrice * (1 - (item.discountPercent ?? 0) / 100);
        const floor = minSalePrice(floorCp(saleRateMode, drawn, product.cp), isAdmin);
        if (roundPrice(netUnitPrice) < floor) {
          throw new BadRequestException(
            belowMinPriceMessage(product.name, roundPrice(netUnitPrice), floor, isAdmin),
          );
        }

        // Rounded to 2 decimals at every step, so the invoice total is exactly the sum of its printed lines.
        const lineSubtotal = roundMoney(item.quantity * unitPrice);
        const lineDiscount = roundMoney(lineSubtotal * ((item.discountPercent ?? 0) / 100));
        const taxable = lineSubtotal - lineDiscount;
        const lineTax = roundMoney(taxable * ((item.taxPercent ?? 0) / 100));

        planned.push({
          productId: item.productId,
          productName: product.name,
          quantity: item.quantity,
          unitPrice,
          discountPercent: item.discountPercent,
          taxPercent: item.taxPercent,
          lineSubtotal,
          lineDiscount,
          lineTax,
          lineTotal: taxable + lineTax,
          allocationMode,
          allocations,
          bonusQuantity,
          bonusAllocations,
          ...(outOfStock ? { outOfStock: true } : {}),
        });
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
    }

    if (errors.length > 0) {
      throw new BadRequestException(errors.join('; '));
    }

    return planned;
  }

  /** A planned line as stored on an invoice or a delivery challan. */
  storedItem(l: PlannedLine, priceFlagged?: boolean) {
    const copy = (a: AllocationLine) => ({ batchId: a.batchId, batchNumber: a.batchNumber, expiryDate: a.expiryDate, quantity: a.quantity });
    return {
      productId: new Types.ObjectId(l.productId),
      productName: l.productName,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      priceFlagged,
      discountPercent: l.discountPercent,
      taxPercent: l.taxPercent,
      lineTotal: l.lineTotal,
      allocationMode: l.allocationMode,
      batchAllocations: l.allocations.map(copy),
      bonusQuantity: l.bonusQuantity,
      bonusAllocations: l.bonusAllocations.map(copy),
      ...(l.fromChallan ? { fromChallan: true } : {}),
      ...(l.outOfStock ? { outOfStock: true } : {}),
    };
  }

  /** The OPEN delivery challans of this customer, in this branch; anything else is refused. */
  private async loadOpenChallans(
    tenantId: string,
    branchId: string,
    customerId: string | undefined,
    ids: string[],
    session: ClientSession,
  ): Promise<DeliveryChallanDocument[]> {
    const unique = [...new Set(ids)];
    if (!customerId) throw new BadRequestException('Choose the customer of the delivery challan');
    const challans = await this.challanModel
      .find({
        _id: { $in: unique },
        tenantId: new Types.ObjectId(tenantId),
        branchId: new Types.ObjectId(branchId),
        customerId,
        status: 'OPEN',
        deletedAt: null,
      })
      .session(session);
    if (challans.length !== unique.length) {
      throw new ConflictException('A delivery challan is no longer open for this customer. Refresh and try again.');
    }
    return challans;
  }

  /** Pass 2: apply every allocation with a guarded conditional update, writing the SALE_OUT movements. */
  async applyPlan(
    tenantId: string,
    branchId: string,
    userId: string,
    planned: PlannedLine[],
    session: ClientSession,
    saleId?: string,
  ) {
    for (const line of planned) {
      for (const allocation of [...line.allocations, ...line.bonusAllocations]) {
        const updated = await this.batchModel.updateOne(
          { _id: allocation.batchId, quantity: { $gte: allocation.quantity } },
          { $inc: { quantity: -allocation.quantity } },
          { session },
        );
        if (updated.matchedCount !== 1) {
          throw new BadRequestException(
            `Stock for batch "${allocation.batchNumber}" changed before this sale could complete — please retry`,
          );
        }

        await this.stockMovementModel.create(
          [
            {
              tenantId: new Types.ObjectId(tenantId),
              branchId: new Types.ObjectId(branchId),
              productId: new Types.ObjectId(line.productId),
              batchId: allocation.batchId,
              type: StockMovementType.SALE_OUT,
              quantity: allocation.quantity,
              referenceType: 'SALE',
              ...(saleId ? { referenceId: saleId } : {}),
              performedBy: new Types.ObjectId(userId),
            },
          ],
          { session },
        );
      }
    }
  }

  /**
   * Two-pass: plan every line's batch allocation and price first (pure
   * reads, collecting every shortfall into one error before any write),
   * then apply every allocation with a guarded conditional $inc. The guard
   * is what actually prevents overselling — a snapshot read taken during
   * planning doesn't stop a concurrent sale from claiming the same stock
   * before this transaction commits its writes.
   */
  /**
   * Which of these lines were sold at an unusual price, for the invoice to highlight. A line is normal when its unit price is
   * the product's TP now, or what this customer paid for the product the last time; anything else is flagged. Walk-in sales
   * (no customer) are compared with the TP only. `excludeSaleId`: the sale being edited, so its own old price is not "last time".
   */
  /**
   * The price each product was last sold to this customer at (confirmed sales only, newest first), by product id; empty
   * for a walk-in. Sale and customer ids are string ids; the product ids in the lines are ObjectIds.
   */
  private async lastPaidPrices(
    tenantId: string,
    branchId: string | null,
    customerId: string | undefined,
    productIds: Types.ObjectId[],
    excludeSaleId?: string,
  ): Promise<Map<string, number>> {
    const lastPaid = new Map<string, number>();
    if (!customerId || productIds.length === 0) return lastPaid;
    const rows = await this.saleModel.aggregate<{ _id: Types.ObjectId; price: number }>([
      {
        $match: this.withTenantAndBranch(tenantId, branchId, {
          deletedAt: null,
          ...NOT_PENDING,
          customerId,
          ...(excludeSaleId ? { _id: { $ne: excludeSaleId } } : {}),
          'items.productId': { $in: productIds },
        }),
      },
      { $unwind: '$items' },
      { $match: { 'items.productId': { $in: productIds } } },
      { $sort: { saleDate: -1, createdAt: -1 } },
      { $group: { _id: '$items.productId', price: { $first: '$items.unitPrice' } } },
    ]);
    for (const r of rows) lastPaid.set(r._id.toString(), r.price);
    return lastPaid;
  }

  /** A pending order's lines with the price the customer last paid for each product, so the review can show above or below it. */
  private async withLastPrices(response: SaleType, sale: SaleDocument): Promise<SaleType> {
    if (!response.customerId) return response;
    const ids = [...new Set(sale.items.map((i) => i.productId.toString()))].map((p) => new Types.ObjectId(p));
    const last = await this.lastPaidPrices(sale.tenantId.toString(), sale.branchId.toString(), response.customerId, ids, sale.id);
    return {
      ...response,
      items: response.items.map((item) => (last.has(item.productId) ? { ...item, lastPrice: last.get(item.productId) } : item)),
    };
  }

  private async priceFlags(
    tenantId: string,
    branchId: string | null,
    customerId: string | undefined,
    lines: Array<{ productId: string; unitPrice: number }>,
    excludeSaleId?: string,
  ): Promise<boolean[]> {
    const ids = [...new Set(lines.map((l) => l.productId))].map((p) => new Types.ObjectId(p));
    const products = await this.productModel.find({ _id: { $in: ids }, tenantId: new Types.ObjectId(tenantId) }).select('tp');
    const tp = new Map(products.map((p) => [p.id as string, p.tp]));
    const lastPaid = await this.lastPaidPrices(tenantId, branchId, customerId, ids, excludeSaleId);

    return lines.map((l) => {
      const trade = tp.get(l.productId);
      return trade !== undefined && isUnusualPrice(l.unitPrice, trade, lastPaid.get(l.productId));
    });
  }

  /** Sales of one branch are saved one at a time per API process: they all update the branch's invoice counter, batches and ledger, and overlapping transactions on those documents collide and retry. */
  private readonly saleLock = new KeyedMutex();

  async createSale(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: CreateSaleDto,
    orderBooker: OrderBooker,
    pending = false,
    isAdmin = false,
    queuedOffline = false,
  ): Promise<SaleType> {
    // A replay of an already-applied request returns the earlier sale without waiting in the queue.
    const replay = await this.findReplay(tenantId, dto.clientOpId);
    if (replay) return replay;
    const t = phaseTrace('sale-queue');
    return this.saleLock.run(`${tenantId}:${branchId}`, () => {
      t.mark('waited');
      return this.createSaleLocked(tenantId, branchId, userId, dto, orderBooker, pending, isAdmin, queuedOffline).finally(() => t.done());
    });
  }

  private async createSaleLocked(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: CreateSaleDto,
    orderBooker: OrderBooker,
    pending = false,
    isAdmin = false,
    queuedOffline = false,
  ): Promise<SaleType> {
    // A replay of an already-applied request (offline PWA) returns the sale that request created.
    const replay = await this.findReplay(tenantId, dto.clientOpId);
    if (replay) return replay;
    const tr = phaseTrace('sale');
    const session = await this.connection.startSession();
    try {
      let result: SaleDocument | null = null;

      await session.withTransaction(async () => {
        const branch = await this.branchModel
          .findOne({ _id: new Types.ObjectId(branchId), tenantId: new Types.ObjectId(tenantId) })
          .session(session);
        if (!branch) throw new NotFoundException('Branch not found');

        let customer: CustomerDocument | null = null;
        // An order always names its customer: the branch's walk-in customer (who pays in full) or a real one.
        if (!dto.customerId) throw new BadRequestException('Choose a customer. Pick the Walk-in Customer for a walk-in sale');
        {
          customer = await this.customerModel
            .findOne({
              _id: dto.customerId,
              tenantId: new Types.ObjectId(tenantId),
              branchId: new Types.ObjectId(branchId), // customers are branch-owned
              deletedAt: null,
            })
            .session(session);
          if (!customer) throw new NotFoundException('Customer not found');
          if (customer.isActive === false) throw new ConflictException('This customer is inactive. Activate it to make a new sale');
        }

        // Lines of delivery challans come with their stock already out: they are added to the sale as they are, and only
        // the lines added now are planned and taken from stock.
        const challans = dto.deliveryChallanIds?.length
          ? await this.loadOpenChallans(tenantId, branchId, dto.customerId, dto.deliveryChallanIds, session)
          : [];
        const challanLines = challans.flatMap((c) => c.items.map((item) => ({ ...plannedFromItem(item as never), fromChallan: true })));
        if (dto.items.length + challanLines.length === 0) throw new BadRequestException('Add at least one item');
        tr.mark('branch+customer');
        const newLines = await this.planItems(tenantId, branchId, dto.items, session, isAdmin, pending && queuedOffline);
        tr.mark('plan');
        const newFlags = await this.priceFlags(tenantId, branchId, dto.customerId, newLines);
        tr.mark('priceFlags');
        await this.applyPlan(tenantId, branchId, userId, newLines, session);
        tr.mark('applyStock');
        const planned = [...challanLines, ...newLines];
        const priceFlags = [...challanLines.map(() => false), ...newFlags];

        const subtotal = planned.reduce((sum, l) => sum + l.lineSubtotal, 0);
        const discountTotal = planned.reduce((sum, l) => sum + l.lineDiscount, 0);
        const taxTotal = planned.reduce((sum, l) => sum + l.lineTax, 0);
        // The invoice total is a whole amount (1,012.2 becomes 1,012); the lines keep their decimals.
        const grandTotal = roundWhole(planned.reduce((sum, l) => sum + l.lineTotal, 0));

        // A pending order is numbered PO-{branch code}-000001 now; its invoice number is issued on
        // confirmation, so rejected orders never use one up.
        let invoiceNumber: string | undefined;
        let orderNumber: string | undefined;
        if (pending) {
          const orderSeq = await this.sequenceService.next(tenantId, branchId, 'order', session);
          orderNumber = `PO-${branch.code}-${String(orderSeq).padStart(6, '0')}`;
        } else {
          const seq = await this.sequenceService.next(tenantId, branchId, 'sale', session);
          // Per (tenant, branch) counter, so every branch and tenant starts again at 0001.
          invoiceNumber = String(seq).padStart(4, '0');
        }

        // dto.paymentStatus only fills in a missing amountPaid; the stored status is
        // always derived from the amount so the two can never disagree.
        let { amountPaid, paymentStatus } = resolvePayment(
          grandTotal,
          dto.paymentStatus,
          dto.amountPaid,
          grandTotal,
        );

        if (customer.isWalkIn && amountPaid < grandTotal - 0.01) {
          throw new BadRequestException('A walk-in sale must be paid in full');
        }

        // Paying from the customer's advance: no cash moves, the advance is spent first and whatever is left
        // follows the normal payment fields. The customer row is written first so two invoices created at the
        // same moment write-conflict instead of spending the same advance twice.
        let advanceApplied = 0;
        if (dto.applyAdvance) {
          if (pending) throw new BadRequestException('An advance cannot be applied to a pending order');
          if (!customer) throw new BadRequestException('Choose a customer to apply an advance');
          advanceApplied = await this.spendAdvance(tenantId, customer.id, grandTotal, session);
          if (!(advanceApplied > 0)) throw new BadRequestException('This customer has no advance to apply');
          const cashPaid = roundMoney(Math.min(dto.amountPaid ?? 0, grandTotal - advanceApplied));
          ({ amountPaid, paymentStatus } = resolvePayment(
            grandTotal,
            undefined,
            advanceApplied + cashPaid,
            grandTotal,
          ));
        }

        // Frozen on the invoice: what the customer owed before this invoice existed.
        const previousBalance = customer
          ? roundWhole(Math.max(await this.partyBalance.getCustomerBalance(tenantId, customer.id), 0))
          : undefined;
        tr.mark('seq+balance');

        const [created] = await this.saleModel.create(
          [
            {
              tenantId: new Types.ObjectId(tenantId),
              branchId: new Types.ObjectId(branchId),
              customerId: dto.customerId,
              invoiceNumber,
              orderNumber,
              status: pending ? SaleStatus.PENDING : SaleStatus.CONFIRMED,
              items: planned.map((l, i) => this.storedItem(l, priceFlags[i])),
              subtotal,
              discountTotal,
              taxTotal,
              grandTotal,
              paymentMethod: dto.paymentMethod,
              paymentStatus,
              amountPaid,
              advanceApplied,
              previousBalance,
              saleDate: dto.saleDate ? new Date(dto.saleDate) : new Date(),
              notes: dto.notes,
              paymentTerms: dto.paymentTerms,
              createdBy: new Types.ObjectId(userId),
              orderBookerId: new Types.ObjectId(orderBooker.id),
              orderBookerName: orderBooker.name,
              clientOpId: dto.clientOpId,
            },
          ],
          { session },
        );

        tr.mark('saleInsert');
        if (challans.length > 0) {
          const closed = await this.challanModel.updateMany(
            { _id: { $in: challans.map((c) => c._id) }, status: 'OPEN' },
            { $set: { status: 'INVOICED', saleId: created.id } },
            { session },
          );
          if (closed.modifiedCount !== challans.length) {
            throw new ConflictException('A delivery challan was just used by another sale. Refresh and try again.');
          }
        }

        if (!pending) {
          await this.postingService.postSaleEntry({
            tenantId,
            branchId,
            saleId: created.id,
            saleDate: created.saleDate,
            customerId: dto.customerId,
            subtotal,
            discountTotal,
            taxTotal,
            grandTotal,
            amountPaid,
            advanceApplied,
            items: planned.map((l) => ({
              productId: l.productId,
              // Free units cost money too, so they are posted with the paid ones (revenue ignores them).
              batchAllocations: [...l.allocations, ...l.bonusAllocations].map((a) => ({
                batchId: a.batchId,
                quantity: a.quantity,
              })),
            })),
            createdBy: userId,
            session,
          });
        }

        tr.mark('journal');
        result = created;
      });
      tr.mark('commit');

      const populated = await this.saleModel.findById(result!._id).populate('customerId', 'name address city territory phone licenseNumber licenseExpiry');
      tr.mark('populate');
      tr.done();
      return this.toSaleResponse(populated!);
    } catch (err) {
      // Two concurrent copies of the same request: the one that lost the unique index returns the winner's sale.
      const e = err as { code?: number; keyPattern?: Record<string, unknown> };
      if (e.code === 11000 && dto.clientOpId && e.keyPattern && 'clientOpId' in e.keyPattern) {
        const winner = await this.findReplay(tenantId, dto.clientOpId);
        if (winner) return winner;
      }
      throw err;
    } finally {
      await session.endSession();
    }
  }

  /** The sale an earlier copy of this request created, if any. */
  private async findReplay(tenantId: string, clientOpId?: string): Promise<SaleType | null> {
    if (!clientOpId) return null;
    const existing = await this.saleModel
      .findOne({ tenantId: new Types.ObjectId(tenantId), clientOpId })
      .populate('customerId', 'name address city territory phone licenseNumber licenseExpiry');
    return existing ? this.toSaleResponse(existing) : null;
  }

  /**
   * Edits an unpaid sale in one transaction. The sale's editVersion is bumped first, so a payment
   * recorded at the same moment (which also bumps it) write-conflicts with this transaction; the
   * retry then re-reads the sale and the lock check below rejects it with 409. The old stock is put
   * back, the new lines are planned/applied with exactly the create logic (FEFO/manual allocation,
   * price floor: DP for an order booker, CP for an admin), and the sale's journal entry is updated in place. The invoice number is kept.
   */
  async updateSale(
    tenantId: string,
    branchId: string | null,
    userId: string,
    id: string,
    dto: UpdateSaleDto,
    isAdmin = false,
  ): Promise<SaleType> {
    const session = await this.connection.startSession();
    try {
      let resultId = id;
      await session.withTransaction(async () => {
        const filter = this.withTenantAndBranch(tenantId, branchId, { _id: id, ...NOT_PENDING });
        const sale = await this.saleModel.findOne(filter).session(session);
        if (!sale) throw new NotFoundException('Sale not found');
        const saleBranchId = sale.branchId.toString();

        const branch = await this.branchModel
          .findOne({ _id: sale.branchId, tenantId: new Types.ObjectId(tenantId) })
          .session(session);
        if (!branch) throw new NotFoundException('Branch not found');
        if (branch.isActive === false) {
          throw new ForbiddenException('Branch is inactive; invoices in it can no longer be edited');
        }

        // Take the invoice's write lock before checking, so a concurrent payment cannot slip through.
        await this.saleModel.updateOne({ _id: sale._id }, { $inc: { editVersion: 1 } }, { session });
        await this.invoiceLock.assertEditable(
          tenantId,
          sale.id,
          { amountPaid: sale.amountPaid, returnedTotal: sale.returnedTotal, returnStatus: sale.returnStatus, cancelled: !!sale.deletedAt },
          session,
        );

        const customerId = dto.customerId ?? sale.customerId?.toString();
        if (dto.customerId) {
          const customer = await this.customerModel
            .findOne({
              _id: dto.customerId,
              tenantId: new Types.ObjectId(tenantId),
              branchId: sale.branchId,
              deletedAt: null,
            })
            .session(session);
          if (!customer) throw new NotFoundException('Customer not found');
          if (customer.isWalkIn) throw new BadRequestException('A walk-in sale is paid in full, so it cannot be moved to unpaid. Choose a real customer');
        }

        const before = this.auditSnapshot(sale);

        // Lines that came from a delivery challan stay exactly as they are: their stock was taken by the challan.
        const keptLines = sale.items.filter((item) => item.fromChallan).map((item) => ({ ...plannedFromItem(item as never), fromChallan: true }));
        const keptItems = sale.items.filter((item) => item.fromChallan);
        if (dto.items.length + keptLines.length === 0) throw new BadRequestException('Add at least one item');

        // Put the old stock back so the new plan does not compete with this sale's own batches.
        for (const item of sale.items.filter((i) => !i.fromChallan)) {
          for (const allocation of allocationsOf(item)) {
            await this.batchModel.updateOne(
              { _id: allocation.batchId },
              { $inc: { quantity: allocation.quantity } },
              { session },
            );
            await this.stockMovementModel.create(
              [
                {
                  tenantId: sale.tenantId,
                  branchId: sale.branchId,
                  productId: item.productId,
                  batchId: allocation.batchId,
                  type: StockMovementType.ADJUSTMENT_ADD,
                  quantity: allocation.quantity,
                  reason: `Sale ${sale.invoiceNumber} edited`,
                  referenceType: 'SALE',
                  referenceId: sale._id,
                  performedBy: new Types.ObjectId(userId),
                },
              ],
              { session },
            );
          }
        }

        const newLines = await this.planItems(tenantId, saleBranchId, dto.items, session, isAdmin);
        const newFlags = await this.priceFlags(tenantId, saleBranchId, sale.customerId?.toString(), newLines, sale.id);
        await this.applyPlan(tenantId, saleBranchId, userId, newLines, session, sale.id);
        const planned = [...keptLines, ...newLines];

        const subtotal = planned.reduce((sum, l) => sum + l.lineSubtotal, 0);
        const discountTotal = planned.reduce((sum, l) => sum + l.lineDiscount, 0);
        const taxTotal = planned.reduce((sum, l) => sum + l.lineTax, 0);
        // The invoice total is a whole amount (1,012.2 becomes 1,012); the lines keep their decimals.
        const grandTotal = roundWhole(planned.reduce((sum, l) => sum + l.lineTotal, 0));

        sale.items = [...keptItems, ...newLines.map((l, i) => this.storedItem(l, newFlags[i]))] as typeof sale.items;
        sale.subtotal = subtotal;
        sale.discountTotal = discountTotal;
        sale.taxTotal = taxTotal;
        sale.grandTotal = grandTotal;
        // Only unpaid sales are editable, so nothing has been paid against the new total either.
        sale.amountPaid = 0;
        sale.paymentStatus = PaymentStatus.UNPAID;
        if (dto.customerId !== undefined) sale.customerId = dto.customerId as any;
        if (dto.saleDate) sale.saleDate = new Date(dto.saleDate);
        if (dto.notes !== undefined) sale.notes = dto.notes;
        if (dto.paymentTerms !== undefined) sale.paymentTerms = dto.paymentTerms;
        await sale.save({ session });

        // The invoice's own ledger entry is rewritten in place (same JE, new lines/totals); no reversal row.
        await this.postingService.editSaleEntryInPlace({
          tenantId,
          branchId: saleBranchId,
          saleId: sale.id,
          saleDate: sale.saleDate,
          customerId,
          subtotal,
          discountTotal,
          taxTotal,
          grandTotal,
          amountPaid: 0,
          items: planned.map((l) => ({
            productId: l.productId,
            batchAllocations: [...l.allocations, ...l.bonusAllocations].map((a) => ({ batchId: a.batchId, quantity: a.quantity })),
          })),
          createdBy: userId,
          session,
        });

        await this.invoiceAudit.log(
          {
            tenantId,
            branchId: saleBranchId,
            invoiceType: 'SALE',
            invoiceId: sale.id,
            invoiceNumber: sale.invoiceNumber ?? '',
            actorId: userId,
            before,
            after: this.auditSnapshot(sale),
          },
          session,
        );
        resultId = sale.id;
      });

      const populated = await this.saleModel.findById(resultId).populate('customerId', 'name address city territory phone licenseNumber licenseExpiry');
      return this.toSaleResponse(populated!);
    } finally {
      await session.endSession();
    }
  }

  /**
   * Edits an order that is still waiting in Process Orders, so its Order Booker can add items or change lines. Like
   * updateSale the old stock goes back and the new lines are planned and taken, but a pending order has no invoice
   * number, journal entry or lock to touch. Process Orders reads the order live, so it shows the new lines at once;
   * an order that was confirmed or rejected meanwhile is a 409.
   */
  async updatePendingOrder(
    tenantId: string,
    branchId: string | null,
    userId: string,
    id: string,
    dto: UpdateSaleDto,
    isAdmin = false,
    queuedOffline = false,
  ): Promise<SaleType> {
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const sale = await this.saleModel
          .findOne(this.withTenantAndBranch(tenantId, branchId, { _id: id, deletedAt: null }))
          .session(session);
        if (!sale) throw new NotFoundException('Order not found');
        if (sale.status !== SaleStatus.PENDING) {
          throw new ConflictException('This order was already processed and can no longer be edited');
        }
        const saleBranchId = sale.branchId.toString();

        // Writing the order first makes a Process Orders confirmation at the same moment write-conflict with this
        // transaction; the retry then finds the order no longer pending (409 above).
        await this.saleModel.updateOne({ _id: sale._id }, { $inc: { editVersion: 1 } }, { session });

        const customerId = dto.customerId ?? sale.customerId?.toString();
        const customer = await this.customerModel
          .findOne({
            _id: customerId,
            tenantId: new Types.ObjectId(tenantId),
            branchId: sale.branchId,
            deletedAt: null,
          })
          .session(session);
        if (!customer) throw new NotFoundException('Customer not found');

        const keptLines = sale.items.filter((item) => item.fromChallan).map((item) => ({ ...plannedFromItem(item as never), fromChallan: true }));
        const keptItems = sale.items.filter((item) => item.fromChallan);
        if (dto.items.length + keptLines.length === 0) throw new BadRequestException('Add at least one item');

        for (const item of sale.items.filter((i) => !i.fromChallan)) {
          for (const allocation of allocationsOf(item)) {
            await this.batchModel.updateOne(
              { _id: allocation.batchId },
              { $inc: { quantity: allocation.quantity } },
              { session },
            );
            await this.stockMovementModel.create(
              [
                {
                  tenantId: sale.tenantId,
                  branchId: sale.branchId,
                  productId: item.productId,
                  batchId: allocation.batchId,
                  type: StockMovementType.ADJUSTMENT_ADD,
                  quantity: allocation.quantity,
                  reason: `Order ${sale.orderNumber} edited`,
                  referenceType: 'SALE',
                  referenceId: sale._id,
                  performedBy: new Types.ObjectId(userId),
                },
              ],
              { session },
            );
          }
        }

        const newLines = await this.planItems(tenantId, saleBranchId, dto.items, session, isAdmin, queuedOffline);
        const newFlags = await this.priceFlags(tenantId, saleBranchId, customerId, newLines, sale.id);
        await this.applyPlan(tenantId, saleBranchId, userId, newLines, session, sale.id);
        const planned = [...keptLines, ...newLines];

        const subtotal = planned.reduce((sum, l) => sum + l.lineSubtotal, 0);
        const discountTotal = planned.reduce((sum, l) => sum + l.lineDiscount, 0);
        const taxTotal = planned.reduce((sum, l) => sum + l.lineTax, 0);
        const grandTotal = roundWhole(planned.reduce((sum, l) => sum + l.lineTotal, 0));

        // Whatever an admin collected at booking stays, but never more than the new total; a walk-in order is always
        // paid in full, so its payment follows the total.
        const amountPaid = customer.isWalkIn ? grandTotal : Math.min(sale.amountPaid ?? 0, grandTotal);
        const payment = resolvePayment(grandTotal, undefined, amountPaid, grandTotal);

        sale.items = [...keptItems, ...newLines.map((l, i) => this.storedItem(l, newFlags[i]))] as typeof sale.items;
        sale.subtotal = subtotal;
        sale.discountTotal = discountTotal;
        sale.taxTotal = taxTotal;
        sale.grandTotal = grandTotal;
        sale.amountPaid = payment.amountPaid;
        sale.paymentStatus = payment.paymentStatus;
        if (dto.customerId !== undefined) sale.customerId = dto.customerId as any;
        if (dto.saleDate) sale.saleDate = new Date(dto.saleDate);
        if (dto.notes !== undefined) sale.notes = dto.notes;
        if (dto.paymentTerms !== undefined) sale.paymentTerms = dto.paymentTerms;
        await sale.save({ session });
      });
      return this.toSaleDetailResponse(await this.findOne(tenantId, branchId, id, null, true));
    } finally {
      await session.endSession();
    }
  }

  /** Orders still waiting to be processed (any day), newest first: one Order Booker's, or every booker's when `orderBookerId` is null. */
  async myPendingOrders(tenantId: string, branchId: string | null, orderBookerId: string | null): Promise<PendingOrderRow[]> {
    const orders = await this.saleModel
      .find(
        this.withTenantAndBranch(tenantId, branchId, {
          deletedAt: null,
          status: SaleStatus.PENDING,
          ...(orderBookerId ? { orderBookerId: new Types.ObjectId(orderBookerId) } : {}),
        }),
      )
      .populate('customerId', 'name territory')
      .sort({ createdAt: -1 });
    return orders.map((o) => {
      const obj = o.toObject() as any;
      return {
        id: obj._id.toString(),
        orderNumber: obj.orderNumber ?? '',
        placedAt: new Date(obj.createdAt).toISOString(),
        customerName: typeof obj.customerId === 'object' && obj.customerId ? customerLabel(obj.customerId.name, obj.customerId.territory) : undefined,
        orderBookerName: obj.orderBookerName,
        itemCount: obj.items.length,
        outOfStockCount: obj.items.filter((i: any) => i.outOfStock).length || undefined,
        grandTotal: obj.grandTotal,
      };
    });
  }

  private auditSnapshot(sale: SaleDocument): Record<string, unknown> {
    return JSON.parse(
      JSON.stringify({
        customerId: sale.customerId,
        saleDate: sale.saleDate,
        notes: sale.notes,
        paymentTerms: sale.paymentTerms,
        items: sale.items,
        subtotal: sale.subtotal,
        discountTotal: sale.discountTotal,
        taxTotal: sale.taxTotal,
        grandTotal: sale.grandTotal,
      }),
    );
  }

  /**
   * Voids a sale and restores every batch it drew from, in its own
   * transaction. Posts an equal-and-opposite reversing journal entry
   * (AccountingPostingService.postSaleCancellationEntry) rather than
   * touching any balance field directly — the ledger is the only source
   * of truth for the resulting customer balance.
   */
  /**
   * Admin-only: hand a sale to another Order Booker. Works on paid or locked invoices (it changes no money
   * or stock), updates the name inherited by returns and payments, and leaves an audit record.
   */
  async reassignOrderBooker(
    tenantId: string,
    branchId: string | null,
    actorId: string,
    id: string,
    targetId: string,
    reason?: string,
  ): Promise<SaleType> {
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const filter = this.withTenantAndBranch(tenantId, branchId, { _id: id, deletedAt: null, ...NOT_PENDING });
        const sale = await this.saleModel.findOne(filter).session(session);
        if (!sale) throw new NotFoundException('Sale not found');
        const booker = await this.orderBookers.resolveEligible(tenantId, sale.branchId.toString(), targetId);
        if (sale.orderBookerId?.toString() === booker.id) {
          throw new BadRequestException('The sale already belongs to that Order Booker');
        }
        const before = { orderBookerId: sale.orderBookerId?.toString(), orderBookerName: sale.orderBookerName };

        await this.saleModel.updateOne(
          { _id: sale._id },
          { $set: { orderBookerId: new Types.ObjectId(booker.id), orderBookerName: booker.name } },
          { session },
        );
        await this.returnsService.reassignOrderBookerForSale(tenantId, sale.id, booker, session);
        await this.paymentsService.reassignOrderBookerForSale(tenantId, sale.id, booker, session);
        await this.invoiceAudit.log(
          {
            tenantId,
            branchId: sale.branchId.toString(),
            invoiceType: 'SALE',
            invoiceId: sale.id,
            invoiceNumber: sale.invoiceNumber ?? '',
            actorId,
            action: 'REASSIGN_ORDER_BOOKER',
            reason: reason?.trim() || undefined,
            before,
            after: { orderBookerId: booker.id, orderBookerName: booker.name },
          },
          session,
        );
      });
      return this.toSaleDetailResponse(await this.findOne(tenantId, branchId, id));
    } finally {
      await session.endSession();
    }
  }

  private pendingFilter(tenantId: string, branchId: string | null, date: string, orderBookerId?: string) {
    const { start, end } = orderDayRange(date);
    return this.withTenantAndBranch(tenantId, branchId, {
      deletedAt: null,
      status: SaleStatus.PENDING,
      createdAt: { $gte: start, $lt: end },
      ...(orderBookerId ? { orderBookerId: new Types.ObjectId(orderBookerId) } : {}),
    });
  }

  /** Every order still waiting to be processed, whatever day it was placed (the menu badge). */
  async pendingOrderCount(tenantId: string, branchId: string | null): Promise<PendingOrderCount> {
    const count = await this.saleModel.countDocuments(
      this.withTenantAndBranch(tenantId, branchId, { deletedAt: null, status: SaleStatus.PENDING }),
    );
    return { count };
  }

  /** Each Order Booker with pending orders on `date` (yyyy-mm-dd), and how many. */
  async pendingOrderSummary(
    tenantId: string,
    branchId: string | null,
    date: string,
  ): Promise<PendingOrderBookerSummary[]> {
    const rows = await this.saleModel.aggregate<{ _id: Types.ObjectId; name: string; count: number }>([
      { $match: this.pendingFilter(tenantId, branchId, date) },
      { $sort: { createdAt: -1 } },
      { $group: { _id: '$orderBookerId', name: { $first: '$orderBookerName' }, count: { $sum: 1 } } },
    ]);
    return rows
      .map((r) => ({ orderBookerId: r._id.toString(), orderBookerName: r.name, count: r.count }))
      .sort((a, b) => a.orderBookerName.localeCompare(b.orderBookerName));
  }

  /** One Order Booker's pending orders on `date`, oldest first. */
  async pendingOrders(
    tenantId: string,
    branchId: string | null,
    date: string,
    orderBookerId: string,
  ): Promise<PendingOrderRow[]> {
    const orders = await this.saleModel
      .find(this.pendingFilter(tenantId, branchId, date, orderBookerId))
      .populate('customerId', 'name address city territory phone licenseNumber licenseExpiry')
      .sort({ createdAt: 1 });

    // What confirming would take from each customer's advance, oldest order first (as confirmOrders does), so the
    // label matches the result. Orders of other bookers confirmed in the same batch are not known here.
    const left = new Map<string, number>();
    const advanceOf = new Map<string, number>();
    // One order at a time (not in parallel): each order must see what the orders before it already take from the same
    // customer's advance, or two orders would both show the whole advance.
    const rows: PendingOrderRow[] = [];
    for (const o of orders) {
      const obj = o.toObject() as any;
      const customer = typeof obj.customerId === 'object' ? obj.customerId : null;
      let advanceWouldCover = 0;
      if (customer?._id) {
        const key = String(customer._id);
        if (!left.has(key)) {
          const balance = Math.max(await this.partyBalance.getCustomerAdvanceBalance(tenantId, key), 0);
          left.set(key, balance);
          advanceOf.set(key, balance);
        }
        advanceWouldCover = roundMoney(Math.min(left.get(key)!, Math.max(obj.grandTotal - (obj.amountPaid ?? 0), 0)));
        left.set(key, roundMoney(left.get(key)! - advanceWouldCover));
      }
      const customerAdvance = customer?._id ? advanceOf.get(String(customer._id)) : undefined;
      rows.push({
        id: obj._id.toString(),
        orderNumber: obj.orderNumber ?? '',
        placedAt: new Date(obj.createdAt).toISOString(),
        customerName: customer ? customerLabel(customer.name, customer.territory) : undefined,
        itemCount: obj.items.length,
        outOfStockCount: obj.items.filter((i: any) => i.outOfStock).length || undefined,
        grandTotal: obj.grandTotal,
        advanceWouldCover: advanceWouldCover > 0.005 ? advanceWouldCover : undefined,
        customerAdvance: customerAdvance !== undefined && customerAdvance > 0.005 ? customerAdvance : undefined,
      });
    }
    return rows;
  }

  /** Every pending order of one Order Booker on `date`, in full (lines included), oldest first. */
  async pendingOrdersPreview(
    tenantId: string,
    branchId: string | null,
    date: string,
    orderBookerId: string,
  ): Promise<SaleType[]> {
    const orders = await this.saleModel
      .find(this.pendingFilter(tenantId, branchId, date, orderBookerId))
      .populate('customerId', 'name address city territory phone licenseNumber licenseExpiry')
      .sort({ createdAt: 1 });
    // With each product's packing (and description), as on the invoice.
    return Promise.all(
      orders.map(async (o) => this.withLastPrices(await this.withProductInfo(this.toSaleResponse(o)), o)),
    );
  }

  /** Loads the selected orders inside the transaction; any that is missing or no longer pending fails the whole batch. */
  private async loadPendingOrders(
    tenantId: string,
    branchId: string | null,
    saleIds: string[],
    session: ClientSession,
  ): Promise<SaleDocument[]> {
    const ids = [...new Set(saleIds)];
    const orders = await this.saleModel
      .find(
        this.withTenantAndBranch(tenantId, branchId, {
          _id: { $in: ids },
          deletedAt: null,
          status: SaleStatus.PENDING,
        }),
      )
      .session(session);
    if (orders.length !== ids.length) {
      throw new ConflictException('Some of the selected orders are no longer pending — refresh and try again');
    }
    return orders;
  }

  /** Works the subtotal, discount, tax and total out again from the order's lines; what was collected at booking stays, but never more than the new total. */
  private retotalPendingOrder(sale: SaleDocument) {
    let subtotal = 0;
    let discountTotal = 0;
    let taxTotal = 0;
    for (const item of sale.items) {
      const lineSubtotal = roundMoney(item.quantity * item.unitPrice);
      const lineDiscount = roundMoney(lineSubtotal * ((item.discountPercent ?? 0) / 100));
      const lineTax = roundMoney((lineSubtotal - lineDiscount) * ((item.taxPercent ?? 0) / 100));
      item.lineTotal = lineSubtotal - lineDiscount + lineTax;
      subtotal += lineSubtotal;
      discountTotal += lineDiscount;
      taxTotal += lineTax;
    }
    sale.subtotal = subtotal;
    sale.discountTotal = discountTotal;
    sale.taxTotal = taxTotal;
    sale.grandTotal = roundWhole(subtotal - discountTotal + taxTotal);
    const payment = resolvePayment(sale.grandTotal, undefined, Math.min(sale.amountPaid ?? 0, sale.grandTotal), sale.grandTotal);
    sale.amountPaid = payment.amountPaid;
    sale.paymentStatus = payment.paymentStatus;
  }

  /** Units of each product that could be sold today at a branch (expired and empty batches left out). */
  private async availableStock(tenantId: string, branchId: string, productIds: string[]): Promise<Map<string, number>> {
    const rows = await this.batchModel.aggregate<{ _id: Types.ObjectId; qty: number }>([
      {
        $match: {
          tenantId: new Types.ObjectId(tenantId),
          branchId: new Types.ObjectId(branchId),
          productId: { $in: productIds.map((p) => new Types.ObjectId(p)) },
          deletedAt: null,
          quantity: { $gt: 0 },
          expiryDate: { $gte: startOfToday() },
        },
      },
      { $group: { _id: '$productId', qty: { $sum: '$quantity' } } },
    ]);
    return new Map(rows.map((r) => [String(r._id), r.qty]));
  }

  /**
   * An out-of-stock line of a pending order whose stock has only partly run out: the admin lowers its quantity to what is
   * left. The line is planned and takes its stock (strictly), the red goes, and the totals follow.
   */
  async fixOutOfStockQuantity(
    tenantId: string,
    branchId: string | null,
    userId: string,
    id: string,
    index: number,
    quantity: number,
    isAdmin: boolean,
  ): Promise<SaleType> {
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const [sale] = await this.loadPendingOrders(tenantId, branchId, [id], session);
        const item = sale.items[index];
        if (!item?.outOfStock) throw new BadRequestException('This item is not marked out of stock');
        if (quantity < 1 || quantity > item.quantity) {
          throw new BadRequestException(`Enter a quantity from 1 to ${item.quantity}`);
        }
        await this.saleModel.updateOne({ _id: sale._id }, { $inc: { editVersion: 1 } }, { session });
        const [line] = await this.planItems(
          tenantId,
          sale.branchId.toString(),
          [{ productId: item.productId.toString(), quantity, unitPrice: item.unitPrice, discountPercent: item.discountPercent, taxPercent: item.taxPercent }] as CreateSaleDto['items'],
          session,
          isAdmin,
        );
        await this.applyPlan(tenantId, sale.branchId.toString(), userId, [line], session, sale.id);
        sale.items[index] = this.storedItem(line, item.priceFlagged) as (typeof sale.items)[number];
        sale.markModified('items');
        this.retotalPendingOrder(sale);
        await sale.save({ session });
      });
      return this.toSaleDetailResponse(await this.findOne(tenantId, branchId, id, null, true));
    } finally {
      await session.endSession();
    }
  }

  /** Lines a booked order could not take stock for (nothing is deducted for them); they must be deleted before the order is confirmed. */
  private assertNoOutOfStockLines(orders: SaleDocument[]) {
    for (const o of orders) {
      const lines = o.items.filter((i) => i.outOfStock);
      if (lines.length) {
        throw new ConflictException(
          `Order ${o.orderNumber} has ${lines.length} out-of-stock item(s) (${lines.map((i) => i.productName).join(', ')}). Delete them from the order first.`,
        );
      }
    }
  }

  /**
   * Deletes the chosen lines (by position) from a pending order: their stock, if any was taken, goes back, and the totals are
   * worked out again on the lines that remain. Deleting every line rejects the order (null is returned).
   */
  async removePendingOrderItems(
    tenantId: string,
    branchId: string | null,
    userId: string,
    id: string,
    indexes: number[],
  ): Promise<SaleType | null> {
    const current = await this.findOne(tenantId, branchId, id, null, true);
    if (current.status === SaleStatus.PENDING && new Set(indexes).size >= current.items.length && indexes.every((i) => current.items[i])) {
      await this.rejectOrders(tenantId, branchId, userId, [id]);
      return null;
    }
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const [sale] = await this.loadPendingOrders(tenantId, branchId, [id], session);
        const drop = new Set(indexes);
        if ([...drop].some((i) => !sale.items[i])) throw new BadRequestException('Order line not found');
        await this.saleModel.updateOne({ _id: sale._id }, { $inc: { editVersion: 1 } }, { session });

        for (const [i, item] of sale.items.entries()) {
          if (!drop.has(i) || item.fromChallan) continue;
          for (const allocation of allocationsOf(item)) {
            await this.batchModel.updateOne({ _id: allocation.batchId }, { $inc: { quantity: allocation.quantity } }, { session });
            await this.stockMovementModel.create(
              [
                {
                  tenantId: sale.tenantId,
                  branchId: sale.branchId,
                  productId: item.productId,
                  batchId: allocation.batchId,
                  type: StockMovementType.ADJUSTMENT_ADD,
                  quantity: allocation.quantity,
                  reason: `Order ${sale.orderNumber}: item deleted`,
                  referenceType: 'SALE',
                  referenceId: sale._id,
                  performedBy: new Types.ObjectId(userId),
                },
              ],
              { session },
            );
          }
        }

        sale.items = sale.items.filter((_, i) => !drop.has(i)) as typeof sale.items;
        this.retotalPendingOrder(sale);
        await sale.save({ session });
      });
      return this.toSaleDetailResponse(await this.findOne(tenantId, branchId, id, null, true));
    } finally {
      await session.endSession();
    }
  }

  /**
   * Changes the unit prices of a pending order's lines before it is confirmed, so the invoice (and the customer's
   * advance applied to it) is created at the new total. Only prices change: stock, quantities and batches stay as booked.
   * The same floor as a sale applies: DP for an order booker, CP for an admin.
   */
  async updatePendingOrderPrices(
    tenantId: string,
    branchId: string | null,
    id: string,
    lines: Array<{ index: number; unitPrice: number }>,
    isAdmin: boolean,
  ): Promise<SaleType> {
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const [sale] = await this.loadPendingOrders(tenantId, branchId, [id], session);
        const products = await this.productModel
          .find({ _id: { $in: sale.items.map((i) => i.productId) }, tenantId: new Types.ObjectId(tenantId) })
          .session(session);
        const cpOf = new Map(products.map((p) => [p.id as string, p.cp]));
        // Batch Wise branches hold a line to the cost of the batch it was booked from; the others to the product's CP.
        const rateMode: SaleRateMode =
          (await this.branchModel.findOne({ _id: sale.branchId, tenantId: new Types.ObjectId(tenantId) }).select('saleRateMode').lean().session(session))
            ?.saleRateMode ?? 'HIGHEST_TP';
        const drawnBatches = await this.batchModel
          .find({ _id: { $in: sale.items.flatMap((i) => (i.batchAllocations ?? []).map((a) => a.batchId)) } })
          .select('purchasePrice')
          .lean()
          .session(session);
        const batchCost = new Map(drawnBatches.map((b) => [String(b._id), b.purchasePrice]));

        const errors: string[] = [];
        for (const line of lines) {
          const item = sale.items[line.index];
          if (!item) throw new BadRequestException('Order line not found');
          const drawn = (item.batchAllocations ?? []).map((a) => ({ purchasePrice: batchCost.get(String(a.batchId)) }));
          const floor = minSalePrice(floorCp(rateMode, drawn, cpOf.get(item.productId.toString()) ?? 0), isAdmin);
          const net = roundMoney(line.unitPrice * (1 - (item.discountPercent ?? 0) / 100));
          if (net < floor) errors.push(belowMinPriceMessage(item.productName, net, floor, isAdmin));
          item.unitPrice = roundMoney(line.unitPrice);
        }
        if (errors.length) throw new BadRequestException(errors.join('; '));

        // Whole rupees at every step, as when the order was booked, so the total is the sum of the printed lines.
        let subtotal = 0;
        let discountTotal = 0;
        let taxTotal = 0;
        for (const item of sale.items) {
          const lineSubtotal = roundMoney(item.quantity * item.unitPrice);
          const lineDiscount = roundMoney(lineSubtotal * ((item.discountPercent ?? 0) / 100));
          const taxable = lineSubtotal - lineDiscount;
          const lineTax = roundMoney(taxable * ((item.taxPercent ?? 0) / 100));
          item.lineTotal = taxable + lineTax;
          subtotal += lineSubtotal;
          discountTotal += lineDiscount;
          taxTotal += lineTax;
        }
        const flags = await this.priceFlags(
          tenantId,
          sale.branchId.toString(),
          sale.customerId?.toString(),
          sale.items.map((i) => ({ productId: i.productId.toString(), unitPrice: i.unitPrice })),
          sale.id,
        );
        sale.items.forEach((item, i) => (item.priceFlagged = flags[i]));
        sale.subtotal = subtotal;
        sale.discountTotal = discountTotal;
        sale.taxTotal = taxTotal;
        sale.grandTotal = roundWhole(subtotal - discountTotal + taxTotal);
        await sale.save({ session });
      });
      return this.toSaleDetailResponse(await this.findOne(tenantId, branchId, id, null, true));
    } finally {
      await session.endSession();
    }
  }

  /**
   * Confirms the selected orders in one transaction: each gets the next invoice number (oldest order
   * first), its sale journal entry (cash and receivable from the amount paid, revenue, COGS), and
   * becomes CONFIRMED. If any step fails, none of the orders is confirmed.
   */
  async confirmOrders(
    tenantId: string,
    branchId: string | null,
    userId: string,
    saleIds: string[],
    noAdvanceSaleIds: string[] = [],
  ): Promise<number> {
    const skipAdvance = new Set(noAdvanceSaleIds);
    const session = await this.connection.startSession();
    try {
      let processed = 0;
      await session.withTransaction(async () => {
        const orders = sortOrdersForConfirmation(
          await this.loadPendingOrders(tenantId, branchId, saleIds, session),
          (o) => (o as unknown as { createdAt: Date }).createdAt,
        );
        this.assertNoOutOfStockLines(orders);
        processed = 0;
        for (const sale of orders) {
          const saleBranchId = sale.branchId.toString();
          const seq = await this.sequenceService.next(tenantId, saleBranchId, 'sale', session);
          sale.invoiceNumber = String(seq).padStart(4, '0');
          sale.status = SaleStatus.CONFIRMED;
          // A customer's advance pays the order (what the booker already collected comes off first), unless the admin
          // chose to confirm this order without it.
          if (sale.customerId && !skipAdvance.has(sale.id)) {
            const fromAdvance = await this.spendAdvance(
              tenantId,
              sale.customerId,
              roundMoney(sale.grandTotal - sale.amountPaid),
              session,
            );
            if (fromAdvance > 0) {
              sale.advanceApplied = fromAdvance;
              ({ amountPaid: sale.amountPaid, paymentStatus: sale.paymentStatus } = resolvePayment(
                sale.grandTotal,
                undefined,
                sale.amountPaid + fromAdvance,
                sale.grandTotal,
              ));
            }
          }
          await sale.save({ session });

          await this.postingService.postSaleEntry({
            tenantId,
            branchId: saleBranchId,
            saleId: sale.id,
            saleDate: sale.saleDate,
            customerId: sale.customerId,
            subtotal: sale.subtotal,
            discountTotal: sale.discountTotal,
            taxTotal: sale.taxTotal,
            grandTotal: sale.grandTotal,
            amountPaid: sale.amountPaid,
            advanceApplied: sale.advanceApplied ?? 0,
            items: sale.items.map((item) => ({
              productId: item.productId.toString(),
              batchAllocations: allocationsOf(item).map((a) => ({
                batchId: a.batchId,
                quantity: a.quantity,
              })),
            })),
            createdBy: userId,
            session,
          });
          processed += 1;
        }
      });
      return processed;
    } finally {
      await session.endSession();
    }
  }

  /**
   * Rejects the selected orders in one transaction: the stock goes back to the exact batches it was
   * taken from and the orders are deleted. A pending order has no invoice number, journal entry or
   * payment, so there is nothing else to undo.
   */
  async rejectOrders(
    tenantId: string,
    branchId: string | null,
    userId: string,
    saleIds: string[],
  ): Promise<number> {
    const session = await this.connection.startSession();
    try {
      let processed = 0;
      await session.withTransaction(async () => {
        const orders = await this.loadPendingOrders(tenantId, branchId, saleIds, session);
        processed = 0;
        for (const sale of orders) {
          // Lines from a delivery challan keep their stock out: the challan opens again for the customer.
          for (const item of sale.items.filter((i) => !i.fromChallan)) {
            for (const allocation of allocationsOf(item)) {
              await this.batchModel.updateOne(
                { _id: allocation.batchId },
                { $inc: { quantity: allocation.quantity } },
                { session },
              );
              await this.stockMovementModel.create(
                [
                  {
                    tenantId: sale.tenantId,
                    branchId: sale.branchId,
                    productId: item.productId,
                    batchId: allocation.batchId,
                    type: StockMovementType.ADJUSTMENT_ADD,
                    quantity: allocation.quantity,
                    reason: `Order ${sale.orderNumber} rejected`,
                    referenceType: 'SALE',
                    referenceId: sale._id,
                    performedBy: new Types.ObjectId(userId),
                  },
                ],
                { session },
              );
            }
          }
          await this.challanModel.updateMany(
            { saleId: sale._id, status: 'INVOICED' },
            { $set: { status: 'OPEN' }, $unset: { saleId: '' } },
            { session },
          );
          await this.saleModel.deleteOne({ _id: sale._id }, { session });
          processed += 1;
        }
      });
      return processed;
    } finally {
      await session.endSession();
    }
  }

  async cancelSale(tenantId: string, branchId: string | null, id: string, userId: string) {
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const filter = this.withTenantAndBranch(tenantId, branchId, { _id: id, deletedAt: null, ...NOT_PENDING });
        const sale = await this.saleModel.findOne(filter).session(session);
        if (!sale) {
          throw new NotFoundException('Sale not found');
        }

        if (sale.returnStatus === ReturnStatus.FULL) {
          throw new BadRequestException('Sale is already fully returned');
        }
        if ((sale.returnedTotal ?? 0) > 0) {
          // Earlier partial returns: reverse only what has not come back yet.
          await this.returnsService.reverseRemainingSale(
            session,
            tenantId,
            sale.branchId.toString(),
            userId,
            id,
          );
          sale.deletedAt = new Date();
          await sale.save({ session });
          return;
        }

        for (const item of sale.items) {
          for (const allocation of allocationsOf(item)) {
            await this.batchModel.updateOne(
              { _id: allocation.batchId },
              { $inc: { quantity: allocation.quantity } },
              { session },
            );

            await this.stockMovementModel.create(
              [
                {
                  tenantId: sale.tenantId,
                  branchId: sale.branchId,
                  productId: item.productId,
                  batchId: allocation.batchId,
                  type: StockMovementType.ADJUSTMENT_ADD,
                  quantity: allocation.quantity,
                  reason: `Sale ${sale.invoiceNumber} cancelled`,
                  referenceType: 'SALE',
                  referenceId: sale._id,
                  performedBy: new Types.ObjectId(userId),
                },
              ],
              { session },
            );
          }
        }

        await this.postingService.postSaleCancellationEntry(
          tenantId,
          sale.branchId.toString(),
          sale.id,
          userId,
          session,
        );

        sale.deletedAt = new Date();
        await sale.save({ session });
      });
    } finally {
      await session.endSession();
    }
  }

  /**
   * The legacy quick payment editor. Interprets `dto.amountPaid` as a new
   * target total and, for an increase, delegates to
   * PaymentsService.recordQuickPayment — the exact same posting path the
   * dedicated Accounting → Payments screen uses, so overpayment/advance
   * handling is identical regardless of entry point (never a second,
   * parallel accounting implementation). `dto.paymentStatus` is no longer
   * trusted as an independent write — status is always derived from
   * amountPaid vs grandTotal by the posting path itself. A decrease has no
   * single unambiguous prior payment to reverse from a bare new-total
   * number, so it's rejected in favor of voiding the specific payment.
   */
  async updatePayment(
    tenantId: string,
    branchId: string | null,
    userId: string,
    id: string,
    dto: UpdateSalePaymentDto,
  ) {
    const filter = this.withTenantAndBranch(tenantId, branchId, { _id: id, deletedAt: null, ...NOT_PENDING });
    const sale = await this.saleModel.findOne(filter);
    if (!sale) {
      throw new NotFoundException('Sale not found');
    }

    let delta = roundMoney(dto.amountPaid - sale.amountPaid);
    if (delta < -0.01) {
      throw new BadRequestException(
        "Reducing a recorded payment isn't supported here — void the specific payment from Accounting → Payments instead.",
      );
    }

    const outstanding = roundMoney(
      sale.grandTotal - (sale.returnedTotal ?? 0) - (sale.amountPaid - (sale.refundedTotal ?? 0)),
    );
    // Payments are whole numbers; one that is within half a rupee of an older invoice's decimal balance settles it.
    if (delta > 0.01 && Math.abs(delta - outstanding) < 0.5) delta = outstanding;
    if (delta > outstanding + 0.01) {
      throw new BadRequestException(
        `Payment of ${wholeAmount(delta)} exceeds the outstanding balance of ${wholeAmount(outstanding)}`,
      );
    }

    if (delta > 0.01) {
      if (sale.customerId) {
        await this.paymentsService.recordQuickPayment(
          tenantId,
          sale.branchId.toString(),
          userId,
          InvoiceType.SALE,
          sale.id,
          PartyType.CUSTOMER,
          sale.customerId,
          dto.method ?? sale.paymentMethod,
          delta,
          { paymentDate: dto.paymentDate, reference: dto.reference, notes: dto.notes },
        );
      } else {
        // Walk-in sale with no customer to attach a Payment/AR line to —
        // still keep the ledger correct via a direct, party-less entry.
        await this.postWalkInCashAdjustment(
          tenantId,
          sale.branchId.toString(),
          userId,
          sale,
          delta,
        );
      }
    }

    return this.findOne(tenantId, branchId, id);
  }

  private async postWalkInCashAdjustment(
    tenantId: string,
    branchId: string,
    userId: string,
    sale: SaleDocument,
    delta: number,
  ) {
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const accounts = await this.postingService.ensureDefaultAccounts(tenantId, session);
        await this.postingService.postJournalEntry({
          tenantId,
          branchId,
          entryDate: new Date(),
          sourceType: JournalEntrySourceType.PAYMENT_RECEIVED,
          sourceId: sale.id,
          description: `Payment received for sale ${sale.invoiceNumber} (walk-in)`,
          lines: [
            { accountId: accounts.get('CASH')!.id, debit: delta, credit: 0 },
            { accountId: accounts.get('ACCOUNTS_RECEIVABLE')!.id, debit: 0, credit: delta },
          ],
          createdBy: userId,
          session,
        });

        const fresh = await this.saleModel.findById(sale.id).session(session);
        if (!fresh) throw new NotFoundException('Sale not found');
        fresh.amountPaid = roundMoney(fresh.amountPaid + delta);
        fresh.editVersion = (fresh.editVersion ?? 0) + 1; // write-conflicts with a concurrent invoice edit
        const netTotal = fresh.grandTotal - (fresh.returnedTotal ?? 0);
        const netPaid = fresh.amountPaid - (fresh.refundedTotal ?? 0);
        fresh.paymentStatus =
          netPaid >= netTotal - 0.01
            ? PaymentStatus.PAID
            : netPaid > 0
              ? PaymentStatus.PARTIAL
              : PaymentStatus.UNPAID;
        await fresh.save({ session });
      });
    } finally {
      await session.endSession();
    }
  }

  /**
   * Payment history for a sale, oldest first (incl. any amount paid at creation).
   * Walk-in sales (no customer) post straight to the ledger without a Payment record,
   * so later walk-in payments are folded into the "Paid at sale" row.
   */
  async listPayments(
    tenantId: string,
    branchId: string | null,
    id: string,
  ): Promise<SalePaymentRow[]> {
    const sale = await this.findOne(tenantId, branchId, id);
    const payments = await this.paymentsService.listForInvoice(tenantId, sale.id);

    const expenseSeqById = await this.paymentsService.expenseNumbers(
      tenantId,
      payments.map((p) => (p.toObject() as any).differenceExpenseId).filter(Boolean),
    );
    const rows: SalePaymentRow[] = payments.flatMap((p) => {
      const obj = p.toObject() as any;
      const applied = (obj.allocations as Array<{ invoiceId: string; amount: number }>)
        .filter((a) => a.invoiceId === sale.id)
        .reduce((sum, a) => sum + a.amount, 0);
      const recordedBy = typeof obj.createdBy === 'object' ? obj.createdBy?.fullName : undefined;
      const row: SalePaymentRow = {
        id: obj._id.toString(),
        paymentNumber: obj.paymentSeq ? String(obj.paymentSeq) : undefined,
        paymentDate: new Date(obj.paymentDate).toISOString(),
        amount: roundMoney(applied),
        method: obj.method,
        reference: obj.reference,
        notes: obj.notes,
        recordedBy,
      };
      // A cash receipt's written-off difference also counted towards this invoice's paid total.
      return (obj.differenceAmount ?? 0) > 0
        ? [
            row,
            {
              id: `${row.id}-difference`,
              paymentDate: row.paymentDate,
              amount: roundMoney(obj.differenceAmount),
              isDifference: true,
              expenseId: obj.differenceExpenseId,
              expenseNumber: expenseSeqById.get(obj.differenceExpenseId),
              notes: 'Difference (Sales Difference)',
              recordedBy,
            },
          ]
        : [row];
    });

    // Refunds paid to the customer for returns sit on the return record, not as Payment documents.
    const returns = await this.returnsService.listSaleReturns(tenantId, sale.id);

    // Refund and at-sale rows have no Payment record, so name the user from the return / sale
    // that created them.
    const creatorIds = [(sale as any).createdBy, ...returns.map((r) => r.createdBy)].filter(Boolean);
    const users = await this.userModel
      .find({ _id: { $in: creatorIds }, tenantId: new Types.ObjectId(tenantId) })
      .select('fullName');
    const nameById = new Map(users.map((u) => [u.id as string, u.fullName]));
    const nameOf = (id?: Types.ObjectId) => (id ? nameById.get(id.toString()) : undefined);

    const refundRows: SalePaymentRow[] = returns
      .filter((r) => (r.settlement?.refundAmount ?? 0) > 0.01)
      .map((r) => ({
        id: `refund-${r.id}`,
        paymentDate: r.returnDate.toISOString(),
        amount: roundMoney(r.settlement!.refundAmount),
        method: r.settlement!.method,
        reference: r.returnNumber,
        isRefund: true,
        recordedBy: nameOf(r.createdBy),
      }));

    const initial = roundMoney(sale.amountPaid - rows.reduce((sum, r) => sum + r.amount, 0));
    if (initial > 0.01) {
      const fromAdvance = roundMoney(Math.min(sale.advanceApplied ?? 0, initial));
      const at = ((sale as any).createdAt as Date).toISOString();
      if (initial - fromAdvance > 0.01) {
        rows.unshift({
          id: 'initial',
          paymentDate: at,
          amount: roundMoney(initial - fromAdvance),
          method: sale.paymentMethod,
          isInitial: true,
          recordedBy: nameOf((sale as any).createdBy),
        });
      }
      if (fromAdvance > 0.01) {
        rows.unshift({
          id: 'initial-advance',
          paymentDate: at,
          amount: fromAdvance,
          isInitial: true,
          isAdvance: true,
          recordedBy: nameOf((sale as any).createdBy),
        });
      }
    }
    return [...rows, ...refundRows].sort((a, b) => a.paymentDate.localeCompare(b.paymentDate));
  }

  async listReturns(tenantId: string, branchId: string | null, id: string) {
    const sale = await this.findOne(tenantId, branchId, id);
    const returns = await this.returnsService.listSaleReturns(tenantId, sale.id);
    return returns.map((r) => this.returnsService.toSaleReturnResponse(r));
  }

  async createReturn(
    tenantId: string,
    branchId: string | null,
    userId: string,
    id: string,
    dto: CreateSaleReturnDto,
  ) {
    const sale = await this.findOne(tenantId, branchId, id);
    if (dto.branchId && dto.branchId !== sale.branchId.toString()) {
      throw new BadRequestException("branchId does not match the original document's branch");
    }
    const ret = await this.returnsService.createSaleReturn(
      tenantId,
      sale.branchId.toString(),
      userId,
      { ...dto, saleId: sale.id },
    );
    return this.returnsService.toSaleReturnResponse(ret);
  }

  /** Code, address and city for the PDF header; null for walk-in sales. */
  private customerForPdf(tenantId: string, customerId?: string) {
    return customerId
      ? this.customerModel.findOne({ _id: customerId, tenantId: new Types.ObjectId(tenantId) }).select('code customerSeq address city territory phone ntn licenseNumber licenseExpiry showOutstandingOnInvoice showRemarksOnInvoice')
      : null;
  }

  async buildReturnPdf(tenantId: string, branchId: string | null, id: string, returnId: string, preparedBy?: string) {
    const sale = await this.findOne(tenantId, branchId, id);
    const ret = await this.returnsService.getSaleReturn(tenantId, returnId);
    if (ret.saleId !== sale.id) throw new NotFoundException('Return not found');
    const response = this.returnsService.toSaleReturnResponse(ret);
    const saleResponse = this.toSaleResponse(sale);
    const [branch, tenant, customer] = await Promise.all([
      this.branchModel.findById(response.branchId),
      this.tenantsService.findById(tenantId),
      this.customerForPdf(tenantId, saleResponse.customerId),
    ]);

    return this.documentPdfService.build({
      preparedBy,
      documentTypeLabel: 'SALE RETURN',
      documentNumber: response.returnNumber ?? response.id,
      date: new Date(response.returnDate),
      companyName: tenant?.name ?? 'Medicore',
      logo: tenant?.logoImage,
      branchName: branch?.name ?? '',
      branchAddress: branch?.address,
      branchPhone: branch?.phone,
      branchEmail: branch?.email,
      branchLicense: branch?.licenseNumber,
      partyLabel: 'Customer',
      partyName: saleResponse.customerName ?? 'Walk-in customer',
      partyCode: customer?.code,
      partyNumber: customer?.customerSeq,
      partyPhone: customer?.phone,
      partyNtn: customer?.ntn,
      partyAddress: customer?.address,
      partyCity: customer?.city,
      partyTerritory: customer?.territory,
      items: response.items.map((i) => ({
        name: i.productName ?? '',
        batchNumber: i.batchAllocations.map((a) => a.batchNumber).join(', '),
        quantity: i.batchAllocations.reduce((sum, a) => sum + a.quantity, 0),
        bonus: (i.bonusAllocations ?? []).reduce((sum, a) => sum + a.quantity, 0) || undefined,
        unitPrice: i.unitPrice ?? 0,
        discountPercent: i.discountPercent,
        taxPercent: i.taxPercent,
        lineTotal: i.batchAllocations.reduce((sum, a) => sum + (a.total ?? 0), 0),
      })),
      subtotal: response.total ?? 0,
      discountTotal: 0,
      taxTotal: 0,
      grandTotal: response.total ?? 0,
      paymentStatus: response.settlement?.mode ?? '',
      amountPaid: response.settlement?.refundAmount ?? 0,
      footerNote: `Against ${saleResponse.invoiceNumber}${response.reason ? ` · ${response.reason}` : ''}`,
    });
  }

  /**
   * The customer's total outstanding balance for their invoice, or undefined unless that customer has "show outstanding
   * balance on invoice" on. Ledger-derived (never customer.totalDue) and never negative: an advance is not a debt.
   */
  private async invoiceOutstanding(
    tenantId: string,
    customerId: string | undefined,
    flagged: boolean | undefined,
    sale: { id: string; createdAt: unknown; grandTotal: number; previousBalance?: number },
  ) {
    if (!customerId || !flagged) return undefined;
    let previous = sale.previousBalance;
    if (previous === undefined || previous === null) {
      // An invoice saved before the balance was recorded on it: work out what the customer owed just before it from the ledger,
      // and keep that on the invoice from now on, so it is fixed like every other invoice's.
      previous = await this.partyBalance.getCustomerBalanceBefore(tenantId, customerId, new Date(String(sale.createdAt)), sale.id);
      await this.saleModel
        .updateOne({ _id: sale.id, tenantId: new Types.ObjectId(tenantId) }, { $set: { previousBalance: previous } })
        .catch(() => undefined);
    }
    // Both are fixed when the invoice is created: the customer's balance then, and that plus the invoice amount.
    // Later payments and returns do not move them.
    // Shown as whole amounts, like the invoice total.
    return { previous: roundWhole(previous), accumulative: roundWhole(previous) + sale.grandTotal };
  }

  /** What is left of the customer's advance, for an invoice that was paid from it; undefined for any other invoice. */
  private async invoiceAdvance(tenantId: string, customerId: string | undefined, advanceApplied: number | undefined) {
    if (!customerId || !((advanceApplied ?? 0) > 0)) return undefined;
    return Math.max(await this.partyBalance.getCustomerAdvanceBalance(tenantId, customerId), 0);
  }

  async buildInvoicePdf(tenantId: string, branchId: string | null, id: string, preparedBy?: string) {
    const sale = await this.findOne(tenantId, branchId, id);
    const response = this.toSaleResponse(sale);
    const [branch, tenant, payments, returns, customer] = await Promise.all([
      this.branchModel.findById(response.branchId).select('+stampImage'),
      this.tenantsService.findById(tenantId),
      this.listPayments(tenantId, branchId, id),
      this.returnsService.listSaleReturns(tenantId, sale.id),
      this.customerForPdf(tenantId, response.customerId),
    ]);
    const invoiceBalance = await this.invoiceOutstanding(tenantId, response.customerId, customer?.showOutstandingOnInvoice, response);
    const partyAdvanceBalance = await this.invoiceAdvance(tenantId, response.customerId, response.advanceApplied);
    const productInfo = await this.productInfo(tenantId, response.items);

    return this.documentPdfService.build({
      preparedBy,
      partyPreviousBalance: invoiceBalance?.previous,
      partyOutstanding: invoiceBalance?.accumulative,
      partyAdvanceBalance,
      detailedItems: true,
      totalsStrip: true,
      // Remarks, Notes and the pharmacist stamp: only when the branch and this customer both have "Show Remarks on Sales Invoice" on.
      invoiceRemarks:
        branch?.showInvoiceRemarks !== false && customer?.showRemarksOnInvoice !== false
          ? { remarks: [branch?.invoiceRemarks, response.notes].filter((r) => r?.trim()).join('\n'), notes: branch?.invoiceNotes, notes2: branch?.invoiceNotes2, stampTitle: branch?.stampTitle, stampName: branch?.stampName, stampImage: branch?.stampImage }
          : undefined,
      documentTypeLabel: 'SALE INVOICE',
      documentNumber: response.invoiceNumber,
      date: new Date(response.saleDate),
      companyName: tenant?.name ?? 'Medicore',
      logo: tenant?.logoImage,
      branchName: branch?.name ?? '',
      branchAddress: branch?.address,
      branchPhone: branch?.phone,
      branchEmail: branch?.email,
      branchLicense: branch?.licenseNumber,
      partyLabel: 'Bill to',
      partyName: response.customerName ?? 'Walk-in customer',
      partyCode: customer?.code,
      partyNumber: customer?.customerSeq,
      partyPhone: customer?.phone,
      partyNtn: customer?.ntn,
      partyLicense: customer?.licenseNumber || undefined,
      partyLicenseExpiry: customer?.licenseExpiry ? new Date(customer.licenseExpiry).toLocaleDateString('en-GB') : undefined,
      partyAddress: customer?.address,
      partyCity: customer?.city,
      partyTerritory: customer?.territory,
      orderBooker: response.orderBookerName || undefined,
      items: response.items.map((item) => ({
        name: item.productName,
        description: productInfo.get(item.productId)?.description,
        packing: productInfo.get(item.productId)?.packing,
        expiry: [...new Set(item.batchAllocations.map((a) => new Date(a.expiryDate).toLocaleDateString('en-GB')))].join(', '),
        grossTotal: item.quantity * item.unitPrice,
        priceFlagged: item.priceFlagged,
        batchNumber: item.batchAllocations.map((a) => a.batchNumber).join(', '),
        detail:
          item.batchAllocations.length > 1
            ? item.batchAllocations.map((a) => `${a.batchNumber} x${a.quantity}`).join(', ')
            : undefined,
        returnedQuantity: returns.reduce(
          (sum, r) =>
            sum +
            r.items
              .filter((i) => i.productId.toString() === item.productId)
              .reduce(
                (s, i) =>
                  s +
                  i.batchAllocations
                    .filter((a) => item.batchAllocations.some((b) => b.batchId === a.batchId))
                    .reduce((t, a) => t + a.quantity, 0),
                0,
              ),
          0,
        ),
        returnedAmount: returns.reduce(
          (sum, r) =>
            sum +
            r.items
              .filter((i) => i.productId.toString() === item.productId)
              .reduce(
                (s, i) =>
                  s +
                  i.batchAllocations
                    .filter((a) => item.batchAllocations.some((b) => b.batchId === a.batchId))
                    .reduce((t, a) => t + (a.total ?? 0), 0),
                0,
              ),
          0,
        ),
        quantity: item.quantity,
        bonus: item.bonusQuantity || undefined,
        unitPrice: item.unitPrice,
        discountPercent: item.discountPercent,
        taxPercent: item.taxPercent,
        lineTotal: item.lineTotal,
      })),
      subtotal: response.subtotal,
      discountTotal: response.discountTotal,
      taxTotal: response.taxTotal,
      grandTotal: response.grandTotal,
      paymentStatus: response.paymentStatus,
      amountPaid: response.amountPaid,
      advanceApplied: response.advanceApplied,
      payments: payments.map((p) => ({
        date: new Date(p.paymentDate),
        method: p.isRefund ? 'Refund' : p.isDifference ? 'Difference (Sales Difference)' : p.isAdvance ? 'Advance' : p.isInitial ? 'At sale' : (p.method ?? ''),
        reference: p.reference,
        amount: p.isRefund ? -p.amount : p.amount,
      })),
      returnedTotal: response.returnedTotal,
      refundedTotal: response.refundedTotal,
      returns: returns.map((r) => ({
        date: r.returnDate,
        label: r.returnNumber ?? 'Return',
        quantity: r.items.reduce(
          (sum, i) => sum + i.batchAllocations.reduce((s, a) => s + a.quantity, 0),
          0,
        ),
        amount: r.total ?? 0,
        lines: r.items.map((i) => ({
          name: i.productName ?? i.productId.toString(),
          detail: [
            i.batchAllocations.map((a) => `Batch ${a.batchNumber}`).join(', '),
            (i.bonusAllocations ?? []).length ? `+ ${(i.bonusAllocations ?? []).reduce((s, a) => s + a.quantity, 0)} bonus` : '',
          ]
            .filter(Boolean)
            .join(' · '),
          quantity: i.batchAllocations.reduce((s, a) => s + a.quantity, 0),
          amount: i.batchAllocations.reduce((s, a) => s + (a.total ?? 0), 0),
        })),
      })),
    });
  }

  /** The products' current description and packing, for the invoice (they are not copied onto the sale). */
  private async productInfo(tenantId: string, items: Array<{ productId: string }>) {
    const ids = [...new Set(items.map((i) => i.productId))];
    const products = ids.length
      ? await this.productModel.find({ _id: { $in: ids } }).select('description packing').lean()
      : [];
    return new Map(products.map((p) => [String(p._id), { description: p.description, packing: p.packing }]));
  }

  /** Adds `productDescription` / `packing` to each line that has them. */
  private async withProductInfo(response: SaleType): Promise<SaleType> {
    const info = await this.productInfo(response.tenantId, response.items);
    return {
      ...response,
      items: response.items.map((item) => {
        const p = info.get(item.productId);
        return {
          ...item,
          ...(p?.description ? { productDescription: p.description } : {}),
          ...(p?.packing ? { packing: p.packing } : {}),
        };
      }),
    };
  }

  /** Detail response: the list shape plus isEditable/lockReason (needs a Payment lookup). */
  async toSaleDetailResponse(sale: SaleDocument): Promise<SaleType> {
    if (sale.status === SaleStatus.PENDING) {
      const short = sale.items.filter((i) => i.outOfStock).map((i) => i.productId.toString());
      const left = short.length ? await this.availableStock(sale.tenantId.toString(), sale.branchId.toString(), short) : null;
      const base = await this.withLastPrices(await this.withProductInfo(this.toSaleResponse(sale)), sale);
      return {
        ...base,
        items: left ? base.items.map((i) => (i.outOfStock ? { ...i, availableQuantity: left.get(i.productId) ?? 0 } : i)) : base.items,
        isEditable: false,
        lockReason: 'Pending order',
      };
    }
    const state = await this.invoiceLock.editState(sale.tenantId.toString(), sale.id, {
      amountPaid: sale.amountPaid,
      returnedTotal: sale.returnedTotal,
      returnStatus: sale.returnStatus,
      cancelled: !!sale.deletedAt,
    });
    const response = await this.withProductInfo(this.toSaleResponse(sale));
    const customer = response.customerId
      ? await this.customerModel.findOne({ _id: response.customerId, tenantId: sale.tenantId }).select('showOutstandingOnInvoice')
      : null;
    const invoiceBalance = await this.invoiceOutstanding(
      sale.tenantId.toString(),
      response.customerId,
      customer?.showOutstandingOnInvoice,
      response,
    );
    const customerAdvanceBalance = await this.invoiceAdvance(sale.tenantId.toString(), response.customerId, response.advanceApplied);
    return {
      ...response,
      ...(invoiceBalance ? { customerPreviousBalance: invoiceBalance.previous, customerOutstandingBalance: invoiceBalance.accumulative } : {}),
      ...(customerAdvanceBalance !== undefined ? { customerAdvanceBalance } : {}),
      isEditable: state.isEditable,
      lockReason: state.lockReason,
    };
  }

  toSaleResponse(sale: SaleDocument): SaleType {
    const obj = sale.toObject() as any;

    let customerId: string | undefined;
    let customerName: string | undefined;
    let customerAddress: string | undefined;
    let customerCity: string | undefined;
    let customerTerritory: string | undefined;
    let customerPhone: string | undefined;
    let customerLicenseNumber: string | undefined;
    let customerLicenseExpiry: string | undefined;
    if (obj.customerId) {
      if (typeof obj.customerId === 'object') {
        customerId = obj.customerId._id.toString();
        customerName = obj.customerId.name;
        customerAddress = obj.customerId.address;
        customerCity = obj.customerId.city;
        customerTerritory = obj.customerId.territory;
        customerPhone = obj.customerId.phone || undefined;
        customerLicenseNumber = obj.customerId.licenseNumber || undefined;
        customerLicenseExpiry = obj.customerId.licenseExpiry ? new Date(obj.customerId.licenseExpiry).toISOString().slice(0, 10) : undefined;
      } else {
        customerId = obj.customerId.toString();
      }
    }

    return {
      id: obj._id.toString(),
      tenantId: obj.tenantId.toString(),
      branchId: obj.branchId.toString(),
      customerId,
      customerName,
      customerAddress,
      customerCity,
      customerTerritory,
      customerPhone,
      customerLicenseNumber,
      customerLicenseExpiry,
      invoiceNumber: obj.invoiceNumber ?? '',
      status: obj.status ?? SaleStatus.CONFIRMED,
      orderNumber: obj.orderNumber,
      items: obj.items.map((item: any) => ({
        productId: item.productId.toString(),
        productName: item.productName,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        priceFlagged: item.priceFlagged,
        ...(item.outOfStock ? { outOfStock: true } : {}),
        discountPercent: item.discountPercent,
        taxPercent: item.taxPercent,
        lineTotal: item.lineTotal,
        allocationMode: item.allocationMode,
        batchAllocations: item.batchAllocations.map((a: any) => ({
          batchId: a.batchId,
          batchNumber: a.batchNumber,
          expiryDate: a.expiryDate.toISOString(),
          quantity: a.quantity,
        })),
        bonusQuantity: item.bonusQuantity ?? 0,
        bonusAllocations: (item.bonusAllocations ?? []).map((a: any) => ({
          batchId: a.batchId,
          batchNumber: a.batchNumber,
          expiryDate: a.expiryDate.toISOString(),
          quantity: a.quantity,
        })),
        fromChallan: item.fromChallan || undefined,
      })),
      subtotal: obj.subtotal,
      discountTotal: obj.discountTotal,
      taxTotal: obj.taxTotal,
      grandTotal: obj.grandTotal,
      paymentMethod: obj.paymentMethod,
      paymentStatus: obj.paymentStatus,
      amountPaid: obj.amountPaid,
      advanceApplied: obj.advanceApplied ?? 0,
      previousBalance: obj.previousBalance === undefined || obj.previousBalance === null ? obj.previousBalance : roundWhole(obj.previousBalance),
      returnedTotal: obj.returnedTotal ?? 0,
      refundedTotal: obj.refundedTotal ?? 0,
      returnStatus: obj.returnStatus ?? ReturnStatus.NONE,
      netTotal: roundMoney(obj.grandTotal - (obj.returnedTotal ?? 0)),
      saleDate: obj.saleDate.toISOString(),
      notes: obj.notes,
      paymentTerms: obj.paymentTerms,
      createdBy: obj.createdBy.toString(),
      orderBookerId: obj.orderBookerId?.toString() ?? '',
      orderBookerName: obj.orderBookerName ?? '',
      deletedAt: obj.deletedAt ? obj.deletedAt.toISOString() : null,
      createdAt: obj.createdAt,
      updatedAt: obj.updatedAt,
    };
  }
}
