import { Injectable } from '@nestjs/common';
import { dayEnd, dayStart, karachiDayOf } from '../../common/time/karachi-time';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Sale, SaleDocument } from '../sales/schemas/sale.schema';
import { Batch, BatchDocument } from '../inventory/schemas/batch.schema';
import { StockMovement, StockMovementDocument } from '../inventory/schemas/stock-movement.schema';
import { SaleReturn, SaleReturnDocument } from '../accounting/schemas/sale-return.schema';
import { Product, ProductDocument } from '../products/schemas/product.schema';
import { BatchesService } from '../inventory/batches.service';
import { SaleStatus, StockMovementType } from '@medicore/shared-types';
import { NOT_PENDING } from '../sales/not-pending';
import type {
  SalesReport,
  InventoryReport,
  InventoryReportMovementPoint,
} from '@medicore/shared-types';

function resolveDateRange(
  startDateStr?: string,
  endDateStr?: string,
): { startDate: Date; endDate: Date } {
  const endDate = endDateStr ? dayEnd(endDateStr) : new Date();
  const startDate = startDateStr
    ? dayStart(startDateStr)
    : new Date(endDate.getTime() - 30 * 24 * 60 * 60 * 1000);
  return { startDate, endDate };
}

/**
 * Pure read/aggregation layer — computes reports from existing source-of-
 * truth collections (Sale, Batch, StockMovement, Product) on every request.
 * Nothing here is stored; there is no "report" collection.
 */
@Injectable()
export class ReportsService {
  constructor(
    @InjectModel(Sale.name) private readonly saleModel: Model<SaleDocument>,
    @InjectModel(SaleReturn.name) private readonly saleReturnModel: Model<SaleReturnDocument>,
    @InjectModel(Batch.name) private readonly batchModel: Model<BatchDocument>,
    @InjectModel(StockMovement.name)
    private readonly stockMovementModel: Model<StockMovementDocument>,
    @InjectModel(Product.name) private readonly productModel: Model<ProductDocument>,
    private readonly batchesService: BatchesService,
  ) {}

