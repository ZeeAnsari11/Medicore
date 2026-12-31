import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import ExcelJS from 'exceljs';
import type {
  BonusClaimCreated,
  BonusClaimDetail,
  BonusClaimSummary,
  ClaimBonusFilters,
  ClaimBonusReport,
  ClaimBonusRow,
  CreateBonusClaimRequest,
} from '@medicore/shared-types';
import { Sale, SaleDocument } from '../../sales/schemas/sale.schema';
import { NOT_PENDING } from '../../sales/not-pending';
import { SaleReturn, SaleReturnDocument } from '../../accounting/schemas/sale-return.schema';
import { Product, ProductDocument } from '../../products/schemas/product.schema';
import { Manufacturer, ManufacturerDocument } from '../../manufacturers/schemas/manufacturer.schema';
import { Batch, BatchDocument } from '../../inventory/schemas/batch.schema';
import { Purchase, PurchaseDocument } from '../../purchases/schemas/purchase.schema';
import { Vendor, VendorDocument } from '../../vendors/schemas/vendor.schema';
import { Customer, CustomerDocument } from '../../customers/schemas/customer.schema';
import { Branch, BranchDocument } from '../../branches/schemas/branch.schema';
import { TenantsService } from '../../tenants/tenants.service';
import { SequenceService } from '../../../common/sequence/sequence.service';
import { AccountingPostingService } from '../../accounting/accounting-posting.service';
import { amountsByBranch } from '../claim-posting';
import { rangeOf } from '../ssr/tz';
import { BonusClaim, BonusClaimDocument } from './bonus-claim.schema';
import { ClaimBonusQueryDto } from './claim-bonus.dto';
import { allocateCovered, bonusKey, groupByManufacturer, netBonus, splitBonusKey, type BonusFlow } from './claim-bonus-rollup';
import { customerLabel } from '../../../common/utils/customer-label';

const round2 = (n: number) => Math.round(n * 100) / 100;

interface Scope {
  tenantOid: Types.ObjectId;
  branchOid: Types.ObjectId | null;
  /** An Order Booker without sales:view_all: only the sales they booked. */
  ownBookerId: string | null;
}

