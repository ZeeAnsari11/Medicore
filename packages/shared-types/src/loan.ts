/** Where the money of a loan or asset moved: the Cash account or the Bank account. */
export type FundsAccount = 'CASH' | 'BANK';

export interface LoanRepayment {
  id: string;
  date: string;
  principal: number;
  interest: number;
  method: FundsAccount;
  notes?: string;
}

/** Money borrowed. Outstanding = principal - the principal repaid; interest is an expense, not part of the balance. */
export interface Loan {
  id: string;
  branchId: string;
  /** Running number per tenant (1, 2, 3 ...). */
  loanNumber?: number;
  lender: string;
  principal: number;
  loanDate: string;
  method: FundsAccount;
  notes?: string;
  repayments: LoanRepayment[];
  principalRepaid: number;
  interestPaid: number;
  outstanding: number;
  status: 'ACTIVE' | 'PAID';
}

export interface CreateLoanRequest {
  branchId?: string;
  lender: string;
  principal: number;
  loanDate?: string;
  method: FundsAccount;
  notes?: string;
}

/** Edits a loan in place; only the fields sent change. */
export interface UpdateLoanRequest {
  lender?: string;
  principal?: number;
  loanDate?: string;
  method?: FundsAccount;
  notes?: string;
}

export interface CreateLoanRepaymentRequest {
  date?: string;
  /** Part that reduces the loan; at most what is outstanding. */
  principal: number;
  /** Interest paid with this repayment (an expense). */
  interest?: number;
  method: FundsAccount;
  notes?: string;
}

/** One payment to a lender. When it was spread over several loans it is still one line here. */
export interface LenderPayment {
  id: string;
  date: string;
  principal: number;
  interest: number;
  method: FundsAccount;
  notes?: string;
}

/** Everything borrowed from one lender (all their loans together) and what has been paid back. */
export interface Lender {
  /** Identifies the lender: its branch and lower-cased name. */
  key: string;
  /** A lender belongs to one branch. */
  branchId: string;
  name: string;
  loanCount: number;
  totalBorrowed: number;
  principalRepaid: number;
  interestPaid: number;
  /** What is still owed: borrowed minus the principal repaid. */
  outstanding: number;
  status: 'ACTIVE' | 'PAID';
  /** Each time money was borrowed, oldest first. */
  loans: Loan[];
  /** Each payment made, oldest first. */
  payments: LenderPayment[];
}

export interface CreateLenderRequest {
  name: string;
  branchId?: string;
}

/** Edits a payment to a lender in place; only the fields sent change. */
export interface UpdateLenderPaymentRequest {
  date?: string;
  principal?: number;
  interest?: number;
  method?: FundsAccount;
  notes?: string;
}

/** A payment to a lender; it clears their oldest loans first. */
export interface CreateLenderPaymentRequest {
  /** The branch the lender belongs to. */
  branchId?: string;
  lender: string;
  date?: string;
  /** Reduces what is owed; at most the lender's outstanding. */
  principal: number;
  interest?: number;
  method: FundsAccount;
  notes?: string;
}
