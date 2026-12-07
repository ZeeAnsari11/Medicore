import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import ExcelJS from 'exceljs';
import type {
  BonusClaimCreated,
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
import { rangeOf } from '../ssr/tz';
import { BonusClaim, BonusClaimDocument } from './bonus-claim.schema';
import { ClaimBonusQueryDto } from './claim-bonus.dto';
import { bonusKey, groupByManufacturer, netBonus, splitBonusKey, type BonusFlow } from './claim-bonus-rollup';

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

  /**
   * The bonus units given on the sales matching `saleMatch`, net of bonus the customer returned, with everything a claim
   * needs (manufacturer, batch, cost and trade price, the vendors the batch was bought from, and whether it is claimed).
   */
  private async collect(scope: Scope, saleMatch: Record<string, unknown>, withValues: boolean): Promise<ClaimBonusRow[]> {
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
      this.batchModel.find({ _id: { $in: batchIds }, tenantId: scope.tenantOid }).select('batchNumber expiryDate purchasePrice sellingPrice purchaseId').lean(),
      customerIds.length ? this.customerModel.find({ _id: { $in: customerIds }, tenantId: scope.tenantOid }).select('name').lean() : [],
      this.claimModel.find({ tenantId: scope.tenantOid, 'items.key': { $in: [...net.keys()] } }).select('claimNumber items.key').lean(),
    ]);

    const productOf = new Map(products.map((p): [string, (typeof products)[number]] => [String(p._id), p]));
    const batchOf = new Map(batches.map((b): [string, (typeof batches)[number]] => [String(b._id), b]));
    const customerName = new Map(customers.map((c): [string, string] => [String(c._id), c.name]));
    const claimOf = new Map<string, number>();
    for (const c of claims) for (const item of c.items) claimOf.set(item.key, c.claimNumber);

    const manufacturerIds = [...new Set(products.map((p) => (p.manufacturerId ? String(p.manufacturerId) : '')).filter(Boolean))];
    const purchaseIds = [...new Set(batches.map((b) => b.purchaseId).filter((id): id is string => !!id))];
    const [manufacturers, purchases] = await Promise.all([
      manufacturerIds.length ? this.manufacturerModel.find({ _id: { $in: manufacturerIds.map((m) => new Types.ObjectId(m)) }, tenantId: scope.tenantOid }).select('name').lean() : [],
      purchaseIds.length ? this.purchaseModel.find({ _id: { $in: purchaseIds }, tenantId: scope.tenantOid }).select('vendorId').lean() : [],
    ]);
    const vendorIds = [...new Set(purchases.map((p) => String(p.vendorId)))];
    const vendors = vendorIds.length
      ? await this.vendorModel.find({ _id: { $in: vendorIds.map((v) => new Types.ObjectId(v)) }, tenantId: scope.tenantOid }).select('company').lean()
      : [];
    const manufacturerName = new Map(manufacturers.map((m): [string, string] => [String(m._id), m.name]));
    const vendorName = new Map(vendors.map((v): [string, string] => [String(v._id), v.company]));
    const vendorOfPurchase = new Map(purchases.map((p): [string, string | undefined] => [String(p._id), vendorName.get(String(p.vendorId))]));

    const rows: ClaimBonusRow[] = [];
    for (const [key, quantity] of net) {
      const { saleId, productId, batchId } = splitBonusKey(key);
      const sale = saleOf.get(key)!;
      const product = productOf.get(productId);
      const batch = batchOf.get(batchId);
      const manufacturerId = product?.manufacturerId ? String(product.manufacturerId) : undefined;
      const cp = batch?.purchasePrice;
      const tp = batch?.sellingPrice ?? product?.tp;
      const vendor = batch?.purchaseId ? vendorOfPurchase.get(batch.purchaseId) : undefined;
      const claimNumber = claimOf.get(key);
      rows.push({
        key,
        saleId,
        invoiceNumber: sale.invoiceNumber,
        saleDate: new Date(sale.saleDate).toISOString(),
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
        quantity,
        ...(withValues
          ? {
              cp,
              tp,
              valueCp: cp === undefined ? undefined : round2(cp * quantity),
              valueTp: tp === undefined ? undefined : round2(tp * quantity),
            }
          : {}),
        vendors: vendor ? [vendor] : [],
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
      (r) => (!q.manufacturerId || r.manufacturerId === q.manufacturerId) && (!q.productId || r.productId === q.productId) && (status === 'all' || (status === 'claimed') === r.claimed),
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
    const already = rows.filter((r) => r.claimed);
    if (already.length > 0) throw new BadRequestException(`Already claimed: invoice ${[...new Set(already.map((r) => r.invoiceNumber))].join(', ')}`);

    const byManufacturer = new Map<string, ClaimBonusRow[]>();
    for (const r of rows) byManufacturer.set(r.manufacturerId ?? '', [...(byManufacturer.get(r.manufacturerId ?? '') ?? []), r]);

    const claims: BonusClaimCreated['claims'] = [];
    for (const group of byManufacturer.values()) {
      const claimNumber = await this.sequence.next(tenantId, null, 'bonus_claim');
      await this.claimModel.create({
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
      });
      claims.push({ claimNumber, manufacturerName: group[0].manufacturerName, quantity: group.reduce((n, r) => n + r.quantity, 0) });
    }
    return { claims };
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
