import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { dayEnd, dayStart, karachiDayOf } from '../../common/time/karachi-time';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { Purchase, PurchaseDocument } from './schemas/purchase.schema';
import { Batch, BatchDocument } from '../inventory/schemas/batch.schema';
import { StockMovement, StockMovementDocument } from '../inventory/schemas/stock-movement.schema';
import { Product, ProductDocument } from '../products/schemas/product.schema';
import {
  ProductPriceHistory,
  ProductPriceHistoryDocument,
} from '../products/schemas/product-price-history.schema';
import { Vendor, VendorDocument } from '../vendors/schemas/vendor.schema';
import { VendorProduct, VendorProductDocument } from '../vendors/schemas/vendor-product.schema';
import { Branch, BranchDocument } from '../branches/schemas/branch.schema';
import { User, UserDocument } from '../users/schemas/user.schema';
import { BranchScopedRepository } from '../../common/database/branch-scoped.repository';
import { SequenceService } from '../../common/sequence/sequence.service';
import { CreatePurchaseDto } from './dto/create-purchase.dto';
import { UpdatePurchaseDto } from './dto/update-purchase.dto';
import { InvoiceLockService } from '../../common/invoices/invoice-lock.service';
import { InvoiceAuditService } from '../../common/invoices/invoice-audit.service';
import { UpdatePurchasePaymentDto } from './dto/update-purchase-payment.dto';
import { ListPurchasesQueryDto } from './dto/list-purchases-query.dto';
import { DocumentPdfService } from '../../common/pdf/document-pdf.service';
import { TenantsService } from '../tenants/tenants.service';
import { resolvePayment } from '../../common/utils/resolve-payment';
import { AccountingPostingService } from '../accounting/accounting-posting.service';
import { PaymentsService } from '../accounting/payments.service';
import { PartyBalanceService } from '../accounting/party-balance.service';
import {
  InvoiceType,
  PartyType,
  PaymentMethod,
  PaymentStatus,
  PurchaseStatus,
  StockMovementType,
  ReturnStatus,
} from '@medicore/shared-types';
import type {
  Purchase as PurchaseType,
  PurchasePaymentRow,
  PurchasePriceChange,
  CreatePurchaseResponse,
} from '@medicore/shared-types';

interface LineComputation {
  productId: string;
  batchNumber: string;
  expiryDate: string;
  quantity: number;
  /** Free units from the vendor (0 when none): received into stock, never paid for. */
  bonusQuantity: number;
  /** Units that go into stock: paid quantity plus the vendor's bonus. */
  receivedQty: number;
  purchasePrice: number;
  sellingPrice: number;
  discountPercent?: number;
  taxPercent?: number;
  lineSubtotal: number;
  lineDiscount: number;
  lineTax: number;
  lineTotal: number;
  /** The product/batch cost price (CP) this line works out to, a whole number. */
  unitCost: number;
  /** What one received unit costs: the line's cost spread over paid and bonus units (equals unitCost without bonus). */
  batchCost: number;
}


/**
 * The unit cost (CP) of a purchase line whose rate is the TP, to at most 2 decimals (3.5 stays 3.5, 3 stays 3). A line with a Disc % takes
 * that off the rate (425 with 8% is 391); a line with none takes off `configuredPercent`, the branch's "Calculate CP / TP on %"
 * (0 when it is off; 425 at 15% is 361). It is what a batch is valued at, and the product's cost price.
 */
export const lineUnitCost = (line: { purchasePrice: number; discountPercent?: number }, configuredPercent = 0) =>
  roundPrice(line.purchasePrice * (1 - ((line.discountPercent ?? 0) > 0 ? (line.discountPercent ?? 0) : configuredPercent) / 100));

/** The TP that goes with a CP when the branch's "Calculate CP / TP on %" is p: TP = CP plus p% of CP (130 at 15% is 149.5), to at most 2 decimals. */
export const tpFromCp = (cp: number, percent: number) => (percent > 0 ? roundPrice(cp * (1 + percent / 100)) : cp);

/**
 * One line with its prices settled. When the rate is the TP (default), CP comes from the line's Disc % or the branch's
 * percentage; when the rate is the CP, the TP comes from the branch's percentage only (the Disc % only reduces the line total).
 */
function computeLine(
  item: CreatePurchaseDto['items'][number],
  rateBasis: 'TP' | 'CP',
  cpPercent: number,
): LineComputation {
  // A TP-rate line with no Disc % takes the branch's percentage off the total, the same percentage that makes its CP, so the
  // invoice, the payable and the stock value all agree. A CP-rate line only has the Disc % it was given.
  const discountPercent = rateBasis === 'TP' && !((item.discountPercent ?? 0) > 0) ? cpPercent : (item.discountPercent ?? 0);
  // Rounded to 2 decimals at every step, so the invoice total is exactly the sum of its printed lines.
  const lineSubtotal = roundMoney(item.quantity * item.purchasePrice);
  const lineDiscount = roundMoney(lineSubtotal * (discountPercent / 100));
  const taxable = lineSubtotal - lineDiscount;
  const lineTax = roundMoney(taxable * ((item.taxPercent ?? 0) / 100));
  const unitCost = rateBasis === 'CP' ? roundPrice(item.purchasePrice) : lineUnitCost(item, cpPercent);
  const bonusQuantity = item.bonusQuantity ?? 0;
  return {
    ...item,
    discountPercent: discountPercent > 0 ? discountPercent : item.discountPercent,
    bonusQuantity,
    receivedQty: item.quantity + bonusQuantity,
    batchCost: spreadUnitCost(unitCost, item.quantity, bonusQuantity),
    sellingPrice: rateBasis === 'CP' ? tpFromCp(unitCost, cpPercent) : roundPrice(item.sellingPrice),
    unitCost,
    lineSubtotal,
    lineDiscount,
    lineTax,
    lineTotal: taxable + lineTax,
  };
}

import { CreatePurchaseReturnDto } from '../accounting/dto/create-purchase-return.dto';
import { ReturnsService } from '../accounting/returns.service';
import { splitMovedLines } from './purchase-batch-move';
import { spreadUnitCost } from './purchase-bonus';
import { moneyAmount, roundMoney, roundPrice, roundWhole, wholeAmount } from '../../common/money/whole-amount';

@Injectable()
export class PurchasesService extends BranchScopedRepository<PurchaseDocument> {
  constructor(
    @InjectModel(Purchase.name) private readonly purchaseModel: Model<PurchaseDocument>,
    @InjectModel(Batch.name) private readonly batchModel: Model<BatchDocument>,
    @InjectModel(StockMovement.name)
    private readonly stockMovementModel: Model<StockMovementDocument>,
    @InjectModel(Product.name) private readonly productModel: Model<ProductDocument>,
    @InjectModel(ProductPriceHistory.name)
    private readonly priceHistoryModel: Model<ProductPriceHistoryDocument>,
    @InjectModel(Vendor.name) private readonly vendorModel: Model<VendorDocument>,
    @InjectModel(VendorProduct.name)
    private readonly vendorProductModel: Model<VendorProductDocument>,
    @InjectModel(Branch.name) private readonly branchModel: Model<BranchDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly sequenceService: SequenceService,
    private readonly documentPdfService: DocumentPdfService,
    private readonly tenantsService: TenantsService,
    private readonly postingService: AccountingPostingService,
    private readonly paymentsService: PaymentsService,
    private readonly partyBalanceService: PartyBalanceService,
    private readonly returnsService: ReturnsService,
    private readonly invoiceLock: InvoiceLockService,
    private readonly invoiceAudit: InvoiceAuditService,
  ) {
    super(purchaseModel);
  }

  private readonly productSearchCache = new Map<string, { ids: Types.ObjectId[]; expires: number }>();

  async listForTenant(tenantId: string, branchId: string | null, query: ListPurchasesQueryDto = {}) {
    const filter = await this.buildListFilter(tenantId, branchId, query);
    return this.purchaseModel
      .find(filter)
      .populate('vendorId', 'company')
      .sort({ createdAt: -1 });
  }

