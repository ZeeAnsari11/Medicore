import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { StockMovementType } from '@medicore/shared-types';
import type { DeliveryChallan as DeliveryChallanType } from '@medicore/shared-types';
import { DeliveryChallan, DeliveryChallanDocument } from './schemas/delivery-challan.schema';
import { Batch, BatchDocument } from '../inventory/schemas/batch.schema';
import { StockMovement, StockMovementDocument } from '../inventory/schemas/stock-movement.schema';
import { Customer, CustomerDocument } from '../customers/schemas/customer.schema';
import { Branch, BranchDocument } from '../branches/schemas/branch.schema';
import { BranchScopedRepository } from '../../common/database/branch-scoped.repository';
import { SequenceService } from '../../common/sequence/sequence.service';
import { SalesService } from './sales.service';
import { allocationsOf } from './bonus';
import type { OrderBooker } from './order-bookers.service';
import type { CreateDeliveryChallanDto, ListDeliveryChallansQueryDto } from './dto/delivery-challan.dto';
import { customerLabel } from '../../common/utils/customer-label';

/**
 * Delivery challans: goods handed to a customer before a sale is placed. The stock leaves now (same planning and
 * allocation as a sale); no amount, payment or ledger entry is made. A later sale for the customer takes the lines over
 * without taking the stock again (see SalesService.createSale).
 */
@Injectable()
export class DeliveryChallansService extends BranchScopedRepository<DeliveryChallanDocument> {
  constructor(
    @InjectModel(DeliveryChallan.name) private readonly challanModel: Model<DeliveryChallanDocument>,
    @InjectModel(Batch.name) private readonly batchModel: Model<BatchDocument>,
    @InjectModel(StockMovement.name) private readonly stockMovementModel: Model<StockMovementDocument>,
    @InjectModel(Customer.name) private readonly customerModel: Model<CustomerDocument>,
    @InjectModel(Branch.name) private readonly branchModel: Model<BranchDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly sequenceService: SequenceService,
    private readonly salesService: SalesService,
  ) {
    super(challanModel);
  }

  async createChallan(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: CreateDeliveryChallanDto,
    orderBooker: OrderBooker,
    isAdmin: boolean,
  ): Promise<DeliveryChallanType> {
    const session = await this.connection.startSession();
    try {
      let createdId = '';
      await session.withTransaction(async () => {
        const branch = await this.branchModel.findOne({ _id: new Types.ObjectId(branchId), tenantId: new Types.ObjectId(tenantId) }).session(session);
        if (!branch) throw new NotFoundException('Branch not found');
        const customer = await this.customerModel
          .findOne({ _id: dto.customerId, tenantId: new Types.ObjectId(tenantId), branchId: new Types.ObjectId(branchId), deletedAt: null })
          .session(session);
        if (!customer) throw new NotFoundException('Customer not found');

        const planned = await this.salesService.planItems(tenantId, branchId, dto.items, session, isAdmin);
        await this.salesService.applyPlan(tenantId, branchId, userId, planned, session);

        const seq = await this.sequenceService.next(tenantId, branchId, 'delivery_challan', session);
        const [created] = await this.challanModel.create(
          [
            {
              tenantId: new Types.ObjectId(tenantId),
              branchId: new Types.ObjectId(branchId),
              customerId: dto.customerId,
              challanNumber: `DC-${branch.code}-${String(seq).padStart(6, '0')}`,
              status: 'OPEN',
              items: planned.map((l) => this.salesService.storedItem(l)),
              total: planned.reduce((sum, l) => sum + l.lineTotal, 0),
              notes: dto.notes?.trim() || undefined,
              createdBy: new Types.ObjectId(userId),
              orderBookerId: new Types.ObjectId(orderBooker.id),
              orderBookerName: orderBooker.name,
            },
          ],
          { session },
        );
        createdId = created.id;
      });
      const doc = await this.challanModel.findById(createdId).populate('customerId', 'name territory');
      return this.toResponse(doc!);
    } finally {
      await session.endSession();
    }
  }

  async list(tenantId: string, branchId: string | null, query: ListDeliveryChallansQueryDto, ownerId: string | null): Promise<DeliveryChallanType[]> {
    const filter = this.withTenantAndBranch(tenantId, branchId, { deletedAt: null }) as Record<string, unknown>;
    if (query.customerId) filter.customerId = query.customerId;
    if (query.status && query.status !== 'ALL') filter.status = query.status;
    if (ownerId) filter.orderBookerId = new Types.ObjectId(ownerId);
    const search = query.search?.trim();
    if (search) filter.challanNumber = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    const docs = await this.challanModel.find(filter).sort({ createdAt: -1 }).limit(500).populate('customerId', 'name territory');
    return docs.map((d) => this.toResponse(d));
  }

