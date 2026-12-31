import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import ExcelJS from 'exceljs';
import type {
  ClaimDiscountReport,
  ClaimDiscountRow,
  CreateDiscountClaimRequest,
  DiscountClaimCreated,
  DiscountClaimDetail,
  DiscountClaimSummary,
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
import { DiscountClaim, DiscountClaimDocument } from './discount-claim.schema';
import { ClaimDiscountQueryDto } from './claim-discount.dto';
import { discountKey, groupByManufacturer, netDiscount, round2, splitDiscountKey, type DiscountFlow } from './claim-discount-rollup';
import { customerLabel } from '../../../common/utils/customer-label';

interface Scope {
  tenantOid: Types.ObjectId;
  branchOid: Types.ObjectId | null;
  /** An Order Booker without sales:view_all: only the sales they booked. */
  ownBookerId: string | null;
}

/**
 * Claim Discount: the discount given on sale lines, to claim back from the manufacturer. It mirrors Claim Bonus: a line is
 * one sale / product / batch, a claim is one per manufacturer with its own number, and the vendors come from the batch's
 * purchases (the same weights the SSR and Profit reports use).
 */
@Injectable()
export class ClaimDiscountService {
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
    @InjectModel(DiscountClaim.name) private readonly claimModel: Model<DiscountClaimDocument>,
    private readonly tenantsService: TenantsService,
    private readonly sequence: SequenceService,
    private readonly posting: AccountingPostingService,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  private scope(tenantId: string, branchId: string | null, ownBookerId: string | null): Scope {
    return { tenantOid: new Types.ObjectId(tenantId), branchOid: branchId ? new Types.ObjectId(branchId) : null, ownBookerId };
  }

  /** The discount lines of the sales matching `saleMatch` (for the SSR flag): the report's own rows, claimed or not. */
  async linesOfSales(tenantOid: Types.ObjectId, branchOid: Types.ObjectId | null, saleMatch: Record<string, unknown>): Promise<ClaimDiscountRow[]> {
    return this.collect({ tenantOid, branchOid, ownBookerId: null }, saleMatch);
  }

  /**
   * The discount given on the sales matching `saleMatch`, net of what the customer returned, with everything a claim needs
   * (manufacturer, batch, the vendors the batch was bought from, and whether it is claimed).
   */
  private async collect(scope: Scope, saleMatch: Record<string, unknown>): Promise<ClaimDiscountRow[]> {
    const match: Record<string, unknown> = {
      tenantId: scope.tenantOid,
      deletedAt: null,
      ...NOT_PENDING,
      ...(scope.branchOid ? { branchId: scope.branchOid } : {}),
      ...(scope.ownBookerId ? { orderBookerId: new Types.ObjectId(scope.ownBookerId) } : {}),
      ...saleMatch,
    };

    // The discount of a line is qty x price x disc%, split between its batches by the units each gave.
    const soldRaw = await this.saleModel.aggregate<{
      _id: { s: string; p: Types.ObjectId; b: string };
      qty: number;
      amount: number;
      unitPrice: number;
      discountPercent: number;
      invoiceNumber: string;
      saleDate: Date;
      customerId?: string;
      orderBookerName?: string;
    }>([
      { $match: match },
      { $unwind: '$items' },
      { $match: { 'items.discountPercent': { $gt: 0 }, 'items.quantity': { $gt: 0 } } },
      { $unwind: '$items.batchAllocations' },
      {
        $set: {
          share: { $divide: ['$items.batchAllocations.quantity', '$items.quantity'] },
          lineDiscount: {
            $multiply: ['$items.quantity', '$items.unitPrice', { $divide: ['$items.discountPercent', 100] }],
          },
        },
      },
      {
        $group: {
          _id: { s: '$_id', p: '$items.productId', b: '$items.batchAllocations.batchId' },
          qty: { $sum: '$items.batchAllocations.quantity' },
          amount: { $sum: { $multiply: ['$lineDiscount', '$share'] } },
          unitPrice: { $first: '$items.unitPrice' },
          discountPercent: { $first: '$items.discountPercent' },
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
      { $unwind: '$items.batchAllocations' },
      {
        $group: {
          _id: { s: '$saleId', p: '$items.productId', b: '$items.batchAllocations.batchId' },
          qty: { $sum: '$items.batchAllocations.quantity' },
        },
      },
    ]);

    const flow = (r: { _id: { s: string; p: Types.ObjectId; b: string }; qty: number; amount?: number }): DiscountFlow => ({
      saleId: String(r._id.s),
      productId: String(r._id.p),
      batchId: String(r._id.b),
      quantity: r.qty,
      amount: r.amount ?? 0,
    });
    const net = netDiscount(soldRaw.map(flow), returnedRaw.map(flow));
    if (net.size === 0) return [];

    const saleOf = new Map(soldRaw.map((r): [string, (typeof soldRaw)[number]] => [discountKey(String(r._id.s), String(r._id.p), String(r._id.b)), r]));
    const productIds = [...new Set([...net.keys()].map((k) => splitDiscountKey(k).productId))];
    const batchIds = [...new Set([...net.keys()].map((k) => splitDiscountKey(k).batchId))];
    const customerIds = [...new Set(soldRaw.map((r) => r.customerId).filter((c): c is string => !!c))];

    const [products, batches, customers, claims] = await Promise.all([
      this.productModel.find({ _id: { $in: productIds.map((p) => new Types.ObjectId(p)) }, tenantId: scope.tenantOid }).select('name packing manufacturerId').lean(),
      this.batchModel.find({ _id: { $in: batchIds }, tenantId: scope.tenantOid }).select('batchNumber expiryDate').lean(),
      customerIds.length ? this.customerModel.find({ _id: { $in: customerIds }, tenantId: scope.tenantOid }).select('name territory').lean() : [],
      this.claimModel.find({ tenantId: scope.tenantOid, 'items.key': { $in: [...net.keys()] } }).select('claimNumber items.key').lean(),
    ]);

    const productOf = new Map(products.map((p): [string, (typeof products)[number]] => [String(p._id), p]));
    const batchOf = new Map(batches.map((b): [string, (typeof batches)[number]] => [String(b._id), b]));
    const customerName = new Map(customers.map((c): [string, string] => [String(c._id), customerLabel(c.name, c.territory)]));
    const claimOf = new Map<string, number>();
    for (const c of claims) for (const item of c.items) claimOf.set(item.key, c.claimNumber);

    const manufacturerIds = [...new Set(products.map((p) => (p.manufacturerId ? String(p.manufacturerId) : '')).filter(Boolean))];
    // Vendors are found like the SSR and Profit reports do: every purchase that holds the batch.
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

    const rows: ClaimDiscountRow[] = [];
    for (const [key, left] of net) {
      const { saleId, productId, batchId } = splitDiscountKey(key);
      const sale = saleOf.get(key)!;
      const product = productOf.get(productId);
      const batch = batchOf.get(batchId);
      const manufacturerId = product?.manufacturerId ? String(product.manufacturerId) : undefined;
      const claimNumber = claimOf.get(key);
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
        quantity: left.quantity,
        unitPrice: sale.unitPrice,
        discountPercent: sale.discountPercent,
        amount: left.amount,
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
    q: ClaimDiscountQueryDto,
    printedBy: string,
  ): Promise<ClaimDiscountReport> {
    if (q.from > q.to) throw new BadRequestException('The From date is after the To date');
    const status = q.status ?? 'unclaimed';
    const range = rangeOf(q.from, q.to);
    const scope = this.scope(tenantId, branchId, ownBookerId);

    const all = await this.collect(scope, { saleDate: { $gte: range.from, $lte: range.to } });
    const rows = all.filter(
      (r) => (!q.manufacturerId || r.manufacturerId === q.manufacturerId) && (!q.productId || r.productId === q.productId) && (status === 'all' || (status === 'claimed') === r.claimed),
    );
    const { groups, totals } = groupByManufacturer(rows);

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
    dto: CreateDiscountClaimRequest,
  ): Promise<DiscountClaimCreated> {
    const keys = [...new Set(dto.keys)];
    const saleIds = [...new Set(keys.map((k) => splitDiscountKey(k).saleId))];
    const scope = this.scope(tenantId, branchId, ownBookerId);
    const available = new Map((await this.collect(scope, { _id: { $in: saleIds } })).map((r) => [r.key, r]));

    const chosen = keys.map((k) => available.get(k));
    if (chosen.some((r) => !r)) throw new BadRequestException('Some of these lines are no longer available. Refresh the report and try again.');
    const rows = chosen as ClaimDiscountRow[];
    const already = rows.filter((r) => r.claimed);
    if (already.length > 0) throw new BadRequestException(`Already claimed: invoice ${[...new Set(already.map((r) => r.invoiceNumber))].join(', ')}`);

    const byManufacturer = new Map<string, ClaimDiscountRow[]>();
    for (const r of rows) byManufacturer.set(r.manufacturerId ?? '', [...(byManufacturer.get(r.manufacturerId ?? '') ?? []), r]);

    const claims: DiscountClaimCreated['claims'] = [];
    const session = await this.connection.startSession();
    try {
      // The claim and its cash entry are saved together, or neither is.
      await session.withTransaction(async () => {
        claims.length = 0;
        for (const group of byManufacturer.values()) {
          const claimNumber = await this.sequence.next(tenantId, null, 'discount_claim', session);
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
                  discountPercent: r.discountPercent,
                  amount: r.amount,
                })),
              },
            ],
            { session },
          );
          const byBranch = await amountsByBranch(this.saleModel, tenantId, group.map((r) => ({ saleId: r.saleId, amount: r.amount })), session);
          for (const [branch, amount] of byBranch) {
            await this.posting.postClaimEntry({
              tenantId,
              branchId: branch,
              kind: 'DISCOUNT',
              claimId: claim._id,
              claimNumber,
              manufacturerName: group[0].manufacturerName,
              amount,
              entryDate: new Date(),
              createdBy: userId,
              session,
            });
          }
          claims.push({ claimNumber, manufacturerName: group[0].manufacturerName, amount: round2(group.reduce((n, r) => n + r.amount, 0)) });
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

  private summary(c: { claimNumber: number; manufacturerName: string; note?: string; createdAt?: Date }, items: Array<{ quantity: number; amount: number }>): DiscountClaimSummary {
    return {
      claimNumber: c.claimNumber,
      createdAt: new Date(c.createdAt ?? 0).toISOString(),
      manufacturerName: c.manufacturerName,
      note: c.note || undefined,
      lines: items.length,
      quantity: items.reduce((n, i) => n + i.quantity, 0),
      amount: round2(items.reduce((n, i) => n + i.amount, 0)),
    };
  }

  /** Every claim the caller can see, newest first. */
  async listClaims(tenantId: string, branchId: string | null, ownBookerId: string | null): Promise<DiscountClaimSummary[]> {
    const scope = this.scope(tenantId, branchId, ownBookerId);
    const claims = await this.claimModel.find({ tenantId: scope.tenantOid }).sort({ claimNumber: -1 }).lean();
    const visible = await this.visibleSaleIds(scope, [...new Set(claims.flatMap((c) => c.items.map((i) => i.saleId)))]);
    const out: DiscountClaimSummary[] = [];
    for (const c of claims) {
      const items = c.items.filter((i) => visible.has(i.saleId));
      if (items.length > 0) out.push(this.summary(c, items));
    }
    return out;
  }

  /** One claim opened like an invoice: its header and the discount lines it covers, as they were when it was made. */
  async getClaim(tenantId: string, branchId: string | null, ownBookerId: string | null, claimNumber: number): Promise<DiscountClaimDetail> {
    const scope = this.scope(tenantId, branchId, ownBookerId);
    const claim = await this.claimModel.findOne({ tenantId: scope.tenantOid, claimNumber }).lean();
    if (!claim) throw new NotFoundException('Claim not found');
    const visible = await this.visibleSaleIds(scope, [...new Set(claim.items.map((i) => i.saleId))]);
    const items = claim.items.filter((i) => visible.has(i.saleId));
    if (items.length === 0) throw new NotFoundException('Claim not found');

    const rows = new Map((await this.collect(scope, { _id: { $in: [...new Set(items.map((i) => i.saleId))] } })).map((r) => [r.key, r]));
    return {
      ...this.summary(claim, items),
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
          discountPercent: i.discountPercent,
          amount: i.amount,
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
  async claimToXlsx(claim: DiscountClaimDetail): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(`Claim ${claim.claimNumber}`);
    const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi' });
    ws.addRow([`Discount Claim #${claim.claimNumber} · ${claim.manufacturerName} · ${day(claim.createdAt)}`]).font = { bold: true, size: 14 };
    if (claim.note) ws.addRow([`Note: ${claim.note}`]);
    ws.addRow([]);
    ws.addRow(['Date', 'Invoice #', 'Customer', 'Product', 'Packing', 'Batch #', 'Expiry', 'Qty', 'Disc %', 'Discount', 'Vendor']).font = { bold: true };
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
        r.discountPercent ?? '',
        r.amount,
        r.vendors.join(', '),
      ]);
    }
    ws.addRow([]);
    ws.addRow(['Total', '', '', '', '', '', '', claim.quantity, '', claim.amount]).font = { bold: true };
    ws.columns.forEach((c) => (c.width = 16));
    // Discount is column 10: whole rupees with thousands separators.
    ws.eachRow((row) => {
      const cell = row.getCell(10);
      if (typeof cell.value === 'number') cell.numFmt = '#,##0';
    });
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  /** The report as an Excel file: one row per line, then the total. */
  async toXlsx(report: ClaimDiscountReport): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Claim Discount');
    ws.addRow([report.header.companyName]).font = { bold: true, size: 14 };
    ws.addRow([`Claim Discount · ${report.header.from} to ${report.header.to} · ${report.header.branchName}${report.header.manufacturer ? ` · ${report.header.manufacturer}` : ''}${report.header.product ? ` · ${report.header.product}` : ''}`]);
    ws.addRow([]);
    ws.addRow(['Date', 'Invoice #', 'Customer', 'Manufacturer', 'Product', 'Packing', 'Batch #', 'Expiry', 'Qty', 'Disc %', 'Discount', 'Vendor', 'Claim #']).font = { bold: true };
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
        r.discountPercent,
        r.amount,
        r.vendors.join(', '),
        r.claimNumber ?? '',
      ]);
    }
    ws.addRow([]);
    ws.addRow(['Total', '', '', '', '', '', '', '', report.totals.quantity, '', report.totals.amount]).font = { bold: true };
    ws.columns.forEach((c) => (c.width = 16));
    // Discount is column 11: whole rupees with thousands separators.
    ws.eachRow((row) => {
      const cell = row.getCell(11);
      if (typeof cell.value === 'number') cell.numFmt = '#,##0';
    });
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
}
