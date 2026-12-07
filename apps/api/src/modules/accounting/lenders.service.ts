import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { v7 as uuidv7 } from 'uuid';
import type { Lender as LenderResponse, LenderPayment } from '@medicore/shared-types';
import { Loan, LoanDocument } from './schemas/loan.schema';
import { Lender, LenderDocument } from './schemas/lender.schema';
import { LoansService } from './loans.service';
import { explainUnexpected } from './unexpected-error';
import { CreateLenderPaymentDto } from './dto/lender.dto';
import { wholeAmount, roundWhole } from '../../common/money/whole-amount';

/** "  Ali  KHAN " and "ali khan" are the same lender. */
export const lenderKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

@Injectable()
export class LendersService {
  private readonly logger = new Logger(LendersService.name);

  constructor(
    @InjectModel(Loan.name) private readonly loanModel: Model<LoanDocument>,
    @InjectModel(Lender.name) private readonly lenderModel: Model<LenderDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly loansService: LoansService,
  ) {}

  /** Registers the lender in this branch if it is new (so it shows in the Lender list); returns the saved name. */
  async ensure(tenantId: string, branchId: string, name: string): Promise<string> {
    const clean = name.trim().replace(/\s+/g, ' ');
    if (!clean) throw new BadRequestException('Enter the lender name');
    const nameKey = lenderKey(clean);
    const where = { tenantId: new Types.ObjectId(tenantId), branchId: new Types.ObjectId(branchId), nameKey };
    const existing = await this.lenderModel.findOne(where);
    if (existing) return existing.name;
    try {
      const [created] = await this.lenderModel.create([{ ...where, name: clean }]);
      return created.name;
    } catch (error) {
      // Two requests at once: the other one won, use its record.
      if ((error as { code?: number }).code === 11000) return (await this.lenderModel.findOne(where))?.name ?? clean;
      throw error;
    }
  }

  private loanFilter(tenantId: string, branchId: string | null) {
    const filter: Record<string, unknown> = { tenantId: new Types.ObjectId(tenantId), deletedAt: null };
    if (branchId) filter.branchId = new Types.ObjectId(branchId);
    return filter;
  }

  /** One entry per lender: their loans, payments and totals. Lenders with no loan yet are included (zeros). */
  async list(tenantId: string, branchId: string | null): Promise<LenderResponse[]> {
    const [loans, lenders] = await Promise.all([
      this.loanModel.find(this.loanFilter(tenantId, branchId)).sort({ loanDate: 1, createdAt: 1 }),
      this.lenderModel.find({ tenantId: new Types.ObjectId(tenantId) }),
    ]);
    // A lender is a name within a branch.
    const groups = new Map<string, { name: string; branchId: string; loans: LoanDocument[] }>();
    for (const l of lenders) groups.set(`${l.branchId}:${l.nameKey}`, { name: l.name, branchId: String(l.branchId), loans: [] });
    for (const loan of loans) {
      const key = `${loan.branchId}:${lenderKey(loan.lender)}`;
      const group = groups.get(key) ?? { name: loan.lender.trim(), branchId: String(loan.branchId), loans: [] };
      group.loans.push(loan);
      groups.set(key, group);
    }

    return [...groups.entries()]
      .map(([key, group]) => {
        const responses = group.loans.map((l) => this.loansService.toResponse(l));
        const totalBorrowed = roundWhole(responses.reduce((n, l) => n + l.principal, 0));
        const principalRepaid = roundWhole(responses.reduce((n, l) => n + l.principalRepaid, 0));
        const interestPaid = roundWhole(responses.reduce((n, l) => n + l.interestPaid, 0));
        const outstanding = roundWhole(totalBorrowed - principalRepaid);

        // A payment spread over several loans shares a paymentId: show it as one line.
        const payments = new Map<string, LenderPayment>();
        for (const loan of group.loans) {
          for (const r of loan.repayments) {
            const id = r.paymentId ?? `${loan.id}:${r.id}`;
            const line = payments.get(id);
            if (line) {
              line.principal = roundWhole(line.principal + r.principal);
              line.interest = roundWhole(line.interest + r.interest);
            } else {
              payments.set(id, {
                id,
                date: r.date.toISOString(),
                principal: r.principal,
                interest: r.interest,
                method: r.method,
                notes: r.notes,
              });
            }
          }
        }

        return {
          key,
          branchId: group.branchId,
          name: group.name,
          loanCount: responses.length,
          totalBorrowed,
          principalRepaid,
          interestPaid,
          outstanding,
          status: (responses.length > 0 && outstanding <= 0.005 ? 'PAID' : 'ACTIVE') as 'PAID' | 'ACTIVE',
          loans: responses,
          payments: [...payments.values()].sort((a, b) => a.date.localeCompare(b.date)),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name) || a.branchId.localeCompare(b.branchId));
  }

  /**
   * A payment to a lender (in `branchId`): the principal clears their oldest loans first (each posts its own journal entry, all in one
   * transaction); the interest is recorded with the first of them.
   */
  async pay(tenantId: string, branchId: string | null, userId: string, dto: CreateLenderPaymentDto) {
    const interest = dto.interest ?? 0;
    if (dto.principal + interest <= 0) throw new BadRequestException('Enter the principal or the interest paid');
    const key = lenderKey(dto.lender);
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const all = await this.loanModel
          .find(this.loanFilter(tenantId, branchId))
          .sort({ loanDate: 1, createdAt: 1 })
          .session(session);
        const loans = all.filter((l) => lenderKey(l.lender) === key);
        if (loans.length === 0) throw new NotFoundException('No loans from this lender');
        const owed = (l: LoanDocument) => roundWhole(l.principal - l.repayments.reduce((n, r) => n + r.principal, 0));
        const totalOutstanding = roundWhole(loans.reduce((n, l) => n + owed(l), 0));
        if (dto.principal > totalOutstanding + 0.005) {
          throw new BadRequestException(`Only ${wholeAmount(totalOutstanding)} is still owed to this lender`);
        }

        const paymentId = uuidv7();
        let left = dto.principal;
        let interestLeft = interest;
        const open = loans.filter((l) => owed(l) > 0.005);
        // Interest alone (nothing owed, or no principal): record it against the oldest loan.
        const targets = left > 0 ? open : [loans[0]];
        for (const loan of targets) {
          const part = left > 0 ? roundWhole(Math.min(left, owed(loan))) : 0;
          if (left > 0 && part <= 0) continue;
          await this.loansService.applyRepayment(
            tenantId,
            loan,
            userId,
            { date: dto.date, principal: part, interest: interestLeft, method: dto.method, notes: dto.notes, paymentId },
            session,
          );
          left = roundWhole(left - part);
          interestLeft = 0;
          if (left <= 0.005) break;
        }
      });
    } catch (error) {
      return explainUnexpected(this.logger, 'Recording the payment', error);
    } finally {
      await session.endSession();
    }
  }
}
