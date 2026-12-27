import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { JournalEntrySourceType } from '@medicore/shared-types';
import type { Loan as LoanResponse } from '@medicore/shared-types';
import { Loan, LoanDocument } from './schemas/loan.schema';
import { AccountingPostingService, PostLineInput } from './accounting-posting.service';
import { SequenceService } from '../../common/sequence/sequence.service';
import { explainUnexpected } from './unexpected-error';
import { CreateLoanDto, CreateLoanRepaymentDto, UpdateLoanDto } from './dto/loan.dto';
import { moneyAmount, roundMoney } from '../../common/money/whole-amount';

@Injectable()
export class LoansService {
  private readonly logger = new Logger(LoansService.name);

  constructor(
    @InjectModel(Loan.name) private readonly loanModel: Model<LoanDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly postingService: AccountingPostingService,
    private readonly sequenceService: SequenceService,
  ) {}

  async list(tenantId: string, branchId: string | null) {
    const filter: Record<string, unknown> = { tenantId: new Types.ObjectId(tenantId), deletedAt: null };
    if (branchId) filter.branchId = new Types.ObjectId(branchId);
    return this.loanModel.find(filter).sort({ loanDate: -1, createdAt: -1 });
  }

  /** Dr Cash/Bank, Cr Loans Payable. */
  async create(tenantId: string, branchId: string, userId: string, dto: CreateLoanDto): Promise<LoanDocument> {
    const session = await this.connection.startSession();
    try {
      let result!: LoanDocument;
      await session.withTransaction(async () => {
        const loanDate = dto.loanDate ? new Date(dto.loanDate) : new Date();
        const acc = await this.postingService.resolveSystemAccounts(tenantId, [dto.method, 'LOANS_PAYABLE'] as const, session);
        const funds = acc[dto.method];
        const payable = acc.LOANS_PAYABLE;
        const description = `Loan from ${dto.lender}`;
        const lines: PostLineInput[] = [
          { accountId: funds.id, debit: dto.principal, credit: 0, description },
          { accountId: payable.id, debit: 0, credit: dto.principal, description },
        ];
        const entry = await this.postingService.postJournalEntry({
          tenantId,
          branchId,
          entryDate: loanDate,
          sourceType: JournalEntrySourceType.LOAN,
          description,
          lines,
          createdBy: userId,
          session,
        });
        const [created] = await this.loanModel.create(
          [
            {
              tenantId: new Types.ObjectId(tenantId),
              branchId: new Types.ObjectId(branchId),
              loanSeq: await this.sequenceService.next(tenantId, null, 'loan', session),
              lender: dto.lender,
              principal: dto.principal,
              loanDate,
              method: dto.method,
              notes: dto.notes,
              journalEntryId: entry.id,
              createdBy: new Types.ObjectId(userId),
            },
          ],
          { session },
        );
        result = created;
      });
      return result;
    } catch (error) {
      return explainUnexpected(this.logger, 'Recording the loan', error);
    } finally {
      await session.endSession();
    }
  }

  /**
   * One repayment against a loan that is already loaded in `session`: posts Dr Loans Payable (principal) + Interest Expense,
   * Cr Cash/Bank (both), and records it on the loan. Shared by a single-loan repayment and a payment to a lender.
   */
  async applyRepayment(
    tenantId: string,
    loan: LoanDocument,
    userId: string,
    dto: { date?: string; principal: number; interest?: number; method: 'CASH' | 'BANK'; notes?: string; paymentId?: string },
    session: ClientSession,
  ) {
    const interest = dto.interest ?? 0;
    const outstanding = roundMoney(loan.principal - loan.repayments.reduce((n, r) => n + r.principal, 0));
    if (dto.principal > outstanding + 0.005) {
      throw new BadRequestException(`Only ${moneyAmount(outstanding)} of this loan is outstanding`);
    }
    const acc = await this.postingService.resolveSystemAccounts(tenantId, [dto.method, 'LOANS_PAYABLE', 'INTEREST_EXPENSE'] as const, session);
    const funds = acc[dto.method];
    const payable = acc.LOANS_PAYABLE;
    const interestAccount = acc.INTEREST_EXPENSE;
    const description = `Repayment of loan from ${loan.lender}`;
    const lines: PostLineInput[] = [];
    if (dto.principal > 0) lines.push({ accountId: payable.id, debit: dto.principal, credit: 0, description });
    if (interest > 0) lines.push({ accountId: interestAccount.id, debit: interest, credit: 0, description });
    lines.push({ accountId: funds.id, debit: 0, credit: roundMoney(dto.principal + interest), description });
    const date = dto.date ? new Date(dto.date) : new Date();
    const entry = await this.postingService.postJournalEntry({
      tenantId,
      branchId: String(loan.branchId),
      entryDate: date,
      sourceType: JournalEntrySourceType.LOAN_REPAYMENT,
      sourceId: loan.id,
      description,
      lines,
      createdBy: userId,
      session,
    });
    loan.repayments.push({
      id: undefined as never,
      date,
      principal: dto.principal,
      interest,
      method: dto.method,
      notes: dto.notes,
      journalEntryId: entry.id,
      paymentId: dto.paymentId,
    });
    await loan.save({ session });
  }