  async listPageForTenant(tenantId: string, branchId: string | null, query: ListPurchasesQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;
    const filter = await this.buildListFilter(tenantId, branchId, query);
    if (query.countOnly) {
      const total = await this.purchaseModel.countDocuments(filter);
      return { items: [], total, page, limit, summary: { billed: 0, paid: 0, outstanding: 0, returned: 0 } };
    }
    const [items, total, totals] = await Promise.all([
      this.purchaseModel
        .find(filter)
        .populate('vendorId', 'company')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      this.purchaseModel.countDocuments(filter),
      this.purchaseModel.aggregate<{ billed: number; paid: number; returned: number }>([
        { $match: filter },
        { $group: { _id: null, billed: { $sum: '$grandTotal' }, paid: { $sum: '$amountPaid' }, returned: { $sum: '$returnedTotal' } } },
      ]),
    ]);
    const billed = totals[0]?.billed ?? 0;
    const paid = totals[0]?.paid ?? 0;
    const returned = totals[0]?.returned ?? 0;
    const r2 = (n: number) => Math.round(n * 100) / 100;
    // Over every purchase matching the filters, not just this page.
    // Outstanding is what is still owed after returns: billed minus returned minus paid.
    return { items, total, page, limit, summary: { billed: r2(billed), paid: r2(paid), outstanding: r2(billed - returned - paid), returned: r2(returned) } };
  }

  private async buildListFilter(tenantId: string, branchId: string | null, query: ListPurchasesQueryDto) {
    const filter = this.withTenantAndBranch(tenantId, branchId, { deletedAt: null });
    const f = filter as Record<string, unknown>;
    if (query.vendorId) f.vendorId = new Types.ObjectId(query.vendorId);
    if (query.paymentStatus) {
      f.paymentStatus =
        query.paymentStatus === 'OUTSTANDING' ? { $in: [PaymentStatus.UNPAID, PaymentStatus.PARTIAL] } : query.paymentStatus;
    }
    if (query.returnStatus) {
      f.returnStatus =
        query.returnStatus === 'ANY' ? { $in: [ReturnStatus.PARTIAL, ReturnStatus.FULL] } : query.returnStatus;
    }
    if (query.status) f.status = query.status;
    if (query.dateFrom || query.dateTo) {
      const range: { $gte?: Date; $lte?: Date } = {};
      if (query.dateFrom) range.$gte = dayStart(query.dateFrom);
      if (query.dateTo) {
        const to = dayEnd(query.dateTo);
        range.$lte = to;
      }
      f.purchaseDate = range;
    }
    const search = query.search?.trim();
    if (search) f.purchaseNumber = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    const product = query.product?.trim();
    if (product) f['items.productId'] = { $in: await this.productIdsMatching(tenantId, product) };
    return filter;
  }

