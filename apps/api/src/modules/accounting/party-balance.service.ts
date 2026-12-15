import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { Account, AccountDocument } from './schemas/account.schema';
import { JournalEntry, JournalEntryDocument, LEDGER_VISIBLE_STATUSES } from './schemas/journal-entry.schema';
import { JournalEntryStatus } from '@medicore/shared-types';
import { roundMoney } from '../../common/money/whole-amount';

/**
 * Small, focused ledger-balance lookup, exported separately from the
 * heavier LedgerReportsService so modules like Customers can depend on
 * just this without pulling in the whole Accounting controller surface.
 * This is the ONLY place a customer/vendor "outstanding balance" should be
 * computed from — never `Customer.totalDue` (deprecated, unused here).
 */
@Injectable()
export class PartyBalanceService {
  constructor(
    @InjectModel(Account.name) private readonly accountModel: Model<AccountDocument>,
    @InjectModel(JournalEntry.name) private readonly journalEntryModel: Model<JournalEntryDocument>,
  ) {}

  /** Positive = customer owes us (AR is asset/debit-normal: debit − credit). */
  async getCustomerBalance(tenantId: string, customerId: string): Promise<number> {
    return this.getPartyAccountBalance(
      tenantId,
      'ACCOUNTS_RECEIVABLE',
      customerId,
      'debitMinusCredit',
    );
  }

  /**
   * What the customer owed (never below 0) just before a sale was made: the ledger entries created before `before`, leaving
   * out the sale's own (`excludeSourceId`: its postings and any reversal of an edit). For invoices saved before the balance
   * was recorded on them.
   */
  async getCustomerBalanceBefore(tenantId: string, customerId: string, before: Date, excludeSourceId: string): Promise<number> {
    const account = await this.accountModel.findOne({ tenantId: new Types.ObjectId(tenantId), systemKey: 'ACCOUNTS_RECEIVABLE' });
    if (!account) return 0;
    const [result] = await this.journalEntryModel.aggregate<{ debit: number; credit: number }>([
      {
        $match: {
          tenantId: new Types.ObjectId(tenantId),
          status: { $in: LEDGER_VISIBLE_STATUSES },
          deletedAt: null,
          createdAt: { $lt: before },
          sourceId: { $ne: excludeSourceId },
        },
      },
      { $unwind: '$lines' },
      { $match: { 'lines.accountId': account.id, 'lines.partyId': customerId } },
      { $group: { _id: null, debit: { $sum: '$lines.debit' }, credit: { $sum: '$lines.credit' } } },
    ]);
    return result ? Math.max(roundMoney(result.debit - result.credit), 0) : 0;
  }

  /** Positive = customer has unapplied credit/advance available. */
  async getCustomerAdvanceBalance(
    tenantId: string,
    customerId: string,
    session?: ClientSession,
  ): Promise<number> {
    return this.getPartyAccountBalance(
      tenantId,
      'CUSTOMER_ADVANCES',
      customerId,
      'creditMinusDebit',
      session,
    );
  }

  /** Positive = we owe the vendor (AP is liability/credit-normal: credit − debit). */
  async getVendorBalance(tenantId: string, vendorId: string): Promise<number> {
    return this.getPartyAccountBalance(tenantId, 'ACCOUNTS_PAYABLE', vendorId, 'creditMinusDebit');
  }

  /** Positive = we have an unapplied prepayment sitting with this vendor. */
  async getVendorAdvanceBalance(tenantId: string, vendorId: string, session?: ClientSession): Promise<number> {
    return this.getPartyAccountBalance(tenantId, 'VENDOR_ADVANCES', vendorId, 'debitMinusCredit', session);
  }

  /**
   * One-query balance lookup for every customer at once (keyed by customerId),
   * for list views where a per-row ledger aggregation would be N+1.
   */
  async getAllCustomerBalances(tenantId: string, asOf?: Date): Promise<Record<string, number>> {
    return this.getAllPartyAccountBalances(tenantId, 'ACCOUNTS_RECEIVABLE', 'debitMinusCredit', asOf);
  }

  /** Same as {@link getAllCustomerBalances}, for vendors against Accounts Payable. */
  async getAllVendorBalances(tenantId: string, asOf?: Date): Promise<Record<string, number>> {
    return this.getAllPartyAccountBalances(tenantId, 'ACCOUNTS_PAYABLE', 'creditMinusDebit', asOf);
  }

  private async getAllPartyAccountBalances(
    tenantId: string,
    systemKey: string,
    direction: 'debitMinusCredit' | 'creditMinusDebit',
    /** Only entries dated up to this moment count (the balance as of that day); omitted means everything. */
    asOf?: Date,
  ): Promise<Record<string, number>> {
    const account = await this.accountModel.findOne({
      tenantId: new Types.ObjectId(tenantId),
      systemKey,
    });
    if (!account) return {};

    const results = await this.journalEntryModel.aggregate<{
      _id: string;
      debit: number;
      credit: number;
    }>([
      {
        $match: {
          tenantId: new Types.ObjectId(tenantId),
          status: { $in: LEDGER_VISIBLE_STATUSES },
          deletedAt: null,
          ...(asOf ? { entryDate: { $lte: asOf } } : {}),
        },
      },
      // Same filter before the unwind, so the {tenantId, lines.accountId, entryDate} index narrows the entries first.
      { $match: { 'lines.accountId': account.id } },
      { $unwind: '$lines' },
      { $match: { 'lines.accountId': account.id, 'lines.partyId': { $ne: null } } },
      {
        $group: {
          _id: '$lines.partyId',
          debit: { $sum: '$lines.debit' },
          credit: { $sum: '$lines.credit' },
        },
      },
    ]);

    const balances: Record<string, number> = {};
    for (const r of results) {
      balances[r._id] =
        direction === 'debitMinusCredit' ? roundMoney(r.debit - r.credit) : roundMoney(r.credit - r.debit);
    }
    return balances;
  }

  private async getPartyAccountBalance(
    tenantId: string,
    systemKey: string,
    partyId: string,
    direction: 'debitMinusCredit' | 'creditMinusDebit',
    session?: ClientSession,
  ): Promise<number> {
    const account = await this.accountModel
      .findOne({
        tenantId: new Types.ObjectId(tenantId),
        systemKey,
      })
      .session(session ?? null);
    if (!account) return 0;

    const [result] = await this.journalEntryModel.aggregate<{ debit: number; credit: number }>([
      {
        $match: {
          tenantId: new Types.ObjectId(tenantId),
          status: { $in: LEDGER_VISIBLE_STATUSES },
          deletedAt: null,
        },
      },
      { $unwind: '$lines' },
      { $match: { 'lines.accountId': account.id, 'lines.partyId': partyId } },
      { $group: { _id: null, debit: { $sum: '$lines.debit' }, credit: { $sum: '$lines.credit' } } },
    ]).session(session ?? null);

    if (!result) return 0;
    return direction === 'debitMinusCredit'
      ? roundMoney(result.debit - result.credit)
      : roundMoney(result.credit - result.debit);
  }
}
