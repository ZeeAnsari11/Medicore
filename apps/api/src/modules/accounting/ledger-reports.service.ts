import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Account, AccountDocument } from './schemas/account.schema';
import { JournalEntry, JournalEntryDocument, LEDGER_VISIBLE_STATUSES } from './schemas/journal-entry.schema';
import { AccountType, JournalEntryStatus } from '@medicore/shared-types';
import type {
  ProfitLossResponse,
  BalanceSheetResponse,
  AccountingOverviewResponse,
  CashFlowResponse,
} from '@medicore/shared-types';
import { buildCashFlow } from './cash-flow';
import { roundMoney } from '../../common/money/whole-amount';

@Injectable()
export class LedgerReportsService {
  constructor(
    @InjectModel(Account.name) private readonly accountModel: Model<AccountDocument>,
    @InjectModel(JournalEntry.name) private readonly journalEntryModel: Model<JournalEntryDocument>,
  ) {}

  async getProfitLoss(
    tenantId: string,
    branchId: string | null,
    startDate?: string,
    endDate?: string,
  ): Promise<ProfitLossResponse> {
    const match: Record<string, unknown> = {
      tenantId: new Types.ObjectId(tenantId),
      status: { $in: LEDGER_VISIBLE_STATUSES },
      deletedAt: null,
    };
    if (branchId) match.branchId = new Types.ObjectId(branchId);
    if (startDate || endDate) {
      const entryDate: Record<string, Date> = {};
      if (startDate) entryDate.$gte = new Date(startDate);
      if (endDate) {
        // A bare yyyy-mm-dd means the whole day.
        const to = new Date(endDate);
        if (endDate.length <= 10) to.setUTCHours(23, 59, 59, 999);
        entryDate.$lte = to;
      }
      match.entryDate = entryDate;
    }

    const totals = await this.journalEntryModel.aggregate<{
      _id: string;
      debit: number;
      credit: number;
    }>([
      { $match: match },
      { $unwind: '$lines' },
      {
        $group: {
          _id: '$lines.accountId',
          debit: { $sum: '$lines.debit' },
          credit: { $sum: '$lines.credit' },
        },
      },
    ]);

    const accounts = await this.accountModel.find({ tenantId: new Types.ObjectId(tenantId) });
    const accountById = new Map(accounts.map((a) => [a.id, a]));

    const revenue: ProfitLossResponse['revenue'] = [];
    const expenses: ProfitLossResponse['expenses'] = [];
    let totalRevenue = 0;
    let totalExpenses = 0;

    for (const t of totals) {
      const account = accountById.get(t._id);
      if (!account) continue;
      if (account.type === AccountType.REVENUE) {
        const amount = roundMoney(t.credit - t.debit);
        if (amount === 0) continue;
        revenue.push({ accountId: account.id, accountName: account.name, amount });
        totalRevenue += amount;
      } else if (account.type === AccountType.EXPENSE) {
        const amount = roundMoney(t.debit - t.credit);
        if (amount === 0) continue;
        expenses.push({ accountId: account.id, accountName: account.name, amount });
        totalExpenses += amount;
      }
    }

    return {
      revenue,
      totalRevenue: roundMoney(totalRevenue),
      expenses,
      totalExpenses: roundMoney(totalExpenses),
      netIncome: roundMoney(totalRevenue - totalExpenses),
    };
  }

  async getBalanceSheet(
    tenantId: string,
    branchId: string | null,
    asOfDate?: string,
  ): Promise<BalanceSheetResponse> {
    const match: Record<string, unknown> = {
      tenantId: new Types.ObjectId(tenantId),
      status: { $in: LEDGER_VISIBLE_STATUSES },
      deletedAt: null,
    };
    if (branchId) match.branchId = new Types.ObjectId(branchId);
    if (asOfDate) {
      // A bare yyyy-mm-dd means the whole day, so entries made today are included in "as of today".
      const to = new Date(asOfDate);
      if (asOfDate.length <= 10) to.setUTCHours(23, 59, 59, 999);
      match.entryDate = { $lte: to };
    }

    const totals = await this.journalEntryModel.aggregate<{
      _id: string;
      debit: number;
      credit: number;
    }>([
      { $match: match },
      { $unwind: '$lines' },
      {
        $group: {
          _id: '$lines.accountId',
          debit: { $sum: '$lines.debit' },
          credit: { $sum: '$lines.credit' },
        },
      },
    ]);

    const accounts = await this.accountModel.find({ tenantId: new Types.ObjectId(tenantId) });
    const accountById = new Map(accounts.map((a) => [a.id, a]));

    const assets: BalanceSheetResponse['assets'] = [];
    const liabilities: BalanceSheetResponse['liabilities'] = [];
    const equity: BalanceSheetResponse['equity'] = [];
    let totalAssets = 0;
    let totalLiabilities = 0;
    let totalEquity = 0;
    let netIncome = 0;

    for (const t of totals) {
      const account = accountById.get(t._id);
      if (!account) continue;
      if (account.type === AccountType.ASSET) {
        const amount = roundMoney(t.debit - t.credit);
        if (amount === 0) continue;
        assets.push({ accountId: account.id, accountCode: account.code, accountName: account.name, amount });
        totalAssets += amount;
      } else if (account.type === AccountType.LIABILITY) {
        const amount = roundMoney(t.credit - t.debit);
        if (amount === 0) continue;
        liabilities.push({ accountId: account.id, accountCode: account.code, accountName: account.name, amount });
        totalLiabilities += amount;
      } else if (account.type === AccountType.EQUITY) {
        const amount = roundMoney(t.credit - t.debit);
        if (amount === 0) continue;
        equity.push({ accountId: account.id, accountCode: account.code, accountName: account.name, amount });
        totalEquity += amount;
      } else if (account.type === AccountType.REVENUE) {
        netIncome += t.credit - t.debit;
      } else if (account.type === AccountType.EXPENSE) {
        netIncome -= t.debit - t.credit;
      }
    }
    netIncome = roundMoney(netIncome);

    const isBalanced = Math.abs(totalAssets - (totalLiabilities + totalEquity + netIncome)) < 0.01;

    return {
      assets,
      totalAssets: roundMoney(totalAssets),
      liabilities,
      totalLiabilities: roundMoney(totalLiabilities),
      equity,
      totalEquity: roundMoney(totalEquity),
      netIncome,
      isBalanced,
    };
  }