  /**
   * Ids of the products whose name contains `term` (the generic name is not searched: "ace" would match every Paracetamol product). One screen fires several list requests for the same
   * term (page, tab counts, prefetch), and the unanchored regex scans the tenant's products, so the answer is kept briefly.
   */
  private async productIdsMatching(tenantId: string, term: string): Promise<Types.ObjectId[]> {
    const key = `${tenantId}:${term.toLowerCase()}`;
    const hit = this.productSearchCache.get(key);
    if (hit && hit.expires > Date.now()) return hit.ids;
    const rx = { $regex: term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    const matches = await this.productModel
      .find({ tenantId: new Types.ObjectId(tenantId), name: rx })
      .select('_id')
      .lean();
    const ids = matches.map((p) => p._id as Types.ObjectId);
    if (this.productSearchCache.size > 200) this.productSearchCache.clear();
    this.productSearchCache.set(key, { ids, expires: Date.now() + 15_000 });
    return ids;
  }

  async getLastPrices(
    tenantId: string,
    branchId: string | null,
    vendorId: string,
    productIds: string[],
    session?: ClientSession,
  ) {
    const ids = productIds.map((p) => new Types.ObjectId(p));
    const match = this.withTenantAndBranch(tenantId, branchId, {
      deletedAt: null,
      status: PurchaseStatus.RECEIVED,
      vendorId: new Types.ObjectId(vendorId),
      'items.productId': { $in: ids },
    });
    const rows = await this.purchaseModel
      .aggregate<{ _id: Types.ObjectId; price: number; date: Date }>([
        { $match: match },
        { $unwind: '$items' },
        { $match: { 'items.productId': { $in: ids } } },
        { $sort: { purchaseDate: -1, createdAt: -1 } },
        {
          $group: {
            _id: '$items.productId',
            price: { $first: '$items.purchasePrice' },
            date: { $first: '$purchaseDate' },
          },
        },
      ])
      .session(session ?? null);
    const byId = new Map(rows.map((r) => [r._id.toString(), r]));
    return productIds.map((productId) => {
      const r = byId.get(productId);
      return { productId, price: r?.price ?? null, date: r?.date ?? null };
    });
  }

  async findOne(tenantId: string, branchId: string | null, id: string) {
    const filter = this.withTenantAndBranch(tenantId, branchId, { _id: id, deletedAt: null });
    const purchase = await this.purchaseModel
      .findOne(filter)
      .populate('vendorId', 'company')
      .populate('items.productId', 'name');
    if (!purchase) {
      throw new NotFoundException('Purchase not found');
    }
    return purchase;
  }

  /**
   * Which vendor links get a new price from this purchase: the line's CP, whether it is higher or lower than the link's
   * current price (a link with no price yet gets its first). Only this vendor's link is ever touched.
   */
  private resolvePriceChanges(
    lines: LineComputation[],
    links: VendorProductDocument[],
    productNames: Map<string, string>,
  ): PurchasePriceChange[] {
    // The vendor's price follows the CP of the latest purchase, up or down; the highest CP wins when a product is on several lines.
    const newPriceByProduct = new Map<string, number>();
    for (const l of lines) {
      newPriceByProduct.set(l.productId, Math.max(newPriceByProduct.get(l.productId) ?? 0, l.unitCost));
    }

    const changes: PurchasePriceChange[] = [];
    for (const link of links) {
      const productId = link.productId.toString();
      const newPrice = newPriceByProduct.get(productId);
      if (newPrice === undefined || newPrice === link.purchasePrice) continue;
      changes.push({
        productId,
        productName: productNames.get(productId) ?? productId,
        oldPurchasePrice: link.purchasePrice,
        newPurchasePrice: newPrice,
      });
    }
    return changes;
  }

  /** The branch's "Calculate CP / TP on %" setting as the percentage to take off a line with no discount (0 when it is off). */
  private async defaultCpPercent(tenantId: string, branchId: string, session: ClientSession): Promise<number> {
    const branch = await this.branchModel
      .findOne({ _id: new Types.ObjectId(branchId), tenantId: new Types.ObjectId(tenantId) })
      .select('cpPercentEnabled cpPercent')
      .session(session);
    return (branch?.cpPercentEnabled ?? true) ? (branch?.cpPercent ?? 15) : 0;
  }

  /** Sets the product's trade price (the line's rate) and cost price (the rate less the line's discount). */
  private async setProductPrices(product: ProductDocument, line: LineComputation, session: ClientSession) {
    await this.productModel.updateOne(
      { _id: product._id },
      { $set: { tp: line.sellingPrice, cp: line.unitCost } },
      { session },
    );
  }

  /** Upserts the line's batch (merging into an existing batch number) and writes its PURCHASE_IN movement. */
  private async receiveBatch(
    tenantId: string,
    branchId: string,
    userId: string,
    line: LineComputation,
    purchaseId: string | undefined,
    session: ClientSession,
    /** False when the user chose to keep the product's current TP and CP (the purchase form's price popup). */
    updateProductPrices = true,
  ): Promise<BatchDocument> {
    const product = await this.productModel
      .findOne({
        _id: new Types.ObjectId(line.productId),
        tenantId: new Types.ObjectId(tenantId),
        branchId: new Types.ObjectId(branchId),
      })
      .session(session);
    if (!product) {
      throw new NotFoundException(`Product ${line.productId} not found`);
    }

    const existing = await this.batchModel
      .findOne({
        tenantId: new Types.ObjectId(tenantId),
        branchId: new Types.ObjectId(branchId),
        productId: new Types.ObjectId(line.productId),
        batchNumber: line.batchNumber,
      })
      .session(session);

    if (
      existing &&
      existing.expiryDate.toISOString().slice(0, 10) !== line.expiryDate.slice(0, 10)
    ) {
      throw new BadRequestException(
        `Batch "${line.batchNumber}" for ${product.name} already exists with a different expiry date (${existing.expiryDate.toISOString().slice(0, 10)})`,
      );
    }

    let batch: BatchDocument;
    if (existing) {
      const updated = await this.batchModel.findOneAndUpdate(
        { _id: existing._id },
        {
          $inc: { quantity: line.receivedQty },
          $set: { purchasePrice: line.batchCost, sellingPrice: line.sellingPrice },
        },
        { new: true, session },
      );
      if (!updated) throw new NotFoundException('Batch not found');
      batch = updated;
    } else {
      const [created] = await this.batchModel.create(
        [
          {
            tenantId: new Types.ObjectId(tenantId),
            branchId: new Types.ObjectId(branchId),
            productId: new Types.ObjectId(line.productId),
            batchNumber: line.batchNumber,
            expiryDate: new Date(line.expiryDate),
            quantity: line.receivedQty,
            purchasePrice: line.batchCost,
            sellingPrice: line.sellingPrice,
            receivedAt: new Date(),
          },
        ],
        { session },
      );
      batch = created;
    }

    // The product follows what was just received: TP is the rate, CP is the rate less the discount.
    if (updateProductPrices) await this.setProductPrices(product, line, session);

    await this.stockMovementModel.create(
      [
        {
          tenantId: new Types.ObjectId(tenantId),
          branchId: new Types.ObjectId(branchId),
          productId: new Types.ObjectId(line.productId),
          batchId: batch._id,
          type: StockMovementType.PURCHASE_IN,
          quantity: line.receivedQty,
          referenceType: 'PURCHASE',
            ...(purchaseId ? { referenceId: purchaseId } : {}),
          performedBy: new Types.ObjectId(userId),
        },
      ],
      { session },
    );

    return batch;
  }

  /**
   * v1: create-as-received in one step. Inside a single Mongo transaction —
   * validate vendor/branch/products, upsert each line's Batch (guarding a
   * reused batch number against a mismatched expiry date, same rule as
   * manual adjustments), write one StockMovement(PURCHASE_IN) per line,
   * issue the purchase number, insert the Purchase document. All-or-nothing.
   */
  /**
   * Takes up to `due` out of the vendor's advance and returns how much (0 when there is none). The vendor row is
   * written first so two bills saved at the same moment write-conflict instead of spending one advance twice; the
   * balance is read inside the transaction.
   */
  private async spendVendorAdvance(
    tenantId: string,
    vendorId: string,
    due: number,
    session: ClientSession,
  ): Promise<number> {
    if (!(due > 0.005)) return 0;
    await this.vendorModel.updateOne({ _id: new Types.ObjectId(vendorId) }, { $inc: { advanceSeq: 1 } }, { session });
    const available = await this.partyBalanceService.getVendorAdvanceBalance(tenantId, vendorId, session);
    return roundMoney(Math.min(Math.max(available, 0), due));
  }

  /** The vendor's unspent advance, for the "apply it to this purchase?" prompt on a new purchase. */
  async getVendorAdvance(tenantId: string, branchId: string | null, vendorId: string): Promise<number> {
    const vendor = await this.vendorModel.findOne({
      _id: new Types.ObjectId(vendorId),
      tenantId: new Types.ObjectId(tenantId),
      ...(branchId ? { branchId: new Types.ObjectId(branchId) } : {}),
    });
    if (!vendor) throw new NotFoundException('Vendor not found');
    return Math.max(await this.partyBalanceService.getVendorAdvanceBalance(tenantId, vendorId), 0);
  }

  async createPurchase(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: CreatePurchaseDto,
  ): Promise<CreatePurchaseResponse> {
    // A replay of an already-applied request (offline PWA) returns the purchase that request created.
    const replay = await this.findReplay(tenantId, dto.clientOpId);
    if (replay) return replay;
    const session = await this.connection.startSession();
    try {
      let result: PurchaseDocument | null = null;
      let priceChanges: PurchasePriceChange[] = [];

      await session.withTransaction(async () => {
        const [branch, vendor] = await Promise.all([
          this.branchModel
            .findOne({ _id: new Types.ObjectId(branchId), tenantId: new Types.ObjectId(tenantId) })
            .session(session),
          this.vendorModel
            .findOne({
              _id: new Types.ObjectId(dto.vendorId),
              tenantId: new Types.ObjectId(tenantId),
              branchId: new Types.ObjectId(branchId), // vendors are branch-owned
            })
            .session(session),
        ]);
        if (!branch) throw new NotFoundException('Branch not found');
        if (!vendor) throw new NotFoundException('Vendor not found');

        // Every line's product must be sold by the selected vendor (active vendor-product link).
        const productIds = [...new Set(dto.items.map((item) => item.productId))];
        const links = await this.vendorProductModel
          .find({
            tenantId: new Types.ObjectId(tenantId),
            vendorId: vendor._id,
            productId: { $in: productIds.map((id) => new Types.ObjectId(id)) },
            isActive: true,
          })
          .session(session);
        const linkedIds = new Set(links.map((l) => l.productId.toString()));
        const unlinkedIds = productIds.filter((id) => !linkedIds.has(id));
        if (unlinkedIds.length > 0) {
          const unlinked = await this.productModel
            .find({
              _id: { $in: unlinkedIds.map((id) => new Types.ObjectId(id)) },
              tenantId: new Types.ObjectId(tenantId),
            })
            .session(session);
          const names = unlinked.map((p) => p.name).join(', ') || unlinkedIds.join(', ');
          throw new BadRequestException(`Products not sold by ${vendor.company}: ${names}`);
        }

        // Compare calendar days as yyyy-mm-dd strings so "today" is still accepted.
        const now = new Date();
        const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        for (const item of dto.items) {
          if (item.expiryDate.slice(0, 10) < today) {
            throw new BadRequestException(
              `Batch "${item.batchNumber}" has an expiry date in the past (${item.expiryDate.slice(0, 10)})`,
            );
          }
        }

        const rateBasis = dto.rateBasis ?? 'TP';
        const cpPercent = await this.defaultCpPercent(tenantId, branchId, session);
        const lines = dto.items.map((item) => computeLine(item, rateBasis, cpPercent));

        const subtotal = lines.reduce((sum, l) => sum + l.lineSubtotal, 0);
        const discountTotal = lines.reduce((sum, l) => sum + l.lineDiscount, 0);
        const taxTotal = lines.reduce((sum, l) => sum + l.lineTax, 0);
        // The bill total is a whole amount; the lines keep their decimals.
        const grandTotal = roundWhole(lines.reduce((sum, l) => sum + l.lineTotal, 0));

        const items: Array<Record<string, unknown>> = [];

        // Judged against earlier purchases only, so it runs before this one is created.
        const productDocs = await this.productModel
          .find({ _id: { $in: productIds.map((id) => new Types.ObjectId(id)) }, tenantId: new Types.ObjectId(tenantId) })
          .select('name')
          .session(session);
        priceChanges = this.resolvePriceChanges(
          lines,
          links,
          new Map(productDocs.map((p) => [p.id, p.name])),
        );

        for (const line of lines) {
          // `updatePrices: false` for a product (the price popup's "keep current prices") leaves its TP and CP as they are.
          const keepPrices = (dto.priceUpdates ?? []).some((u) => u.productId === line.productId && !u.updatePrices);
          const batch = await this.receiveBatch(tenantId, branchId, userId, line, undefined, session, !keepPrices);

          // Remember what this vendor was actually paid; the link's own price only moves
          // through resolvePriceChanges (applied after the loop).
          await this.vendorProductModel.updateOne(
            {
              tenantId: new Types.ObjectId(tenantId),
              vendorId: new Types.ObjectId(dto.vendorId),
              productId: new Types.ObjectId(line.productId),
            },
            { $set: { lastPurchasePrice: line.purchasePrice, lastPurchasedAt: new Date() } },
            { session },
          );
          items.push({
            productId: new Types.ObjectId(line.productId),
            batchNumber: line.batchNumber,
            expiryDate: new Date(line.expiryDate),
            quantity: line.quantity,
            bonusQuantity: line.bonusQuantity,
            purchasePrice: line.purchasePrice,
            sellingPrice: line.sellingPrice,
            discountPercent: line.discountPercent,
            taxPercent: line.taxPercent,
            lineTotal: line.lineTotal,
            batchId: batch._id,
          });
        }

        const seq = await this.sequenceService.next(tenantId, branchId, 'purchase', session);
        // Per (tenant, branch) counter, so every branch and tenant starts again at 0001.
        const purchaseNumber = String(seq).padStart(4, '0');

        // dto.paymentStatus only fills in a missing amountPaid; the stored status is
        // always derived from the amount so the two can never disagree.
        let { amountPaid, paymentStatus } = resolvePayment(
          grandTotal,
          dto.paymentStatus,
          dto.amountPaid,
          0,
        );

        // Paying from the vendor's advance: no cash moves, the advance is spent first and whatever is left follows
        // the normal payment fields.
        let advanceApplied = 0;
        if (dto.applyAdvance) {
          advanceApplied = await this.spendVendorAdvance(tenantId, dto.vendorId, grandTotal, session);
          if (!(advanceApplied > 0)) throw new BadRequestException('This vendor has no advance to apply');
          const cashPaid = roundMoney(Math.min(dto.amountPaid ?? 0, grandTotal - advanceApplied));
          ({ amountPaid, paymentStatus } = resolvePayment(
            grandTotal,
            undefined,
            advanceApplied + cashPaid,
            0,
          ));
        }

        const [created] = await this.purchaseModel.create(
          [
            {
              tenantId: new Types.ObjectId(tenantId),
              branchId: new Types.ObjectId(branchId),
              vendorId: new Types.ObjectId(dto.vendorId),
              purchaseNumber,
              vendorInvoiceNumber: dto.vendorInvoiceNumber,
              status: PurchaseStatus.RECEIVED,
              items,
              subtotal,
              discountTotal,
              taxTotal,
              grandTotal,
              paymentStatus,
              amountPaid,
              advanceApplied,
              purchaseDate: dto.purchaseDate ? new Date(dto.purchaseDate) : new Date(),
              rateBasis,
              cpTpEntry: dto.cpTpEntry ?? false,
              notes: dto.notes,
              paymentTerms: dto.paymentTerms,
              createdBy: new Types.ObjectId(userId),
              clientOpId: dto.clientOpId,
            },
          ],
          { session },
        );

        if (priceChanges.length > 0) {
          const tenantObjectId = new Types.ObjectId(tenantId);
          for (const c of priceChanges) {
            await this.vendorProductModel.updateOne(
              {
                tenantId: tenantObjectId,
                vendorId: new Types.ObjectId(dto.vendorId),
                productId: new Types.ObjectId(c.productId),
              },
              { $set: { purchasePrice: c.newPurchasePrice } },
              { session },
            );
          }
          await this.priceHistoryModel.create(
            priceChanges.map((c) => ({
              tenantId: tenantObjectId,
              branchId: new Types.ObjectId(branchId),
              productId: new Types.ObjectId(c.productId),
              vendorId: new Types.ObjectId(dto.vendorId),
              oldPurchasePrice: c.oldPurchasePrice,
              newPurchasePrice: c.newPurchasePrice,
              purchaseId: created.id,
              changedBy: new Types.ObjectId(userId),
            })),
            { session, ordered: true },
          );
        }

        await this.postingService.postPurchaseEntry({
          tenantId,
          branchId,
          purchaseId: created.id,
          purchaseDate: created.purchaseDate,
          vendorId: dto.vendorId,
          grandTotal,
          amountPaid: created.amountPaid,
          advanceApplied,
          createdBy: userId,
          session,
        });

        result = created;
      });

      const populated = await this.purchaseModel
        .findById(result!._id)
        .populate('vendorId', 'company')
        .populate('items.productId', 'name');

      return { ...this.toPurchaseResponse(populated!), priceChanges };
    } catch (err) {
      // Two concurrent copies of the same request: the one that lost the unique index returns the winner's purchase.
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

  /** The purchase an earlier copy of this request created, if any (its price changes were reported the first time). */
  private async findReplay(tenantId: string, clientOpId?: string): Promise<CreatePurchaseResponse | null> {
    if (!clientOpId) return null;
    const existing = await this.purchaseModel
      .findOne({ tenantId: new Types.ObjectId(tenantId), clientOpId })
      .populate('vendorId', 'company')
      .populate('items.productId', 'name');
    return existing ? { ...this.toPurchaseResponse(existing), priceChanges: [] } : null;
  }

  /**
   * Edits an unpaid purchase in one transaction (see SalesService.updateSale for the locking scheme).
   * Stock is adjusted per batch rather than reversed and re-received, so what has already been sold can
   * be respected: lines are matched by (product, batch number); a matched batch gets the net quantity
   * delta (a decrease is a guarded decrement and fails with 409 naming the batch), an old line that
   * disappears is fully reversed (409 if any of it was sold), and a new line is received like on create.
   * Expiry/vendor changes are refused on a partly sold batch. "Sold" is oldQty - batch.quantity, the same
   * approximation cancelPurchase relies on, since a batch number may be shared by several purchases.
   *
   * With the branch's "Make paid PO editable" on, an admin can also edit a purchase that has money recorded against
   * it, in place: payments are left alone, the status follows the new total (the total cannot drop below what is
   * already paid), and the vendor cannot change. Returns and cancellation still lock the purchase.
   */
  async updatePurchase(
    tenantId: string,
    branchId: string | null,
    userId: string,
    id: string,
    dto: UpdatePurchaseDto,
    isAdmin = false,
  ): Promise<PurchaseType> {
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const filter = this.withTenantAndBranch(tenantId, branchId, { _id: id });
        const purchase = await this.purchaseModel.findOne(filter).session(session);
        if (!purchase) throw new NotFoundException('Purchase not found');
        const purchaseBranchId = purchase.branchId.toString();

        const branch = await this.branchModel
          .findOne({ _id: purchase.branchId, tenantId: new Types.ObjectId(tenantId) })
          .session(session);
        if (!branch) throw new NotFoundException('Branch not found');
        if (branch.isActive === false) {
          throw new ForbiddenException('Branch is inactive; invoices in it can no longer be edited');
        }

        // Take the invoice's write lock before checking, so a concurrent payment cannot slip through.
        await this.purchaseModel.updateOne({ _id: purchase._id }, { $inc: { editVersion: 1 } }, { session });
        const lockState = await this.invoiceLock.editState(
          tenantId,
          purchase.id,
          {
            amountPaid: purchase.amountPaid,
            returnedTotal: purchase.returnedTotal,
            returnStatus: purchase.returnStatus,
            cancelled: purchase.status === PurchaseStatus.CANCELLED || !!purchase.deletedAt,
          },
          session,
        );
        const paidEdit = !lockState.isEditable && lockState.lockReason === 'Payment recorded' && isAdmin && branch.allowPaidPurchaseEdit === true;
        if (!lockState.isEditable && !paidEdit) {
          throw new ConflictException(`Invoice is locked: ${lockState.lockReason}. Only returns and further payments are allowed.`);
        }

        const before = this.auditSnapshot(purchase);
        const vendorId = dto.vendorId ?? purchase.vendorId.toString();
        const vendorChanged = vendorId !== purchase.vendorId.toString();
        if (paidEdit && vendorChanged) {
          throw new BadRequestException('The vendor of a purchase that has payments recorded cannot be changed');
        }

        const vendor = await this.vendorModel
          .findOne({
            _id: new Types.ObjectId(vendorId),
            tenantId: new Types.ObjectId(tenantId),
            branchId: purchase.branchId,
          })
          .session(session);
        if (!vendor) throw new NotFoundException('Vendor not found');

        const productIds = [...new Set(dto.items.map((item) => item.productId))];
        const links = await this.vendorProductModel
          .find({
            tenantId: new Types.ObjectId(tenantId),
            vendorId: vendor._id,
            productId: { $in: productIds.map((p) => new Types.ObjectId(p)) },
            isActive: true,
          })
          .session(session);
        const linkedIds = new Set(links.map((l) => l.productId.toString()));
        const unlinkedIds = productIds.filter((p) => !linkedIds.has(p));
        if (unlinkedIds.length > 0) {
          const unlinked = await this.productModel
            .find({ _id: { $in: unlinkedIds.map((p) => new Types.ObjectId(p)) }, tenantId: new Types.ObjectId(tenantId) })
            .session(session);
          throw new BadRequestException(
            `Products not sold by ${vendor.company}: ${unlinked.map((p) => p.name).join(', ') || unlinkedIds.join(', ')}`,
          );
        }

        // Old receipts by batch: how much this purchase put in, and how much of the batch is gone.
        const oldByBatch = new Map<string, { productId: string; batchNumber: string; expiry: string; qty: number }>();
        for (const item of purchase.items) {
          const key = String(item.batchId);
          const row = oldByBatch.get(key);
          if (row) row.qty += item.quantity + (item.bonusQuantity ?? 0);
          else
            oldByBatch.set(key, {
              productId: item.productId.toString(),
              batchNumber: item.batchNumber,
              expiry: item.expiryDate.toISOString().slice(0, 10),
              qty: item.quantity + (item.bonusQuantity ?? 0),
            });
        }
        const batchDocs = await this.batchModel
          .find({ _id: { $in: [...oldByBatch.keys()] } })
          .session(session);
        const batchById = new Map(batchDocs.map((b) => [String(b._id), b]));
        const soldOf = (batchId: string) => {
          const old = oldByBatch.get(batchId)!;
          return Math.max(0, old.qty - (batchById.get(batchId)?.quantity ?? 0));
        };

        // A changed batch number on a partly sold batch moves only the units still in stock (two rows result).
        // "Calculate CP / TP on %" of this purchase's branch, and what the lines' rate is (the purchase keeps its basis unless changed).
        const editCpPercent = (branch.cpPercentEnabled ?? true) ? (branch.cpPercent ?? 15) : 0;
        const editRateBasis = dto.rateBasis ?? purchase.rateBasis ?? 'TP';
        const lines = splitMovedLines(
          dto.items,
          new Map([...oldByBatch].map(([batchId, old]) => [batchId, { ...old, sold: soldOf(batchId) }])),
        ).map((item) => computeLine(item, editRateBasis, editCpPercent));

        if (vendorChanged) {
          for (const [batchId, old] of oldByBatch) {
            if (soldOf(batchId) > 0) {
              throw new ConflictException(
                `Cannot change the vendor: ${soldOf(batchId)} of batch "${old.batchNumber}" has already been sold`,
              );
            }
          }
        }

        // New lines grouped by (product, batch number).
        const keyOf = (productId: string, batchNumber: string) => `${productId}::${batchNumber}`;
        const newByKey = new Map<string, { qty: number; expiry: string }>();
        for (const l of lines) {
          const k = keyOf(l.productId, l.batchNumber);
          const row = newByKey.get(k);
          if (row) {
            if (row.expiry !== l.expiryDate.slice(0, 10)) {
              throw new BadRequestException(`Batch "${l.batchNumber}" appears with two different expiry dates`);
            }
            row.qty += l.receivedQty;
          } else newByKey.set(k, { qty: l.receivedQty, expiry: l.expiryDate.slice(0, 10) });
        }
        const oldKeyToBatchId = new Map<string, string>();
        for (const [batchId, old] of oldByBatch) oldKeyToBatchId.set(keyOf(old.productId, old.batchNumber), batchId);

        const move = (productId: string, batchId: unknown, type: StockMovementType, quantity: number, reason: string) =>
          this.stockMovementModel.create(
            [
              {
                tenantId: purchase.tenantId,
                branchId: purchase.branchId,
                productId: new Types.ObjectId(productId),
                batchId,
                type,
                quantity,
                reason,
                referenceType: 'PURCHASE',
                referenceId: purchase._id,
                performedBy: new Types.ObjectId(userId),
              },
            ],
            { session },
          );
        const reason = `Purchase ${purchase.purchaseNumber} edited`;

        // 1. Old batches that no longer appear: reverse in full, only if none of it was sold.
        for (const [batchId, old] of oldByBatch) {
          if (newByKey.has(keyOf(old.productId, old.batchNumber))) continue;
          const reversed = await this.batchModel.updateOne(
            { _id: batchId, quantity: { $gte: old.qty } },
            { $inc: { quantity: -old.qty } },
            { session },
          );
          if (reversed.matchedCount !== 1) {
            throw new ConflictException(
              `Cannot remove batch "${old.batchNumber}": ${soldOf(batchId)} of ${old.qty} has already been sold`,
            );
          }
          await move(old.productId, batchId, StockMovementType.ADJUSTMENT_SUBTRACT, old.qty, reason);
        }

        // 2. Batches kept: apply the net delta.
        const batchIdByKey = new Map<string, unknown>();
        for (const [k, next] of newByKey) {
          const batchId = oldKeyToBatchId.get(k);
          if (!batchId) continue;
          const old = oldByBatch.get(batchId)!;
          const sold = soldOf(batchId);
          if (next.expiry !== old.expiry) {
            if (sold > 0) {
              throw new ConflictException(
                `Cannot change the expiry of batch "${old.batchNumber}": ${sold} of it has already been sold`,
              );
            }
            if ((batchById.get(batchId)?.quantity ?? 0) !== old.qty) {
              throw new ConflictException(
                `Cannot change the expiry of batch "${old.batchNumber}": it also holds stock from other purchases`,
              );
            }
          }
          const delta = next.qty - old.qty;
          if (delta < 0) {
            const reduced = await this.batchModel.updateOne(
              { _id: batchId, quantity: { $gte: -delta } },
              { $inc: { quantity: delta } },
              { session },
            );
            if (reduced.matchedCount !== 1) {
              throw new ConflictException(
                `Cannot reduce batch "${old.batchNumber}" to ${next.qty}: ${sold} of ${old.qty} has already been sold`,
              );
            }
            await move(old.productId, batchId, StockMovementType.ADJUSTMENT_SUBTRACT, -delta, reason);
          } else if (delta > 0) {
            await this.batchModel.updateOne({ _id: batchId }, { $inc: { quantity: delta } }, { session });
            await move(old.productId, batchId, StockMovementType.ADJUSTMENT_ADD, delta, reason);
          }
          const line = lines.find((l) => keyOf(l.productId, l.batchNumber) === k)!;
          await this.batchModel.updateOne(
            { _id: batchId },
            {
              $set: {
                expiryDate: new Date(line.expiryDate),
                purchasePrice: line.batchCost,
                sellingPrice: line.sellingPrice,
              },
            },
            { session },
          );
          await this.productModel.updateOne(
            { _id: new Types.ObjectId(line.productId), tenantId: new Types.ObjectId(tenantId) },
            { $set: { tp: line.sellingPrice, cp: line.unitCost } },
            { session },
          );
          batchIdByKey.set(k, batchId);
        }

        // 3. New batches (or a number that already exists from another purchase): received like on create.
        const today = karachiDayOf(new Date());
        const itemsOut: Array<Record<string, unknown>> = [];
        for (const line of lines) {
          const k = keyOf(line.productId, line.batchNumber);
          let batchId = batchIdByKey.get(k);
          if (!batchId) {
            if (line.expiryDate.slice(0, 10) < today) {
              throw new BadRequestException(
                `Batch "${line.batchNumber}" has an expiry date in the past (${line.expiryDate.slice(0, 10)})`,
              );
            }
            const batch = await this.receiveBatch(tenantId, purchaseBranchId, userId, line, purchase.id, session);
            batchId = batch._id;
            batchIdByKey.set(k, batchId);
          }
          await this.vendorProductModel.updateOne(
            { tenantId: new Types.ObjectId(tenantId), vendorId: vendor._id, productId: new Types.ObjectId(line.productId) },
            { $set: { lastPurchasePrice: line.purchasePrice, lastPurchasedAt: new Date() } },
            { session },
          );
          itemsOut.push({
            productId: new Types.ObjectId(line.productId),
            batchNumber: line.batchNumber,
            expiryDate: new Date(line.expiryDate),
            quantity: line.quantity,
            bonusQuantity: line.bonusQuantity,
            purchasePrice: line.purchasePrice,
            sellingPrice: line.sellingPrice,
            discountPercent: line.discountPercent,
            taxPercent: line.taxPercent,
            lineTotal: line.lineTotal,
            batchId,
          });
        }

        const subtotal = lines.reduce((sum, l) => sum + l.lineSubtotal, 0);
        const discountTotal = lines.reduce((sum, l) => sum + l.lineDiscount, 0);
        const taxTotal = lines.reduce((sum, l) => sum + l.lineTax, 0);
        // The bill total is a whole amount; the lines keep their decimals.
        const grandTotal = roundWhole(lines.reduce((sum, l) => sum + l.lineTotal, 0));

        purchase.items = itemsOut as unknown as typeof purchase.items;
        purchase.vendorId = vendor._id as typeof purchase.vendorId;
        purchase.subtotal = subtotal;
        purchase.discountTotal = discountTotal;
        purchase.taxTotal = taxTotal;
        purchase.grandTotal = grandTotal;
        if (paidEdit) {
          // Payments stay as recorded; the status follows the new total.
          if (grandTotal + 0.005 < purchase.amountPaid) {
            throw new ConflictException(
              `The new total (${grandTotal}) is below the ${purchase.amountPaid} already paid; void the extra payment first`,
            );
          }
          purchase.paymentStatus = purchase.amountPaid >= grandTotal - 0.005 ? PaymentStatus.PAID : PaymentStatus.PARTIAL;
        } else {
          // Only unpaid purchases are editable here, so nothing has been paid against the new total either.
          purchase.amountPaid = 0;
          purchase.paymentStatus = PaymentStatus.UNPAID;
        }
        if (dto.vendorInvoiceNumber !== undefined) purchase.vendorInvoiceNumber = dto.vendorInvoiceNumber;
        if (dto.purchaseDate) purchase.purchaseDate = new Date(dto.purchaseDate);
        purchase.rateBasis = editRateBasis;
        if (dto.cpTpEntry !== undefined) purchase.cpTpEntry = dto.cpTpEntry;
        if (dto.notes !== undefined) purchase.notes = dto.notes;
        if (dto.paymentTerms !== undefined) purchase.paymentTerms = dto.paymentTerms;
        await purchase.save({ session });

        // The purchase's own ledger entry is rewritten in place (same JE, new lines/totals); no reversal row.
        const entryParams = {
          tenantId,
          branchId: purchaseBranchId,
          purchaseId: purchase.id,
          purchaseDate: purchase.purchaseDate,
          vendorId,
          grandTotal,
          amountPaid: 0,
          createdBy: userId,
          session,
        };
        if (paidEdit) await this.postingService.editPaidPurchaseEntryInPlace(entryParams);
        else await this.postingService.editPurchaseEntryInPlace(entryParams);

        await this.invoiceAudit.log(
          {
            tenantId,
            branchId: purchaseBranchId,
            invoiceType: 'PURCHASE',
            invoiceId: purchase.id,
            invoiceNumber: purchase.purchaseNumber,
            actorId: userId,
            before,
            after: this.auditSnapshot(purchase),
          },
          session,
        );
      });

      const populated = await this.purchaseModel
        .findById(id)
        .populate('vendorId', 'company')
        .populate('items.productId', 'name');
      return this.toPurchaseResponse(populated!);
    } finally {
      await session.endSession();
    }
  }