  async findOne(tenantId: string, branchId: string | null, id: string, ownerId: string | null): Promise<DeliveryChallanType> {
    const doc = await this.challanModel
      .findOne(
        this.withTenantAndBranch(tenantId, branchId, {
          _id: id,
          deletedAt: null,
          ...(ownerId ? { orderBookerId: new Types.ObjectId(ownerId) } : {}),
        }),
      )
      .populate('customerId', 'name territory');
    if (!doc) throw new NotFoundException('Delivery challan not found');
    return this.toResponse(doc);
  }

  /** The customer's OPEN challans, whoever booked them: the next sale for the customer picks them all up. */
  async openForCustomer(tenantId: string, branchId: string | null, customerId: string): Promise<DeliveryChallanType[]> {
    const docs = await this.challanModel
      .find(this.withTenantAndBranch(tenantId, branchId, { customerId, status: 'OPEN', deletedAt: null }))
      .sort({ challanDate: 1, createdAt: 1 })
      .populate('customerId', 'name territory');
    return docs.map((d) => this.toResponse(d));
  }

  /** Cancels an OPEN challan: the stock goes back to the exact batches it was taken from. */
  async cancel(tenantId: string, branchId: string | null, userId: string, id: string, ownerId: string | null): Promise<DeliveryChallanType> {
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const challan = await this.challanModel
          .findOne(
            this.withTenantAndBranch(tenantId, branchId, {
              _id: id,
              deletedAt: null,
              ...(ownerId ? { orderBookerId: new Types.ObjectId(ownerId) } : {}),
            }),
          )
          .session(session);
        if (!challan) throw new NotFoundException('Delivery challan not found');
        if (challan.status !== 'OPEN') throw new BadRequestException(`This delivery challan is already ${challan.status.toLowerCase()}`);
        // The status moves first, so a sale taking the challan at the same moment write-conflicts instead of using it twice.
        const claimed = await this.challanModel.updateOne({ _id: challan._id, status: 'OPEN' }, { $set: { status: 'CANCELLED' } }, { session });
        if (claimed.modifiedCount !== 1) throw new ConflictException('This delivery challan was just used. Refresh and try again.');
        for (const item of challan.items) {
          for (const allocation of allocationsOf(item)) {
            await this.batchModel.updateOne({ _id: allocation.batchId }, { $inc: { quantity: allocation.quantity } }, { session });
            await this.stockMovementModel.create(
              [
                {
                  tenantId: challan.tenantId,
                  branchId: challan.branchId,
                  productId: item.productId,
                  batchId: allocation.batchId,
                  type: StockMovementType.ADJUSTMENT_ADD,
                  quantity: allocation.quantity,
                  reason: `Delivery challan ${challan.challanNumber} cancelled`,
                  referenceType: 'SALE',
                  referenceId: challan._id,
                  performedBy: new Types.ObjectId(userId),
                },
              ],
              { session },
            );
          }
        }
      });
    } finally {
      await session.endSession();
    }
    return this.findOne(tenantId, branchId, id, ownerId);
  }

  private toResponse(doc: DeliveryChallanDocument): DeliveryChallanType {
    const obj = doc.toObject() as any;
    const customer = obj.customerId && typeof obj.customerId === 'object' ? obj.customerId : null;
    const iso = (d: Date) => new Date(d).toISOString();
    const batches = (list: any[] = []) =>
      list.map((a) => ({ batchId: a.batchId, batchNumber: a.batchNumber, expiryDate: iso(a.expiryDate), quantity: a.quantity }));
    return {
      id: obj._id.toString(),
      tenantId: obj.tenantId.toString(),
      branchId: obj.branchId.toString(),
      challanNumber: obj.challanNumber,
      customerId: customer ? String(customer._id) : String(obj.customerId),
      customerName: customer ? customerLabel(customer.name, customer.territory) : undefined,
      status: obj.status,
      items: obj.items.map((item: any) => ({
        productId: item.productId.toString(),
        productName: item.productName,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        discountPercent: item.discountPercent,
        taxPercent: item.taxPercent,
        lineTotal: item.lineTotal,
        allocationMode: item.allocationMode,
        batchAllocations: batches(item.batchAllocations),
        bonusQuantity: item.bonusQuantity ?? 0,
        bonusAllocations: batches(item.bonusAllocations),
      })),
      total: obj.total,
      notes: obj.notes,
      orderBookerId: obj.orderBookerId.toString(),
      orderBookerName: obj.orderBookerName,
      saleId: obj.saleId,
      challanDate: iso(obj.challanDate),
      createdAt: obj.createdAt,
      updatedAt: obj.updatedAt,
    };
  }
}