  async getSalesReport(
    tenantId: string,
    branchId: string | null,
    startDateStr?: string,
    endDateStr?: string,
  ): Promise<SalesReport> {
    const { startDate, endDate } = resolveDateRange(startDateStr, endDateStr);
    const match: Record<string, unknown> = {
      tenantId: new Types.ObjectId(tenantId),
      deletedAt: null,
      ...NOT_PENDING,
      saleDate: { $gte: startDate, $lte: endDate },
    };
    if (branchId) match.branchId = new Types.ObjectId(branchId);

    const [revenueTrend, summaryAgg, topProducts, categoryBreakdown, paymentStatusBreakdown] =
      await Promise.all([
        this.saleModel.aggregate([
          { $match: match },
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m-%d', date: '$saleDate', timezone: '+05:00' } },
              revenue: { $sum: '$grandTotal' },
              transactions: { $sum: 1 },
            },
          },
          { $sort: { _id: 1 } },
        ]),
        this.saleModel.aggregate([
          { $match: match },
          {
            $group: {
              _id: null,
              totalRevenue: { $sum: '$grandTotal' },
              totalTransactions: { $sum: 1 },
              totalTaxCollected: { $sum: '$taxTotal' },
              totalDiscountGiven: { $sum: '$discountTotal' },
            },
          },
        ]),
        this.saleModel.aggregate([
          { $match: match },
          { $unwind: '$items' },
          {
            $group: {
              _id: '$items.productId',
              productName: { $first: '$items.productName' },
              revenue: { $sum: '$items.lineTotal' },
              quantity: { $sum: '$items.quantity' },
            },
          },
          { $sort: { revenue: -1 } },
          { $limit: 10 },
        ]),
        this.saleModel.aggregate([
          { $match: match },
          { $unwind: '$items' },
          {
            $lookup: {
              from: 'products',
              let: { pid: '$items.productId' },
              pipeline: [
                { $match: { $expr: { $eq: ['$_id', '$$pid'] }, tenantId: new Types.ObjectId(tenantId) } },
              ],
              as: 'product',
            },
          },
          { $unwind: { path: '$product', preserveNullAndEmptyArrays: true } },
          {
            $lookup: {
              from: 'categories',
              let: { cid: '$product.categoryId' },
              pipeline: [
                { $match: { $expr: { $eq: ['$_id', '$$cid'] }, tenantId: new Types.ObjectId(tenantId) } },
              ],
              as: 'category',
            },
          },
          { $unwind: { path: '$category', preserveNullAndEmptyArrays: true } },
          {
            $group: {
              _id: { $ifNull: ['$category.name', 'Uncategorized'] },
              revenue: { $sum: '$items.lineTotal' },
            },
          },
          { $sort: { revenue: -1 } },
        ]),
        this.saleModel.aggregate([
          { $match: match },
          { $group: { _id: '$paymentStatus', count: { $sum: 1 }, total: { $sum: '$grandTotal' } } },
        ]),
      ]);

    const summary = summaryAgg[0] ?? {
      totalRevenue: 0,
      totalTransactions: 0,
      totalTaxCollected: 0,
      totalDiscountGiven: 0,
    };

    // Net of returns: partial returns (booked on their own date) come off revenue, tax,
    // quantity, the daily trend and the product/category breakdowns. A voided invoice is
    // already excluded above, so its returns are left out too.
    const returnMatch: Record<string, unknown> = {
      tenantId: new Types.ObjectId(tenantId),
      deletedAt: null,
      kind: 'RETURN',
      returnDate: { $gte: startDate, $lte: endDate },
    };
    if (branchId) returnMatch.branchId = new Types.ObjectId(branchId);
    const returns = await this.saleReturnModel.find(returnMatch).lean();
    const voided = new Set(
      (
        await this.saleModel
          .find({ _id: { $in: returns.map((r) => r.saleId) }, deletedAt: { $ne: null } }, { _id: 1 })
          .lean()
      ).map((s) => String(s._id)),
    );
    const trendByDate = new Map<string, number>(revenueTrend.map((r) => [r._id as string, r.revenue as number]));
    const productById = new Map<string, any>(topProducts.map((p) => [p._id.toString(), p]));
    const categoryByName = new Map<string, number>(categoryBreakdown.map((c) => [c._id as string, c.revenue as number]));
    const returnedByProduct = new Map<string, { productName: string; revenue: number; quantity: number }>();
    for (const ret of returns) {
      if (voided.has(String(ret.saleId))) continue;
      const day = karachiDayOf(new Date(ret.returnDate));
      trendByDate.set(day, (trendByDate.get(day) ?? 0) - (ret.total ?? 0));
      summary.totalRevenue -= ret.total ?? 0;
      for (const item of ret.items) {
        for (const a of item.batchAllocations) {
          summary.totalTaxCollected -= ((a.total ?? 0) * (item.taxPercent ?? 0)) / (100 + (item.taxPercent ?? 0));
          const key = item.productId.toString();
          const cur = returnedByProduct.get(key) ?? { productName: item.productName, revenue: 0, quantity: 0 };
          cur.revenue += a.total ?? 0;
          cur.quantity += a.quantity;
          returnedByProduct.set(key, cur);
        }
      }
    }
    for (const [productId, r] of returnedByProduct) {
      const p = productById.get(productId);
      if (p) {
        p.revenue -= r.revenue;
        p.quantity -= r.quantity;
      }
    }
    if (returnedByProduct.size > 0) {
      const returnedProducts = await this.productModel
        .find({ _id: { $in: [...returnedByProduct.keys()] } }, { categoryId: 1 })
        .populate('categoryId', 'name')
        .lean();
      for (const prod of returnedProducts) {
        const name = (prod.categoryId as any)?.name ?? 'Uncategorized';
        categoryByName.set(name, (categoryByName.get(name) ?? 0) - (returnedByProduct.get(String(prod._id))?.revenue ?? 0));
      }
    }
    topProducts.sort((a, b) => b.revenue - a.revenue);
    revenueTrend.splice(0, revenueTrend.length, ...[...trendByDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, revenue]) => ({ _id: date, revenue, transactions: revenueTrend.find((r) => r._id === date)?.transactions ?? 0 })));
    categoryBreakdown.splice(0, categoryBreakdown.length, ...[...categoryByName.entries()].map(([name, revenue]) => ({ _id: name, revenue })).sort((a, b) => b.revenue - a.revenue));
    const averageOrderValue =
      summary.totalTransactions > 0 ? summary.totalRevenue / summary.totalTransactions : 0;

    return {
      summary: {
        totalRevenue: summary.totalRevenue,
        totalTransactions: summary.totalTransactions,
        averageOrderValue,
        totalTaxCollected: summary.totalTaxCollected,
        totalDiscountGiven: summary.totalDiscountGiven,
      },
      revenueTrend: revenueTrend.map((r) => ({
        date: r._id,
        revenue: r.revenue,
        transactions: r.transactions,
      })),
      topProducts: topProducts.map((p) => ({
        productId: p._id.toString(),
        productName: p.productName,
        revenue: p.revenue,
        quantity: p.quantity,
      })),
      categoryBreakdown: categoryBreakdown.map((c) => ({
        categoryName: c._id,
        revenue: c.revenue,
      })),
      paymentStatusBreakdown: paymentStatusBreakdown.map((p) => ({
        paymentStatus: p._id,
        count: p.count,
        total: p.total,
      })),
    };
  }

  async getInventoryReport(
    tenantId: string,
    branchId: string | null,
    search?: string,
    startDateStr?: string,
    endDateStr?: string,
  ): Promise<InventoryReport> {
    const batchMatch: Record<string, unknown> = {
      tenantId: new Types.ObjectId(tenantId),
      deletedAt: null,
    };
    if (branchId) batchMatch.branchId = new Types.ObjectId(branchId);

    const { startDate, endDate } = resolveDateRange(startDateStr, endDateStr);
    const movementMatch: Record<string, unknown> = {
      tenantId: new Types.ObjectId(tenantId),
      deletedAt: null,
      createdAt: { $gte: startDate, $lte: endDate },
    };
    if (branchId) movementMatch.branchId = new Types.ObjectId(branchId);

    // Units on hand by months to expiry (Expired, 0-1, 1-3, 3-6, 6-12, 12+), from today's batches.
    const monthsAhead = (n: number) => {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setMonth(d.getMonth() + n);
      return d;
    };
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const edges = [today, monthsAhead(1), monthsAhead(3), monthsAhead(6), monthsAhead(12)];

    // The queries do not depend on each other, so they run together instead of one round-trip after another.
    const [items, valueAgg, products, movementAgg, runwayAgg, pendingOrders] = await Promise.all([
      // Reuse the existing rollup — never re-derive per-product stock totals here.
      this.batchesService.listRollup(tenantId, branchId, search),
      this.batchModel.aggregate([
        { $match: batchMatch },
        {
          $group: {
            _id: null,
            totalCostValue: { $sum: { $multiply: ['$quantity', '$purchasePrice'] } },
            totalRetailValue: {
              $sum: { $multiply: ['$quantity', { $ifNull: ['$sellingPrice', 0] }] },
            },
          },
        },
      ]),
      this.productModel
        .find({ tenantId: new Types.ObjectId(tenantId) }, { _id: 1, categoryId: 1 })
        .populate('categoryId', 'name'),
      this.stockMovementModel.aggregate<{
        _id: { date: string; type: StockMovementType };
        quantity: number;
      }>([
        { $match: movementMatch },
        {
          $group: {
            _id: {
              date: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: '+05:00' } },
              type: '$type',
            },
            quantity: { $sum: '$quantity' },
          },
        },
        { $sort: { '_id.date': 1 } },
      ]),
      this.batchModel.aggregate<{ _id: Date | string; quantity: number }>([
        { $match: { ...batchMatch, quantity: { $gt: 0 } } },
        {
          $bucket: {
            groupBy: '$expiryDate',
            boundaries: [new Date(0), ...edges, new Date('2200-01-01')],
            default: 'none',
            output: { quantity: { $sum: '$quantity' } },
          },
        },
      ]),
      // Orders still awaiting processing have taken their stock out but are not sales yet: it still counts as ours,
      // exactly as in the Profit & Loss statement and the ledger.
      this.saleModel
        .find({ ...batchMatch, status: SaleStatus.PENDING })
        .select('items')
        .lean(),
    ]);

    const categoryByProduct = new Map<string, string>(
      products.map((p) => {
        const obj = p.toObject() as any;
        return [obj._id.toString(), obj.categoryId?.name ?? 'Uncategorized'];
      }),
    );
    const quantityByCategory = new Map<string, number>();
    for (const item of items) {
      const categoryName = categoryByProduct.get(item.productId) ?? 'Uncategorized';
      quantityByCategory.set(
        categoryName,
        (quantityByCategory.get(categoryName) ?? 0) + item.totalQuantity,
      );
    }

    const movementByDate = new Map<string, InventoryReportMovementPoint>();
    for (const m of movementAgg) {
      const date = m._id.date;
      const point = movementByDate.get(date) ?? { date, purchaseIn: 0, saleOut: 0, adjustment: 0 };
      if (m._id.type === StockMovementType.PURCHASE_IN) point.purchaseIn += m.quantity;
      else if (m._id.type === StockMovementType.SALE_OUT) point.saleOut += m.quantity;
      else point.adjustment += m.quantity;
      movementByDate.set(date, point);
    }

    const valueSummary = valueAgg[0] ?? { totalCostValue: 0, totalRetailValue: 0 };

    const runwayLabels = ['Expired', '0 to 1 mo', '1 to 3', '3 to 6', '6 to 12', '12+'];
    const bucketStarts = [new Date(0), ...edges];
    const expiryRunway = runwayLabels.map((label, i) => ({
      label,
      quantity: runwayAgg.find((b) => b._id instanceof Date && (b._id as Date).getTime() === bucketStarts[i].getTime())?.quantity ?? 0,
    }));

    const heldByBatch = new Map<string, number>();
    for (const order of pendingOrders) {
      for (const item of order.items) {
        for (const a of [...(item.batchAllocations ?? []), ...(item.bonusAllocations ?? [])]) {
          heldByBatch.set(String(a.batchId), (heldByBatch.get(String(a.batchId)) ?? 0) + a.quantity);
        }
      }
    }
    let heldCost = 0;
    let heldRetail = 0;
    if (heldByBatch.size > 0) {
      const heldBatches = await this.batchModel.find({ _id: { $in: [...heldByBatch.keys()] } }).select('purchasePrice sellingPrice').lean();
      for (const b of heldBatches) {
        const qty = heldByBatch.get(String(b._id)) ?? 0;
        heldCost += qty * (b.purchasePrice ?? 0);
        heldRetail += qty * (b.sellingPrice ?? 0);
      }
    }

    return {
      summary: {
        totalItems: items.length,
        totalCostValue: valueSummary.totalCostValue + heldCost,
        totalRetailValue: valueSummary.totalRetailValue + heldRetail,
        lowStockCount: items.filter((i) => i.isLowStock).length,
        outOfStockCount: items.filter((i) => i.totalQuantity === 0).length,
      },
      items,
      expiryRunway,
      categoryBreakdown: Array.from(quantityByCategory.entries()).map(
        ([categoryName, totalQuantity]) => ({
          categoryName,
          totalQuantity,
        }),
      ),
      movementTrend: Array.from(movementByDate.values()).sort((a, b) =>
        a.date.localeCompare(b.date),
      ),
    };
  }
}