  private auditSnapshot(purchase: PurchaseDocument): Record<string, unknown> {
    return JSON.parse(
      JSON.stringify({
        vendorId: purchase.vendorId,
        vendorInvoiceNumber: purchase.vendorInvoiceNumber,
        purchaseDate: purchase.purchaseDate,
        notes: purchase.notes,
        paymentTerms: purchase.paymentTerms,
        items: purchase.items,
        subtotal: purchase.subtotal,
        discountTotal: purchase.discountTotal,
        taxTotal: purchase.taxTotal,
        grandTotal: purchase.grandTotal,
        amountPaid: purchase.amountPaid,
        paymentStatus: purchase.paymentStatus,
      }),
    );
  }

  /** The products' current description and packing, for the invoice (they are not copied onto the purchase). */
  private async productInfo(items: Array<{ productId: string }>) {
    const ids = [...new Set(items.map((i) => i.productId))];
    const products = ids.length ? await this.productModel.find({ _id: { $in: ids } }).select('description packing').lean() : [];
    return new Map(products.map((p) => [String(p._id), { description: p.description, packing: p.packing }]));
  }

  /** Detail response: the list shape plus isEditable/lockReason (needs a Payment lookup). */
  async toPurchaseDetailResponse(purchase: PurchaseDocument, isAdmin = false): Promise<PurchaseType> {
    const lockState = await this.invoiceLock.editState(purchase.tenantId.toString(), purchase.id, {
      amountPaid: purchase.amountPaid,
      returnedTotal: purchase.returnedTotal,
      returnStatus: purchase.returnStatus,
      cancelled: purchase.status === PurchaseStatus.CANCELLED || !!purchase.deletedAt,
    });
    // "Make paid PO editable": an admin may edit past a recorded payment (never past returns or a cancellation).
    let state: { isEditable: boolean; lockReason?: string } = lockState;
    if (!lockState.isEditable && lockState.lockReason === 'Payment recorded' && isAdmin) {
      const branch = await this.branchModel.findById(purchase.branchId).select('allowPaidPurchaseEdit').lean();
      if (branch?.allowPaidPurchaseEdit) state = { isEditable: true };
    }
    const response = this.toPurchaseResponse(purchase);
    // How much of each line's batch is already gone, so the edit screen can warn before a batch change.
    const batchIds = [...new Set(purchase.items.map((i) => String(i.batchId)).filter((id) => id !== 'undefined'))];
    const batches = await this.batchModel.find({ _id: { $in: batchIds } }).select('quantity').lean();
    const stockOf = new Map(batches.map((b) => [String(b._id), b.quantity]));
    const receivedOf = new Map<string, number>();
    for (const i of purchase.items) receivedOf.set(String(i.batchId), (receivedOf.get(String(i.batchId)) ?? 0) + i.quantity + (i.bonusQuantity ?? 0));
    const info = await this.productInfo(response.items);
    return {
      ...response,
      items: response.items.map((item) => ({
        ...item,
        ...(info.get(item.productId)?.description ? { productDescription: info.get(item.productId)!.description } : {}),
        ...(info.get(item.productId)?.packing ? { packing: info.get(item.productId)!.packing } : {}),
        soldQuantity: item.batchId
          ? Math.max(0, Math.min(item.quantity + (item.bonusQuantity ?? 0), (receivedOf.get(item.batchId) ?? 0) - (stockOf.get(item.batchId) ?? 0)))
          : 0,
        // What is still on the shelf: a return cannot take back more than this (the rest was sold or moved).
        inStockQuantity: item.batchId ? Math.max(0, stockOf.get(item.batchId) ?? 0) : undefined,
      })),
      isEditable: state.isEditable,
      lockReason: state.lockReason,
    };
  }