@Injectable()
export class ClaimBonusService {
  constructor(
    @InjectModel(Sale.name) private readonly saleModel: Model<SaleDocument>,
    @InjectModel(SaleReturn.name) private readonly returnModel: Model<SaleReturnDocument>,
    @InjectModel(Product.name) private readonly productModel: Model<ProductDocument>,
    @InjectModel(Manufacturer.name) private readonly manufacturerModel: Model<ManufacturerDocument>,
    @InjectModel(Batch.name) private readonly batchModel: Model<BatchDocument>,
    @InjectModel(Purchase.name) private readonly purchaseModel: Model<PurchaseDocument>,
    @InjectModel(Vendor.name) private readonly vendorModel: Model<VendorDocument>,
    @InjectModel(Customer.name) private readonly customerModel: Model<CustomerDocument>,
    @InjectModel(Branch.name) private readonly branchModel: Model<BranchDocument>,
    @InjectModel(BonusClaim.name) private readonly claimModel: Model<BonusClaimDocument>,
    private readonly tenantsService: TenantsService,
    private readonly sequence: SequenceService,
    private readonly posting: AccountingPostingService,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  private scope(tenantId: string, branchId: string | null, ownBookerId: string | null): Scope {
    return { tenantOid: new Types.ObjectId(tenantId), branchOid: branchId ? new Types.ObjectId(branchId) : null, ownBookerId };
  }

  async filters(tenantId: string, branchId: string | null): Promise<ClaimBonusFilters> {
    const manufacturers = await this.manufacturerModel
      .find({
        tenantId: new Types.ObjectId(tenantId),
        ...(branchId ? { $or: [{ branchId: new Types.ObjectId(branchId) }, { branchId: null }, { branchId: { $exists: false } }] } : {}),
      })
      .select('name')
      .sort({ name: 1 })
      .lean();
    const products = await this.productModel
      .find({ tenantId: new Types.ObjectId(tenantId), ...(branchId ? { branchId: new Types.ObjectId(branchId) } : {}) })
      .select('name packing manufacturerId')
      .sort({ name: 1 })
      .lean();
    return {
      manufacturers: manufacturers.map((m) => ({ id: String(m._id), name: m.name })),
      products: products.map((p) => ({
        id: String(p._id),
        name: p.name,
        packing: p.packing || undefined,
        manufacturerId: p.manufacturerId ? String(p.manufacturerId) : undefined,
      })),
    };
  }

  /** The bonus lines of the sales matching `saleMatch` (for the SSR flag): the report's own rows, claimed, covered or not. */
  async linesOfSales(tenantOid: Types.ObjectId, branchOid: Types.ObjectId | null, saleMatch: Record<string, unknown>): Promise<ClaimBonusRow[]> {
    return this.collect({ tenantOid, branchOid, ownBookerId: null }, saleMatch, false);
  }

  /**
   * The bonus units given on the sales matching `saleMatch`, net of bonus the customer returned, with everything a claim
   * needs (manufacturer, batch, cost and trade price, the vendors the batch was bought from, and whether it is claimed).
   */
  private async collect(scope: Scope, saleMatch: Record<string, unknown>, withValues: boolean): Promise<ClaimBonusRow[]> {
    const rows = await this.collectGiven(scope, saleMatch, withValues);
    if (rows.length === 0) return rows;

    // Free units the vendor gave at purchase already paid for bonus given to customers: they are covered, not claimable.
    // Lines use that pool oldest first over every sale of the product (not just the ones in view), for any booker.
    const productOids = [...new Set(rows.map((r) => r.productId))].map((p) => new Types.ObjectId(p));
    const [lifetime, poolRaw] = await Promise.all([
      this.collectGiven({ ...scope, ownBookerId: null }, { 'items.productId': { $in: productOids } }, false),
      this.purchaseModel.aggregate<{ _id: Types.ObjectId; qty: number }>([
        {
          $match: {
            tenantId: scope.tenantOid,
            deletedAt: null,
            status: { $ne: 'CANCELLED' },
            ...(scope.branchOid ? { branchId: scope.branchOid } : {}),
            'items.productId': { $in: productOids },
          },
        },
        { $unwind: '$items' },
        { $match: { 'items.productId': { $in: productOids }, 'items.bonusQuantity': { $gt: 0 } } },
        { $group: { _id: '$items.productId', qty: { $sum: '$items.bonusQuantity' } } },
      ]),
    ]);
    const pool = new Map(poolRaw.map((r): [string, number] => [String(r._id), r.qty]));
    if (pool.size === 0) return rows;
    const coveredOf = allocateCovered(
      lifetime.map((r) => ({ key: r.key, productId: r.productId, saleDate: r.saleDate, invoiceNumber: r.invoiceNumber, given: r.given, claimed: r.claimed, coveredAtClaim: r.covered })),
      pool,
    );
    for (const r of rows) {
      if (r.claimed) continue;
      const covered = Math.min(r.given, coveredOf.get(r.key) ?? 0);
      r.covered = covered;
      r.quantity = r.given - covered;
      if (r.cp !== undefined) r.valueCp = round2(r.cp * r.quantity);
      if (r.tp !== undefined) r.valueTp = round2(r.tp * r.quantity);
    }
    return rows;
  }

  /** The bonus lines as given (before the vendor's own bonus is taken off): quantity equals given, covered is 0 except on claimed lines. */
  private async collectGiven(scope: Scope, saleMatch: Record<string, unknown>, withValues: boolean): Promise<ClaimBonusRow[]> {
    const match: Record<string, unknown> = {
      tenantId: scope.tenantOid,
      deletedAt: null,
      ...NOT_PENDING,
      ...(scope.branchOid ? { branchId: scope.branchOid } : {}),
      ...(scope.ownBookerId ? { orderBookerId: new Types.ObjectId(scope.ownBookerId) } : {}),
      ...saleMatch,
    };

    const soldRaw = await this.saleModel.aggregate<{
      _id: { s: string; p: Types.ObjectId; b: string };
      qty: number;
      invoiceNumber: string;
      saleDate: Date;
      customerId?: string;
      orderBookerName?: string;
    }>([
      { $match: match },
      { $unwind: '$items' },
      { $unwind: '$items.bonusAllocations' },
      {
        $group: {
          _id: { s: '$_id', p: '$items.productId', b: '$items.bonusAllocations.batchId' },
          qty: { $sum: '$items.bonusAllocations.quantity' },
          invoiceNumber: { $first: '$invoiceNumber' },
          saleDate: { $first: '$saleDate' },
          customerId: { $first: '$customerId' },
          orderBookerName: { $first: '$orderBookerName' },
        },
      },
    ]);
    if (soldRaw.length === 0) return [];

    const saleIds = [...new Set(soldRaw.map((r) => String(r._id.s)))];
    const returnedRaw = await this.returnModel.aggregate<{ _id: { s: string; p: Types.ObjectId; b: string }; qty: number }>([
      { $match: { tenantId: scope.tenantOid, saleId: { $in: saleIds }, deletedAt: null } },
      { $unwind: '$items' },
      { $unwind: '$items.bonusAllocations' },
      {
        $group: {
          _id: { s: '$saleId', p: '$items.productId', b: '$items.bonusAllocations.batchId' },
          qty: { $sum: '$items.bonusAllocations.quantity' },
        },
      },
    ]);

    const flow = (r: { _id: { s: string; p: Types.ObjectId; b: string }; qty: number }): BonusFlow => ({
      saleId: String(r._id.s),
      productId: String(r._id.p),
      batchId: String(r._id.b),
      quantity: r.qty,
    });
    const net = netBonus(soldRaw.map(flow), returnedRaw.map(flow));
    if (net.size === 0) return [];

    const saleOf = new Map(soldRaw.map((r): [string, (typeof soldRaw)[number]] => [bonusKey(String(r._id.s), String(r._id.p), String(r._id.b)), r]));
    const productIds = [...new Set([...net.keys()].map((k) => splitBonusKey(k).productId))];
    const batchIds = [...new Set([...net.keys()].map((k) => splitBonusKey(k).batchId))];
    const customerIds = [...new Set(soldRaw.map((r) => r.customerId).filter((c): c is string => !!c))];

    const [products, batches, customers, claims] = await Promise.all([
      this.productModel.find({ _id: { $in: productIds.map((p) => new Types.ObjectId(p)) }, tenantId: scope.tenantOid }).select('name packing manufacturerId tp').lean(),
      this.batchModel.find({ _id: { $in: batchIds }, tenantId: scope.tenantOid }).select('batchNumber expiryDate purchasePrice sellingPrice').lean(),
      customerIds.length ? this.customerModel.find({ _id: { $in: customerIds }, tenantId: scope.tenantOid }).select('name territory').lean() : [],
      this.claimModel.find({ tenantId: scope.tenantOid, 'items.key': { $in: [...net.keys()] } }).select('claimNumber items.key items.quantity').lean(),
    ]);

    const productOf = new Map(products.map((p): [string, (typeof products)[number]] => [String(p._id), p]));
    const batchOf = new Map(batches.map((b): [string, (typeof batches)[number]] => [String(b._id), b]));
    const customerName = new Map(customers.map((c): [string, string] => [String(c._id), customerLabel(c.name, c.territory)]));
    const claimOf = new Map<string, number>();
    const claimQtyOf = new Map<string, number>();
    for (const c of claims) {
      for (const item of c.items) {
        claimOf.set(item.key, c.claimNumber);
        claimQtyOf.set(item.key, item.quantity);
      }
    }

    const manufacturerIds = [...new Set(products.map((p) => (p.manufacturerId ? String(p.manufacturerId) : '')).filter(Boolean))];
    // Vendors are found like the SSR and Profit reports do: every purchase that holds the batch, so a batch bought
    // from two vendors lists both.
    const [manufacturers, purchases] = await Promise.all([
      manufacturerIds.length ? this.manufacturerModel.find({ _id: { $in: manufacturerIds.map((m) => new Types.ObjectId(m)) }, tenantId: scope.tenantOid }).select('name').lean() : [],
      batchIds.length
        ? this.purchaseModel.aggregate<{ _id: { b: string; v: Types.ObjectId } }>([
            { $match: { tenantId: scope.tenantOid, deletedAt: null, status: { $ne: 'CANCELLED' }, 'items.batchId': { $in: batchIds } } },
            { $unwind: '$items' },
            { $match: { 'items.batchId': { $in: batchIds } } },
            { $group: { _id: { b: '$items.batchId', v: '$vendorId' } } },
          ])
        : [],
    ]);
    const vendorIds = [...new Set(purchases.map((p) => String(p._id.v)))];
    const vendors = vendorIds.length
      ? await this.vendorModel.find({ _id: { $in: vendorIds.map((v) => new Types.ObjectId(v)) }, tenantId: scope.tenantOid }).select('company').lean()
      : [];
    const manufacturerName = new Map(manufacturers.map((m): [string, string] => [String(m._id), m.name]));
    const vendorName = new Map(vendors.map((v): [string, string] => [String(v._id), v.company]));
    const vendorsOfBatch = new Map<string, string[]>();
    for (const p of purchases) {
      const name = vendorName.get(String(p._id.v));
      if (name) vendorsOfBatch.set(p._id.b, [...(vendorsOfBatch.get(p._id.b) ?? []), name]);
    }

    const rows: ClaimBonusRow[] = [];
    for (const [key, netQty] of net) {
      const quantity = netQty;
      const { saleId, productId, batchId } = splitBonusKey(key);
      const sale = saleOf.get(key)!;
      const product = productOf.get(productId);
      const batch = batchOf.get(batchId);
      const manufacturerId = product?.manufacturerId ? String(product.manufacturerId) : undefined;
      const cp = batch?.purchasePrice;
      const tp = batch?.sellingPrice ?? product?.tp;
      const claimNumber = claimOf.get(key);
      // A claimed line shows the units that were claimed; anything the vendor's bonus covered at the time was left out.
      const claimedQty = claimQtyOf.get(key);
      const given = quantity;
      const shown = claimedQty === undefined ? given : Math.min(given, claimedQty);
      rows.push({
        key,
        saleId,
        invoiceNumber: sale.invoiceNumber,
        saleDate: new Date(sale.saleDate).toISOString(),
        customerId: sale.customerId || undefined,
        customerName: sale.customerId ? customerName.get(sale.customerId) : undefined,
        orderBookerName: sale.orderBookerName || undefined,
        manufacturerId,
        manufacturerName: (manufacturerId && manufacturerName.get(manufacturerId)) || 'No manufacturer',
        productId,
        productName: product?.name ?? 'Unknown product',
        packing: product?.packing || undefined,
        batchId,
        batchNumber: batch?.batchNumber ?? '',
        expiry: batch?.expiryDate ? new Date(batch.expiryDate).toISOString() : undefined,
        quantity: shown,
        given,
        covered: given - shown,
        ...(withValues
          ? {
              cp,
              tp,
              valueCp: cp === undefined ? undefined : round2(cp * shown),
              valueTp: tp === undefined ? undefined : round2(tp * shown),
            }
          : {}),
        vendors: (vendorsOfBatch.get(batchId) ?? []).sort((a, b) => a.localeCompare(b)),
        claimed: claimNumber !== undefined,
        claimNumber,
      });
    }
    rows.sort(
      (a, b) =>
        a.manufacturerName.localeCompare(b.manufacturerName) ||
        a.productName.localeCompare(b.productName) ||
        a.saleDate.localeCompare(b.saleDate) ||
        a.invoiceNumber.localeCompare(b.invoiceNumber),
    );
    return rows;
  }

  async report(
    tenantId: string,
    branchId: string | null,
    ownBookerId: string | null,
    q: ClaimBonusQueryDto,
    canViewCost: boolean,
    printedBy: string,
  ): Promise<ClaimBonusReport> {
    if (q.from > q.to) throw new BadRequestException('The From date is after the To date');
    const status = q.status ?? 'unclaimed';
    const range = rangeOf(q.from, q.to);
    const scope = this.scope(tenantId, branchId, ownBookerId);

    const all = await this.collect(scope, { saleDate: { $gte: range.from, $lte: range.to } }, canViewCost);
    const rows = all.filter(
      (r) => (!q.manufacturerId || r.manufacturerId === q.manufacturerId) && (!q.productId || r.productId === q.productId) && (status === 'all' || (status === 'claimed' ? r.claimed : !r.claimed && r.quantity > 0)),
    );
    const { groups, totals } = groupByManufacturer(rows, canViewCost);

    const [tenant, branch, manufacturer, product] = await Promise.all([
      this.tenantsService.findById(tenantId),
      branchId ? this.branchModel.findOne({ _id: new Types.ObjectId(branchId), tenantId: scope.tenantOid }).select('name').lean() : null,
      q.manufacturerId ? this.manufacturerModel.findOne({ _id: new Types.ObjectId(q.manufacturerId), tenantId: scope.tenantOid }).select('name').lean() : null,
      q.productId ? this.productModel.findOne({ _id: new Types.ObjectId(q.productId), tenantId: scope.tenantOid }).select('name').lean() : null,
    ]);
    return {
      header: {
        companyName: tenant?.name ?? 'Medicore',
        branchName: branch?.name ?? 'All branches',
        from: q.from,
        to: q.to,
        printedBy,
        printedAt: new Date().toISOString(),
        manufacturer: manufacturer?.name,
        product: product?.name,
        status,
      },
      canViewCost,
      rows,
      groups,
      totals,
    };
  }

  /** Marks the chosen lines as claimed: one claim, with its own number, per manufacturer. */
  async createClaims(
    tenantId: string,
    branchId: string | null,
    ownBookerId: string | null,
    userId: string,
    dto: CreateBonusClaimRequest,
  ): Promise<BonusClaimCreated> {
    const keys = [...new Set(dto.keys)];
    const saleIds = [...new Set(keys.map((k) => splitBonusKey(k).saleId))];
    const scope = this.scope(tenantId, branchId, ownBookerId);
    const available = new Map((await this.collect(scope, { _id: { $in: saleIds } }, true)).map((r) => [r.key, r]));

    const chosen = keys.map((k) => available.get(k));
    if (chosen.some((r) => !r)) throw new BadRequestException('Some of these lines are no longer available. Refresh the report and try again.');
    const rows = chosen as ClaimBonusRow[];
    const covered = rows.filter((r) => !r.claimed && r.quantity <= 0);
    if (covered.length > 0) throw new BadRequestException(`Nothing to claim, the vendor's bonus already covers it: invoice ${[...new Set(covered.map((r) => r.invoiceNumber))].join(', ')}`);
    const already = rows.filter((r) => r.claimed);
    if (already.length > 0) throw new BadRequestException(`Already claimed: invoice ${[...new Set(already.map((r) => r.invoiceNumber))].join(', ')}`);

    const byManufacturer = new Map<string, ClaimBonusRow[]>();
    for (const r of rows) byManufacturer.set(r.manufacturerId ?? '', [...(byManufacturer.get(r.manufacturerId ?? '') ?? []), r]);

    const claims: BonusClaimCreated['claims'] = [];
    const session = await this.connection.startSession();
    try {
      // The claim and its cash entry are saved together, or neither is.
      await session.withTransaction(async () => {
        claims.length = 0;
        for (const group of byManufacturer.values()) {
          const claimNumber = await this.sequence.next(tenantId, null, 'bonus_claim', session);
          const [claim] = await this.claimModel.create(
            [
              {
                tenantId: scope.tenantOid,
                claimNumber,
                manufacturerId: group[0].manufacturerId ? new Types.ObjectId(group[0].manufacturerId) : undefined,
                manufacturerName: group[0].manufacturerName,
                note: dto.note?.trim() || undefined,
                createdBy: new Types.ObjectId(userId),
                items: group.map((r) => ({
                  key: r.key,
                  saleId: r.saleId,
                  invoiceNumber: r.invoiceNumber,
                  productId: new Types.ObjectId(r.productId),
                  batchId: r.batchId,
                  quantity: r.quantity,
                  cp: r.cp,
                  tp: r.tp,
                })),
              },
            ],
            { session },
          );
          const byBranch = await amountsByBranch(this.saleModel, tenantId, group.map((r) => ({ saleId: r.saleId, amount: r.quantity * (r.cp ?? 0) })), session);
          for (const [branch, amount] of byBranch) {
            await this.posting.postClaimEntry({
              tenantId,
              branchId: branch,
              kind: 'BONUS',
              claimId: claim._id,
              claimNumber,
              manufacturerName: group[0].manufacturerName,
              amount,
              entryDate: new Date(),
              createdBy: userId,
              session,
            });
          }
          claims.push({ claimNumber, manufacturerName: group[0].manufacturerName, quantity: group.reduce((n, r) => n + r.quantity, 0) });
        }
      });
    } finally {
      await session.endSession();
    }
    return { claims };
  }

  /** Sale ids (as strings) the caller may see: inside their branch and, for an Order Booker, their own sales. */
  private async visibleSaleIds(scope: Scope, saleIds: string[]): Promise<Set<string>> {
    if (saleIds.length === 0) return new Set();
    const sales = await this.saleModel
      .find({
        _id: { $in: saleIds },
        tenantId: scope.tenantOid,
        ...(scope.branchOid ? { branchId: scope.branchOid } : {}),
        ...(scope.ownBookerId ? { orderBookerId: new Types.ObjectId(scope.ownBookerId) } : {}),
      })
      .select('_id')
      .lean();
    return new Set(sales.map((s) => String(s._id)));
  }

  /** Every claim the caller can see, newest first: number, date, manufacturer, units and (with permission) values. */
  async listClaims(tenantId: string, branchId: string | null, ownBookerId: string | null, canViewCost: boolean): Promise<BonusClaimSummary[]> {
    const scope = this.scope(tenantId, branchId, ownBookerId);
    const claims = await this.claimModel.find({ tenantId: scope.tenantOid }).sort({ claimNumber: -1 }).lean();
    const visible = await this.visibleSaleIds(scope, [...new Set(claims.flatMap((c) => c.items.map((i) => i.saleId)))]);
    const out: BonusClaimSummary[] = [];
    for (const c of claims) {
      const items = c.items.filter((i) => visible.has(i.saleId));
      if (items.length === 0) continue;
      out.push(this.summary(c, items, canViewCost));
    }
    return out;
  }

  private summary(c: { claimNumber: number; manufacturerName: string; note?: string; createdAt?: Date }, items: Array<{ quantity: number; cp?: number; tp?: number }>, canViewCost: boolean): BonusClaimSummary {
    return {
      claimNumber: c.claimNumber,
      createdAt: new Date(c.createdAt ?? 0).toISOString(),
      manufacturerName: c.manufacturerName,
      note: c.note || undefined,
      lines: items.length,
      quantity: items.reduce((n, i) => n + i.quantity, 0),
      ...(canViewCost
        ? {
            valueCp: round2(items.reduce((n, i) => n + (i.cp ?? 0) * i.quantity, 0)),
            valueTp: round2(items.reduce((n, i) => n + (i.tp ?? 0) * i.quantity, 0)),
          }
        : {}),
    };
  }

  /** One claim opened like an invoice: its header and the bonus lines it covers, with the values stored when it was made. */
  async getClaim(tenantId: string, branchId: string | null, ownBookerId: string | null, claimNumber: number, canViewCost: boolean): Promise<BonusClaimDetail> {
    const scope = this.scope(tenantId, branchId, ownBookerId);
    const claim = await this.claimModel.findOne({ tenantId: scope.tenantOid, claimNumber }).lean();
    if (!claim) throw new NotFoundException('Claim not found');
    const visible = await this.visibleSaleIds(scope, [...new Set(claim.items.map((i) => i.saleId))]);
    const items = claim.items.filter((i) => visible.has(i.saleId));
    if (items.length === 0) throw new NotFoundException('Claim not found');

    // The report's own row builder supplies customer, product, batch and vendors, so they match the Claim Bonus list.
    const rows = new Map((await this.collect(scope, { _id: { $in: [...new Set(items.map((i) => i.saleId))] } }, true)).map((r) => [r.key, r]));
    return {
      ...this.summary(claim, items, canViewCost),
      canViewCost,
      items: items.map((i) => {
        const r = rows.get(i.key);
        return {
          invoiceNumber: i.invoiceNumber,
          saleDate: r?.saleDate,
          customerName: r?.customerName,
          productName: r?.productName ?? 'Unknown product',
          packing: r?.packing,
          batchNumber: r?.batchNumber ?? '',
          expiry: r?.expiry,
          quantity: i.quantity,
          ...(canViewCost
            ? {
                cp: i.cp,
                tp: i.tp,
                valueCp: i.cp === undefined ? undefined : round2(i.cp * i.quantity),
                valueTp: i.tp === undefined ? undefined : round2(i.tp * i.quantity),
              }
            : {}),
          vendors: r?.vendors ?? [],
        };
      }),
    };
  }

  async companyName(tenantId: string): Promise<string> {
    return (await this.tenantsService.findById(tenantId))?.name ?? 'Medicore';
  }

  /** The company logo for the header of a PDF; undefined when none is uploaded. */
  async logo(tenantId: string): Promise<Buffer | undefined> {
    return (await this.tenantsService.findById(tenantId))?.logoImage ?? undefined;
  }

  /** The business name and the branch's logo, for the header of a claim PDF. */
  async brand(tenantId: string): Promise<{ companyName: string; logo?: Buffer }> {
    return { companyName: await this.companyName(tenantId), logo: await this.logo(tenantId) };
  }

  /** One claim as an Excel file: its lines, then the total. */
  async claimToXlsx(claim: BonusClaimDetail): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(`Claim ${claim.claimNumber}`);
    const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi' });
    const heads = ['Date', 'Invoice #', 'Customer', 'Product', 'Packing', 'Batch #', 'Expiry', 'Bonus qty', ...(claim.canViewCost ? ['CP', 'Value at CP', 'TP', 'Value at TP'] : []), 'Vendor'];
    ws.addRow([`Bonus Claim #${claim.claimNumber} · ${claim.manufacturerName} · ${day(claim.createdAt)}`]).font = { bold: true, size: 14 };
    if (claim.note) ws.addRow([`Note: ${claim.note}`]);
    ws.addRow([]);
    ws.addRow(heads).font = { bold: true };
    for (const r of claim.items) {
      ws.addRow([
        r.saleDate ? day(r.saleDate) : '',
        r.invoiceNumber,
        r.customerName ?? '',
        r.productName,
        r.packing ?? '',
        r.batchNumber,
        r.expiry ? day(r.expiry) : '',
        r.quantity,
        ...(claim.canViewCost ? [r.cp ?? '', r.valueCp ?? '', r.tp ?? '', r.valueTp ?? ''] : []),
        r.vendors.join(', '),
      ]);
    }
    ws.addRow([]);
    ws.addRow(['Total', '', '', '', '', '', '', claim.quantity, ...(claim.canViewCost ? ['', claim.valueCp ?? 0, '', claim.valueTp ?? 0] : [])]).font = { bold: true };
    ws.columns.forEach((c) => (c.width = 16));
    // CP, Value at CP, TP and Value at TP (columns 9 to 12 when costs are shown): whole rupees with thousands separators.
    if (claim.canViewCost) {
      ws.eachRow((row) => {
        for (let col = 9; col <= 12; col++) {
          const cell = row.getCell(col);
          if (typeof cell.value === 'number') cell.numFmt = '#,##0';
        }
      });
    }
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  /** The report as an Excel file: one row per line, then the totals. */
  async toXlsx(report: ClaimBonusReport): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Claim Bonus');
    const heads = ['Date', 'Invoice #', 'Customer', 'Manufacturer', 'Product', 'Packing', 'Batch #', 'Expiry', 'Bonus qty', ...(report.canViewCost ? ['CP', 'Value at CP', 'TP', 'Value at TP'] : []), 'Vendor', 'Claim #'];
    ws.addRow([report.header.companyName]).font = { bold: true, size: 14 };
    ws.addRow([`Claim Bonus · ${report.header.from} to ${report.header.to} · ${report.header.branchName}${report.header.manufacturer ? ` · ${report.header.manufacturer}` : ''}${report.header.product ? ` · ${report.header.product}` : ''}`]);
    ws.addRow([]);
    ws.addRow(heads).font = { bold: true };
    const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi' });
    for (const r of report.rows) {
      ws.addRow([
        day(r.saleDate),
        r.invoiceNumber,
        r.customerName ?? '',
        r.manufacturerName,
        r.productName,
        r.packing ?? '',
        r.batchNumber,
        r.expiry ? day(r.expiry) : '',
        r.quantity,
        ...(report.canViewCost ? [r.cp ?? '', r.valueCp ?? '', r.tp ?? '', r.valueTp ?? ''] : []),
        r.vendors.join(', '),
        r.claimNumber ?? '',
      ]);
    }
    ws.addRow([]);
    ws.addRow(['Total', '', '', '', '', '', '', '', report.totals.quantity, ...(report.canViewCost ? ['', report.totals.valueCp ?? 0, '', report.totals.valueTp ?? 0] : [])]).font = { bold: true };
    ws.columns.forEach((c) => (c.width = 16));
    // CP, Value at CP, TP and Value at TP (columns 10 to 13 when costs are shown): whole rupees with thousands separators.
    if (report.canViewCost) {
      ws.eachRow((row) => {
        for (let col = 10; col <= 13; col++) {
          const cell = row.getCell(col);
          if (typeof cell.value === 'number') cell.numFmt = '#,##0';
        }
      });
    }
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
}