  /** Dr Loans Payable (principal) + Interest Expense, Cr Cash/Bank (both). */
  async repay(tenantId: string, loanId: string, userId: string, dto: CreateLoanRepaymentDto): Promise<LoanDocument> {
    const interest = dto.interest ?? 0;
    if (dto.principal + interest <= 0) throw new BadRequestException('Enter the principal or the interest paid');
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const loan = await this.loanModel
          .findOne({ _id: loanId, tenantId: new Types.ObjectId(tenantId), deletedAt: null })
          .session(session);
        if (!loan) throw new NotFoundException('Loan not found');
        await this.applyRepayment(tenantId, loan, userId, dto, session);
      });
    } catch (error) {
      return explainUnexpected(this.logger, 'Recording the repayment', error);
    } finally {
      await session.endSession();
    }
    const loan = await this.loanModel.findOne({ _id: loanId, tenantId: new Types.ObjectId(tenantId) });
    return loan!;
  }

  /**
   * Edits a loan in place: the record and its ledger entry take the new figures. The amount cannot go below what was already
   * repaid, and the lender cannot change once a repayment exists (the repayments belong to that lender).
   */
  async update(
    tenantId: string,
    branchId: string | null,
    id: string,
    dto: UpdateLoanDto,
    resolveLender: (branchId: string, name: string) => Promise<string>,
  ): Promise<LoanDocument> {
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const loan = await this.loanModel
          .findOne({
            _id: id,
            tenantId: new Types.ObjectId(tenantId),
            deletedAt: null,
            ...(branchId ? { branchId: new Types.ObjectId(branchId) } : {}),
          })
          .session(session);
        if (!loan) throw new NotFoundException('Loan not found');
        const repaid = roundMoney(loan.repayments.reduce((n, r) => n + r.principal, 0));
        const principal = dto.principal ?? loan.principal;
        if (principal < repaid - 0.005) {
          throw new BadRequestException(`${moneyAmount(repaid)} of this loan was already repaid, so the amount cannot be lower`);
        }
        let lender = loan.lender;
        if (dto.lender !== undefined) {
          const next = await resolveLender(String(loan.branchId), dto.lender);
          if (next !== loan.lender) {
            if (loan.repayments.length > 0) throw new ConflictException('This loan already has repayments, so its lender cannot be changed');
            lender = next;
          }
        }
        const method = dto.method ?? loan.method;
        const loanDate = dto.loanDate ? new Date(dto.loanDate) : loan.loanDate;
        await this.postingService.editLoanEntryInPlace(
          tenantId,
          loan.journalEntryId,
          { method, principal, description: `Loan from ${lender}`, entryDate: loanDate },
          session,
        );
        loan.lender = lender;
        loan.principal = principal;
        loan.method = method;
        loan.loanDate = loanDate;
        if (dto.notes !== undefined) loan.notes = dto.notes || undefined;
        await loan.save({ session });
      });
    } catch (error) {
      return explainUnexpected(this.logger, 'Editing the loan', error);
    } finally {
      await session.endSession();
    }
    return (await this.loanModel.findOne({ _id: id, tenantId: new Types.ObjectId(tenantId) }))!;
  }

  /** Rewrites one repayment and its ledger entry in place (the caller saves the loan). */
  async editRepayment(
    tenantId: string,
    loan: LoanDocument,
    repaymentId: string,
    next: { date: Date; principal: number; interest: number; method: 'CASH' | 'BANK'; notes?: string },
    session: ClientSession,
  ) {
    const repayment = loan.repayments.find((r) => r.id === repaymentId);
    if (!repayment) throw new NotFoundException('Payment not found');
    await this.postingService.editLoanRepaymentEntryInPlace(
      tenantId,
      repayment.journalEntryId,
      { method: next.method, principal: next.principal, interest: next.interest, description: `Repayment of loan from ${loan.lender}`, entryDate: next.date },
      session,
    );
    repayment.date = next.date;
    repayment.principal = next.principal;
    repayment.interest = next.interest;
    repayment.method = next.method;
    repayment.notes = next.notes || undefined;
    loan.markModified('repayments');
    await loan.save({ session });
  }

  toResponse(loan: LoanDocument): LoanResponse {
    const obj = loan.toObject();
    const principalRepaid = roundMoney(obj.repayments.reduce((n, r) => n + r.principal, 0));
    const interestPaid = roundMoney(obj.repayments.reduce((n, r) => n + r.interest, 0));
    const outstanding = roundMoney(obj.principal - principalRepaid);
    return {
      id: String(obj._id),
      branchId: String(obj.branchId),
      loanNumber: obj.loanSeq,
      lender: obj.lender,
      principal: obj.principal,
      loanDate: obj.loanDate.toISOString(),
      method: obj.method,
      notes: obj.notes,
      repayments: obj.repayments.map((r) => ({
        id: r.id,
        date: r.date.toISOString(),
        principal: r.principal,
        interest: r.interest,
        method: r.method,
        notes: r.notes,
      })),
      principalRepaid,
      interestPaid,
      outstanding,
      status: outstanding <= 0.005 ? 'PAID' : 'ACTIVE',
    };
  }
}