  /**
   * The legacy quick payment editor — see SalesService.updatePayment for
   * the full rationale (kept identical here for symmetry). Delegates to
   * PaymentsService.recordQuickPayment for an increase, rejects a decrease.
   */
  async updatePayment(
    tenantId: string,
    branchId: string | null,
    userId: string,
    id: string,
    dto: UpdatePurchasePaymentDto,
  ) {
    const filter = this.withTenantAndBranch(tenantId, branchId, { _id: id, deletedAt: null });
    const purchase = await this.purchaseModel.findOne(filter);
    if (!purchase) {
      throw new NotFoundException('Purchase not found');
    }
    if (purchase.status === PurchaseStatus.CANCELLED) {
      throw new BadRequestException('Cannot record a payment on a cancelled purchase');
    }

    let delta = roundMoney(dto.amountPaid - purchase.amountPaid);
    if (delta < -0.01) {
      throw new BadRequestException(
        "Reducing a recorded payment isn't supported here — void the specific payment from Accounting → Payments instead.",
      );
    }

    const outstanding = roundMoney(
      purchase.grandTotal -
        (purchase.returnedTotal ?? 0) -
        (purchase.amountPaid - (purchase.refundedTotal ?? 0)),
    );
    // Payments are whole numbers; one that is within half a rupee of an older invoice's decimal balance settles it.
    if (delta > 0.01 && Math.abs(delta - outstanding) < 0.5) delta = outstanding;
    if (delta > outstanding + 0.01) {
      throw new BadRequestException(
        `Payment of ${wholeAmount(delta)} exceeds the outstanding balance of ${wholeAmount(outstanding)}`,
      );
    }

    if (delta > 0.01) {
      // Purchase has no paymentMethod field of its own (unlike Sale) —
      // the caller picks one; default to BANK_TRANSFER for older clients.
      await this.paymentsService.recordQuickPayment(
        tenantId,
        purchase.branchId.toString(),
        userId,
        InvoiceType.PURCHASE,
        purchase.id,
        PartyType.VENDOR,
        purchase.vendorId.toString(),
        dto.method ?? PaymentMethod.BANK_TRANSFER,
        delta,
        { paymentDate: dto.paymentDate, reference: dto.reference, notes: dto.notes },
      );
    }

    return this.findOne(tenantId, branchId, id);
  }