  /**
   * Cash and Bank movement in a date range, grouped into operating / investing / financing by the kind of entry
   * that moved it. Opening cash is everything before `startDate` (all time when no start is given).
   */
  async getCashFlow(
    tenantId: string,
    branchId: string | null,
    startDate?: string,
    endDate?: string,
  ): Promise<CashFlowResponse> {
    const accounts = await this.accountModel.find({
      tenantId: new Types.ObjectId(tenantId),
      systemKey: { $in: ['CASH', 'BANK'] },
    });
    const cashIds = accounts.map((a) => a.id);
    const from = startDate ? new Date(startDate) : undefined;
    const to = endDate ? new Date(endDate) : undefined;
    // A bare yyyy-mm-dd means the whole day.
    if (to && endDate!.length <= 10) to.setUTCHours(23, 59, 59, 999);

    const match: Record<string, unknown> = {
      tenantId: new Types.ObjectId(tenantId),
      status: { $in: LEDGER_VISIBLE_STATUSES },
      deletedAt: null,
      'lines.accountId': { $in: cashIds },
    };
    if (branchId) match.branchId = new Types.ObjectId(branchId);
    if (to) match.entryDate = { $lte: to };

    const groups = cashIds.length
      ? await this.journalEntryModel.aggregate<{
          _id: { sourceType: string; before: boolean };
          debit: number;
          credit: number;
        }>([
          { $match: match },
          { $unwind: '$lines' },
          { $match: { 'lines.accountId': { $in: cashIds } } },
          {
            $group: {
              _id: {
                sourceType: '$sourceType',
                before: from ? { $lt: ['$entryDate', from] } : { $literal: false },
              },
              debit: { $sum: '$lines.debit' },
              credit: { $sum: '$lines.credit' },
            },
          },
        ])
      : [];

    return buildCashFlow(groups.map((g) => ({ sourceType: g._id.sourceType, before: g._id.before, debit: g.debit, credit: g.credit })));
  }

  async getOverview(
    tenantId: string,
    branchId: string | null,
    startDate?: string,
    endDate?: string,
  ): Promise<AccountingOverviewResponse> {
    // No dates: running balances to date. With dates: what moved within the range.
    const to = endDate ? new Date(endDate) : undefined;
    // A bare yyyy-mm-dd means the whole day.
    if (to && endDate!.length <= 10) to.setUTCHours(23, 59, 59, 999);
    const accounts = await this.accountModel.find({
      tenantId: new Types.ObjectId(tenantId),
      systemKey: { $in: ['ACCOUNTS_RECEIVABLE', 'ACCOUNTS_PAYABLE', 'CASH', 'BANK'] },
    });
    const byKey = new Map(accounts.map((a) => [a.systemKey, a]));

    const balanceFor = async (
      accountId: string | undefined,
      direction: 'debitCredit' | 'creditDebit',
    ) => {
      if (!accountId) return 0;
      const match: Record<string, unknown> = {
        tenantId: new Types.ObjectId(tenantId),
        status: { $in: LEDGER_VISIBLE_STATUSES },
        deletedAt: null,
      };
      if (branchId) match.branchId = new Types.ObjectId(branchId);
      if (startDate || to) {
        match.entryDate = { ...(startDate && { $gte: new Date(startDate) }), ...(to && { $lte: to }) };
      }
      const [result] = await this.journalEntryModel.aggregate<{ debit: number; credit: number }>([
        { $match: match },
        { $unwind: '$lines' },
        { $match: { 'lines.accountId': accountId } },
        {
          $group: { _id: null, debit: { $sum: '$lines.debit' }, credit: { $sum: '$lines.credit' } },
        },
      ]);
      if (!result) return 0;
      return direction === 'debitCredit'
        ? roundMoney(result.debit - result.credit)
        : roundMoney(result.credit - result.debit);
    };

    const [totalReceivable, totalPayable, cashBalance, bankBalance] = await Promise.all([
      balanceFor(byKey.get('ACCOUNTS_RECEIVABLE')?.id, 'debitCredit'),
      balanceFor(byKey.get('ACCOUNTS_PAYABLE')?.id, 'creditDebit'),
      balanceFor(byKey.get('CASH')?.id, 'debitCredit'),
      balanceFor(byKey.get('BANK')?.id, 'debitCredit'),
    ]);

    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);
    const pl = await this.getProfitLoss(
      tenantId,
      branchId,
      startOfMonth.toISOString(),
      new Date().toISOString(),
    );

    const net = await this.getProfitLoss(tenantId, branchId, startDate, to?.toISOString());
    return {
      totalReceivable,
      totalPayable,
      cashAndBankBalance: roundMoney(cashBalance + bankBalance),
      netIncomeThisMonth: pl.netIncome,
      netIncome: net.netIncome,
    };
  }
}