  /**
   * Cancels a purchase and reverses the stock it added — safe in v1 since
   * nothing downstream (Sales) can have consumed that stock yet. Guards the
   * reversal the same way a manual "subtract" adjustment does, so a batch
   * already partially moved some other way never goes negative.
   *
   * Intentionally does NOT revert VendorProduct.purchasePrice. That field
   * represents the vendor's current going rate, independent of any single
   * purchase's fate — reverting would require storing per-purchase price
   * history that doesn't otherwise exist, just to cover the cancel-right-
   * after-receive edge case. The next real purchase will correct it if stale.
   */
  async cancelPurchase(tenantId: string, branchId: string | null, id: string, userId: string) {
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const filter = this.withTenantAndBranch(tenantId, branchId, { _id: id, deletedAt: null });
        const purchase = await this.purchaseModel.findOne(filter).session(session);
        if (!purchase) {
          throw new NotFoundException('Purchase not found');
        }
        if (purchase.status === PurchaseStatus.CANCELLED) {
          throw new BadRequestException('Purchase is already cancelled');
        }
        if (purchase.returnStatus === ReturnStatus.FULL) {
          throw new BadRequestException('Purchase is already fully returned');
        }
        if ((purchase.returnedTotal ?? 0) > 0) {
          // Earlier partial returns: reverse only what has not gone back yet.
          await this.returnsService.reverseRemainingPurchase(
            session,
            tenantId,
            purchase.branchId.toString(),
            userId,
            id,
          );
          purchase.status = PurchaseStatus.CANCELLED;
          await purchase.save({ session });
          return;
        }

        for (const item of purchase.items) {
          if (!item.batchId) continue;
          // Free units came into the batch too, so cancelling takes them out again.
          const received = item.quantity + (item.bonusQuantity ?? 0);
          const updated = await this.batchModel.findOneAndUpdate(
            { _id: item.batchId, quantity: { $gte: received } },
            { $inc: { quantity: -received } },
            { new: true, session },
          );
          if (!updated) {
            throw new BadRequestException(
              `Cannot cancel: batch "${item.batchNumber}" no longer has enough remaining quantity to reverse`,
            );
          }

          await this.stockMovementModel.create(
            [
              {
                tenantId: purchase.tenantId,
                branchId: purchase.branchId,
                productId: item.productId,
                batchId: item.batchId,
                type: StockMovementType.ADJUSTMENT_SUBTRACT,
                quantity: received,
                reason: `Purchase ${purchase.purchaseNumber} cancelled`,
                referenceType: 'PURCHASE',
                referenceId: purchase._id,
                performedBy: new Types.ObjectId(userId),
              },
            ],
            { session },
          );
        }

        await this.postingService.postPurchaseCancellationEntry(
          tenantId,
          purchase.branchId.toString(),
          purchase.id,
          userId,
          session,
        );

        // Stays listed (deletedAt untouched): the CANCELLED status is what marks it.
        purchase.status = PurchaseStatus.CANCELLED;
        await purchase.save({ session });
      });
    } finally {
      await session.endSession();
    }
  }

  /** Payment history for a purchase, oldest first (incl. any amount paid at creation). */
  async listPayments(
    tenantId: string,
    branchId: string | null,
    id: string,
  ): Promise<PurchasePaymentRow[]> {
    const purchase = await this.findOne(tenantId, branchId, id);
    const payments = await this.paymentsService.listForInvoice(tenantId, purchase.id);

    const rows: PurchasePaymentRow[] = payments.flatMap((p) => {
      const obj = p.toObject() as any;
      const applied = (obj.allocations as Array<{ invoiceId: string; amount: number }>)
        .filter((a) => a.invoiceId === purchase.id)
        .reduce((sum, a) => sum + a.amount, 0);
      const recordedBy = typeof obj.createdBy === 'object' ? obj.createdBy?.fullName : undefined;
      const row: PurchasePaymentRow = {
        id: obj._id.toString(),
        paymentNumber: obj.paymentSeq ? String(obj.paymentSeq) : undefined,
        paymentDate: new Date(obj.paymentDate).toISOString(),
        amount: roundMoney(applied),
        method: obj.method,
        reference: obj.reference,
        notes: obj.notes,
        recordedBy,
      };
      // A bulk purchase receipt's written-off difference also counted towards this invoice's paid total.
      return (obj.differenceAmount ?? 0) > 0
        ? [
            row,
            {
              id: `${row.id}-difference`,
              paymentDate: row.paymentDate,
              amount: roundMoney(obj.differenceAmount),
              isDifference: true,
              notes: 'Difference (Purchase Discount)',
              recordedBy,
            },
          ]
        : [row];
    });

    // Refunds received from the vendor for returns sit on the return record, not as Payment documents.
    const returns = await this.returnsService.listPurchaseReturns(tenantId, purchase.id);

    // Refund and at-purchase rows have no Payment record, so name the user from the
    // return / purchase that created them.
    const creatorIds = [purchase.createdBy, ...returns.map((r) => r.createdBy)].filter(Boolean);
    const users = await this.userModel
      .find({ _id: { $in: creatorIds }, tenantId: new Types.ObjectId(tenantId) })
      .select('fullName');
    const nameById = new Map(users.map((u) => [u.id as string, u.fullName]));
    const nameOf = (id?: Types.ObjectId) => (id ? nameById.get(id.toString()) : undefined);

    const refundRows: PurchasePaymentRow[] = returns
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

    // A payment entered when the purchase was created has no Payment record of its own.
    const initial = roundMoney(purchase.amountPaid - rows.reduce((sum, r) => sum + r.amount, 0));
    if (initial > 0.01) {
      const fromAdvance = roundMoney(Math.min(purchase.advanceApplied ?? 0, initial));
      const at = ((purchase as any).createdAt as Date).toISOString();
      if (initial - fromAdvance > 0.01) {
        rows.unshift({
          id: 'initial',
          paymentDate: at,
          amount: roundMoney(initial - fromAdvance),
          isInitial: true,
          recordedBy: nameOf(purchase.createdBy),
        });
      }
      if (fromAdvance > 0.01) {
        rows.unshift({
          id: 'initial-advance',
          paymentDate: at,
          amount: fromAdvance,
          isInitial: true,
          isAdvance: true,
          recordedBy: nameOf(purchase.createdBy),
        });
      }
    }
    return [...rows, ...refundRows].sort((a, b) => a.paymentDate.localeCompare(b.paymentDate));
  }

  async listReturns(tenantId: string, branchId: string | null, id: string) {
    const purchase = await this.findOne(tenantId, branchId, id);
    const returns = await this.returnsService.listPurchaseReturns(tenantId, purchase.id);
    return returns.map((r) => this.returnsService.toPurchaseReturnResponse(r));
  }

  async createReturn(
    tenantId: string,
    branchId: string | null,
    userId: string,
    id: string,
    dto: CreatePurchaseReturnDto,
  ) {
    const purchase = await this.findOne(tenantId, branchId, id);
    if (dto.branchId && dto.branchId !== purchase.branchId.toString()) {
      throw new BadRequestException("branchId does not match the original document's branch");
    }
    const ret = await this.returnsService.createPurchaseReturn(
      tenantId,
      purchase.branchId.toString(),
      userId,
      { ...dto, purchaseId: purchase.id },
    );
    return this.returnsService.toPurchaseReturnResponse(ret);
  }

  async buildReturnPdf(tenantId: string, branchId: string | null, id: string, returnId: string, preparedBy?: string) {
    const purchase = await this.findOne(tenantId, branchId, id);
    const ret = await this.returnsService.getPurchaseReturn(tenantId, returnId);
    if (ret.purchaseId !== purchase.id) throw new NotFoundException('Return not found');
    const response = this.returnsService.toPurchaseReturnResponse(ret);
    const [branch, tenant, vendor] = await Promise.all([
      this.branchModel.findById(response.branchId),
      this.tenantsService.findById(tenantId),
      this.vendorModel.findById(purchase.vendorId),
    ]);

    return this.documentPdfService.build({
      preparedBy,
      documentTypeLabel: 'PURCHASE RETURN',
      documentNumber: response.returnNumber ?? response.id,
      date: new Date(response.returnDate),
      companyName: tenant?.name ?? 'Medicore',
      logo: tenant?.logoImage,
      branchName: branch?.name ?? '',
      branchAddress: branch?.address,
      branchPhone: branch?.phone,
      branchEmail: branch?.email,
      branchLicense: branch?.licenseNumber,
      partyLabel: 'Vendor',
      partyName: vendor?.company ?? 'Vendor',
      partyAddress: vendor?.address,
      items: response.items.map((i) => ({
        name: i.productName ?? i.productId,
        detail: `Batch ${i.batchNumber}`,
        quantity: i.quantity,
        unitPrice: i.unitPrice ?? 0,
        lineTotal: i.total ?? 0,
      })),
      subtotal: response.total ?? 0,
      discountTotal: 0,
      taxTotal: 0,
      grandTotal: response.total ?? 0,
      paymentStatus: response.settlement?.mode ?? '',
      amountPaid: response.settlement?.refundAmount ?? 0,
      footerNote: `Against ${purchase.purchaseNumber}${response.reason ? ` · ${response.reason}` : ''}`,
    });
  }

  async buildPurchaseOrderPdf(tenantId: string, branchId: string | null, id: string, preparedBy?: string) {
    const purchase = await this.findOne(tenantId, branchId, id);
    const response = this.toPurchaseResponse(purchase);
    const [branch, tenant, payments, returns, vendor] = await Promise.all([
      this.branchModel.findById(response.branchId),
      this.tenantsService.findById(tenantId),
      this.listPayments(tenantId, branchId, id),
      this.returnsService.listPurchaseReturns(tenantId, purchase.id),
      this.vendorModel.findById(purchase.vendorId),
    ]);

    const nameByProduct = new Map(response.items.map((i) => [i.productId, i.productName ?? i.productId]));
    const info = await this.productInfo(response.items);

    return this.documentPdfService.build({
      preparedBy,
      detailedItems: true,
      totalsStrip: true,
      rateBasis: response.rateBasis ?? 'TP',
      documentTypeLabel: 'PURCHASE INVOICE',
      documentNumber: response.purchaseNumber,
      date: new Date(response.purchaseDate),
      companyName: tenant?.name ?? 'Medicore',
      logo: tenant?.logoImage,
      branchName: branch?.name ?? '',
      branchAddress: branch?.address,
      branchPhone: branch?.phone,
      branchEmail: branch?.email,
      branchLicense: branch?.licenseNumber,
      partyLabel: 'Vendor',
      partyName: response.vendorName ?? 'Vendor',
      partyAddress: vendor?.address,
      partyPhone: vendor?.contactPhone,
      items: response.items.map((item) => ({
        name: item.productName ?? item.productId,
        description: info.get(item.productId)?.description,
        packing: info.get(item.productId)?.packing,
        expiry: new Date(item.expiryDate).toLocaleDateString('en-GB'),
        grossTotal: item.quantity * item.purchasePrice,
        returnedAmount: returns.reduce(
          (sum, r) => sum + r.items.filter((i) => i.batchId === item.batchId).reduce((s, i) => s + (i.total ?? 0), 0),
          0,
        ),
        batchNumber: item.batchNumber,
        returnedQuantity: returns.reduce(
          (sum, r) =>
            sum + r.items.filter((i) => i.batchId === item.batchId).reduce((s, i) => s + i.quantity, 0),
          0,
        ),
        quantity: item.quantity,
        // A CP/TP purchase prints both: the CP (the rate less its Disc %) as the price and the TP as the sale price.
        unitPrice: response.cpTpEntry ? lineUnitCost(item) : item.purchasePrice,
        ...(response.cpTpEntry ? { sellingPrice: item.purchasePrice } : {}),
        discountPercent: item.discountPercent,
        taxPercent: item.taxPercent,
        lineTotal: item.lineTotal,
      })),
      subtotal: response.subtotal,
      discountTotal: response.discountTotal,
      taxTotal: response.taxTotal,
      grandTotal: response.grandTotal,
      paymentStatus: response.paymentStatus,
      payments: payments.map((p) => ({
        date: new Date(p.paymentDate),
        method: p.isRefund ? 'Refund' : p.isDifference ? 'Difference (Purchase Discount)' : p.isInitial ? 'At purchase' : (p.method ?? ''),
        reference: p.reference,
        amount: p.isRefund ? -p.amount : p.amount,
      })),
      amountPaid: response.amountPaid,
      returnedTotal: response.returnedTotal,
      refundedTotal: response.refundedTotal,
      returns: returns.map((r) => ({
        date: r.returnDate,
        label: r.returnNumber ?? 'Return',
        quantity: r.items.reduce((sum, i) => sum + i.quantity, 0),
        amount: r.total ?? 0,
        lines: r.items.map((i) => ({
          name: nameByProduct.get(i.productId.toString()) ?? i.productId.toString(),
          detail: `Batch ${i.batchNumber}`,
          quantity: i.quantity,
          amount: i.total ?? 0,
        })),
      })),
      footerNote: response.vendorInvoiceNumber
        ? `Vendor invoice: ${response.vendorInvoiceNumber}`
        : undefined,
    });
  }

  toPurchaseResponse(purchase: PurchaseDocument): PurchaseType {
    const obj = purchase.toObject() as any;

    // populate() leaves null when the vendor is outside the current scope (e.g. an old vendor without a branch);
    // the original id is still available through populated().
    const populatedVendor = obj.vendorId && typeof obj.vendorId === 'object' ? obj.vendorId : null;
    const vendorId = populatedVendor
      ? populatedVendor._id.toString()
      : String(obj.vendorId ?? purchase.populated('vendorId') ?? '');
    const vendorName = populatedVendor?.company;

    return {
      id: obj._id.toString(),
      tenantId: obj.tenantId.toString(),
      branchId: obj.branchId.toString(),
      vendorId,
      vendorName,
      purchaseNumber: obj.purchaseNumber,
      vendorInvoiceNumber: obj.vendorInvoiceNumber,
      status: obj.status,
      rateBasis: obj.rateBasis ?? 'TP',
      ...(obj.cpTpEntry ? { cpTpEntry: true } : {}),
      items: obj.items.map((item: any) => {
        const productId =
          typeof item.productId === 'object'
            ? item.productId._id.toString()
            : item.productId.toString();
        const productName = typeof item.productId === 'object' ? item.productId.name : undefined;
        return {
          productId,
          productName,
          batchNumber: item.batchNumber,
          expiryDate: item.expiryDate.toISOString(),
          quantity: item.quantity,
          ...(item.bonusQuantity ? { bonusQuantity: item.bonusQuantity } : {}),
          purchasePrice: item.purchasePrice,
          sellingPrice: item.sellingPrice,
          discountPercent: item.discountPercent,
          taxPercent: item.taxPercent,
          lineTotal: item.lineTotal,
          batchId: item.batchId,
        };
      }),
      subtotal: obj.subtotal,
      discountTotal: obj.discountTotal,
      taxTotal: obj.taxTotal,
      grandTotal: obj.grandTotal,
      paymentStatus: obj.paymentStatus,
      amountPaid: obj.amountPaid,
      advanceApplied: obj.advanceApplied ?? 0,
      returnedTotal: obj.returnedTotal ?? 0,
      refundedTotal: obj.refundedTotal ?? 0,
      returnStatus: obj.returnStatus ?? ReturnStatus.NONE,
      netTotal: roundMoney(obj.grandTotal - (obj.returnedTotal ?? 0)),
      purchaseDate: obj.purchaseDate.toISOString(),
      notes: obj.notes,
      paymentTerms: obj.paymentTerms,
      createdBy: obj.createdBy.toString(),
      deletedAt: obj.deletedAt ? obj.deletedAt.toISOString() : null,
      createdAt: obj.createdAt,
      updatedAt: obj.updatedAt,
    };
  }
}
