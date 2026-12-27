'use client';

import { karachiToday } from '@/lib/karachi-day';
import { moneyAmount } from '@/lib/whole-amount';
import { useCallback, useMemo, useState } from 'react';
import { DraftNotice } from '@/components/layout/draft-notice';
import { useDialogDraft } from '@/hooks/use-dialog-draft';
import { AlertCircle, Plus } from 'lucide-react';
import { useShownRows } from '@/hooks/use-shown-rows';
import { PageHeader } from '@/components/layout/page-header';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import { StatCards } from '@/components/layout/stat-cards';
import { ReportButton } from '@/components/layout/report-button';
import { BranchField } from '@/components/branch-field';
import {
  Alert,
  Badge,
  Button,
  ComboboxWithCreate,
  DataTable,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type ColumnDef,
} from '@medicore/ui';
import { useBranchFilter } from '@/hooks/use-branch-filter';
import { useBranchFieldValue } from '@/hooks/use-branch-field';
import { useLoans } from '@/hooks/use-loans';
import { useBranches } from '@/hooks/use-branches';
import { useLenders } from '@/hooks/use-lenders';
import { usePermissions } from '@/hooks/use-permissions';
import type { FundsAccount, Lender, LenderPayment, Loan } from '@medicore/shared-types';
import { useHiddenColumns } from '@/hooks/use-hidden-columns';

const todayISO = () => karachiToday();
const money = (n: number) => moneyAmount(n);
const num = (v: string) => (v === '' ? 0 : Number(v));

function FundsSelect({ value, onChange, label }: { value: FundsAccount; onChange: (v: FundsAccount) => void; label: string }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <Select value={value} onValueChange={(v) => onChange(v as FundsAccount)}>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="CASH">Cash</SelectItem>
          <SelectItem value="BANK">Bank</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

function NewLoanDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const branch = useBranchFieldValue(open, { preselect: true });
  const { create } = useLoans(null);
  const { lenders } = useLenders(null);
  const [lender, setLender] = useState('');
  const [newLender, setNewLender] = useState<string | null>(null);
  const [principal, setPrincipal] = useState('');
  const [loanDate, setLoanDate] = useState(todayISO());
  const [method, setMethod] = useState<FundsAccount>('CASH');
  const [notes, setNotes] = useState('');
  // A lender belongs to one branch: only the chosen branch's lenders are offered.
  const branchLenders = lenders.filter((l) => l.branchId === branch.value);
  const canSave = !!branch.value && lender.trim() !== '' && num(principal) > 0;

  // What was typed is kept if the dialog is closed without saving, and comes back when it is opened again.
  const draft = useDialogDraft(
    'loan',
    open,
    { lender, principal, loanDate, method, notes },
    (saved) => {
      setLender(saved.lender);
      setPrincipal(saved.principal);
      setLoanDate(saved.loanDate);
      setMethod(saved.method);
      setNotes(saved.notes);
    },
    (v) => !v.lender.trim() && !v.principal && !v.notes.trim(),
  );
  const discard = () => {
    draft.clear();
    setLender('');
    setPrincipal('');
    setLoanDate(todayISO());
    setMethod('CASH');
    setNotes('');
  };

  // The error toast comes from the hook; the dialog stays open so nothing typed is lost.
  const save = () =>
    create.mutate(
      { branchId: branch.value, lender: lender.trim(), principal: num(principal), loanDate, method, notes: notes.trim() || undefined },
      {
        onSuccess: () => {
          draft.clear();
          setLender('');
          setPrincipal('');
          setNotes('');
          onOpenChange(false);
        },
      },
    );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Record a Loan</DialogTitle>
        </DialogHeader>
        {draft.resumed && <DraftNotice what="loan" onDiscard={discard} />}
        <p className="text-sm text-muted-foreground">Money you borrowed. It goes into Cash or Bank and is owed as Loans Payable.</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <BranchField
            field={branch.field}
            value={branch.value}
            onChange={(id) => {
              branch.setValue(id);
              setLender('');
            }}
            error={branch.error}
            id="loanBranch"
          />
          <div className="space-y-1.5">
            <Label htmlFor="lender">Lender</Label>
            <ComboboxWithCreate
              id="lender"
              options={branchLenders.map((l) => ({ value: l.name, label: l.name }))}
              value={lender}
              onChange={setLender}
              disabled={!branch.value}
              placeholder={!branch.value ? 'Choose a branch first' : branchLenders.length ? 'Select lender' : 'Add one with "New lender"'}
              searchPlaceholder="Search lenders..."
              emptyMessage="No lenders yet."
              onCreateNew={(term) => setNewLender(term)}
              createLabel={(term) => (term ? `New lender "${term}"` : 'New lender')}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="principal">Amount borrowed</Label>
            <Input id="principal" type="number" min="0" step="0.01" value={principal} onChange={(e) => setPrincipal(e.target.value)} />
          </div>
          <FundsSelect label="Received in" value={method} onChange={setMethod} />
          <div className="space-y-1.5">
            <Label htmlFor="loanDate">Date</Label>
            <Input id="loanDate" type="date" value={loanDate} onChange={(e) => setLoanDate(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="loanNotes">Notes</Label>
            <Input id="loanNotes" placeholder="Optional" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => { discard(); onOpenChange(false); }}>
            Cancel
          </Button>
          <Button disabled={!canSave || create.isPending} onClick={save}>
            {create.isPending ? 'Saving...' : 'Record Loan'}
          </Button>
        </DialogFooter>
      </DialogContent>
      <NewLenderDialog
        branchId={branch.value}
        initialName={newLender}
        onClose={() => setNewLender(null)}
        onCreated={(name) => {
          setLender(name);
          setNewLender(null);
        }}
      />
    </Dialog>
  );
}

/** Quick-create over the Record Loan form. */
/** Edit a loan in place: the record and its ledger entry take the new figures. */
function EditLoanDialog({ loan, onClose }: { loan: Loan | null; onClose: () => void }) {
  const { update } = useLoans(null);
  const [lender, setLender] = useState('');
  const [principal, setPrincipal] = useState('');
  const [loanDate, setLoanDate] = useState('');
  const [method, setMethod] = useState<FundsAccount>('CASH');
  const [notes, setNotes] = useState('');
  const [loadedId, setLoadedId] = useState<string | null>(null);
  if (loan && loan.id !== loadedId) {
    setLoadedId(loan.id);
    setLender(loan.lender);
    setPrincipal(String(loan.principal));
    setLoanDate(loan.loanDate.slice(0, 10));
    setMethod(loan.method);
    setNotes(loan.notes ?? '');
  }
  if (!loan && loadedId !== null) setLoadedId(null);
  const repaid = loan?.principalRepaid ?? 0;
  const lenderLocked = (loan?.repayments.length ?? 0) > 0;
  const tooLow = num(principal) > 0 && num(principal) < repaid - 0.005;
  const canSave = !!loan && lender.trim() !== '' && num(principal) > 0 && !tooLow && loanDate !== '';
  const save = () =>
    loan &&
    update.mutate(
      { id: loan.id, dto: { lender: lender.trim(), principal: num(principal), loanDate, method, notes: notes.trim() } },
      { onSuccess: onClose },
    );
  return (
    <Dialog open={!!loan} onOpenChange={(o) => !o && !update.isPending && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Edit Loan{loan?.loanNumber ? ` #${loan.loanNumber}` : ''}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">The loan and its ledger entry are updated in place; no reversal entry is created.</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="editLender">Lender</Label>
            <Input id="editLender" value={lender} disabled={lenderLocked} onChange={(e) => setLender(e.target.value)} />
            {lenderLocked && <p className="text-xs text-muted-foreground">Fixed: this loan already has repayments.</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="editPrincipal">Amount borrowed</Label>
            <Input id="editPrincipal" type="number" min="0" step="0.01" value={principal} onChange={(e) => setPrincipal(e.target.value)} />
            {tooLow && <p className="text-xs text-destructive">{money(repaid)} was already repaid, so the amount cannot be lower.</p>}
          </div>
          <FundsSelect label="Received in" value={method} onChange={setMethod} />
          <div className="space-y-1.5">
            <Label htmlFor="editLoanDate">Date</Label>
            <Input id="editLoanDate" type="date" value={loanDate} onChange={(e) => setLoanDate(e.target.value)} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="editLoanNotes">Notes</Label>
            <Input id="editLoanNotes" placeholder="Optional" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={update.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!canSave || update.isPending} onClick={save}>
            {update.isPending ? 'Saving...' : 'Save changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Edit a payment to a lender in place: its repayments and their ledger entries take the new figures. */
function EditPaymentDialog({ payment, onClose }: { payment: LenderPayment | null; onClose: () => void }) {
  const { updatePayment } = useLenders(null);
  const [principal, setPrincipal] = useState('');
  const [interest, setInterest] = useState('');
  const [date, setDate] = useState('');
  const [method, setMethod] = useState<FundsAccount>('CASH');
  const [notes, setNotes] = useState('');
  const [loadedId, setLoadedId] = useState<string | null>(null);
  if (payment && payment.id !== loadedId) {
    setLoadedId(payment.id);
    setPrincipal(String(payment.principal));
    setInterest(String(payment.interest));
    setDate(payment.date.slice(0, 10));
    setMethod(payment.method);
    setNotes(payment.notes ?? '');
  }
  if (!payment && loadedId !== null) setLoadedId(null);
  const canSave = !!payment && num(principal) + num(interest) > 0 && date !== '';
  const save = () =>
    payment &&
    updatePayment.mutate(
      { id: payment.id, dto: { date, principal: num(principal), interest: num(interest), method, notes: notes.trim() } },
      { onSuccess: onClose },
    );
  return (
    <Dialog open={!!payment} onOpenChange={(o) => !o && !updatePayment.isPending && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Edit Payment</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">The payment and its ledger entries are updated in place; no reversal entry is created. A changed amount is spread over the loans it already covered.</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="editPayPrincipal">Amount paid</Label>
            <Input id="editPayPrincipal" type="number" min="0" step="0.01" value={principal} onChange={(e) => setPrincipal(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="editPayInterest">Interest paid</Label>
            <Input id="editPayInterest" type="number" min="0" step="0.01" placeholder="0" value={interest} onChange={(e) => setInterest(e.target.value)} />
          </div>
          <FundsSelect label="Paid from" value={method} onChange={setMethod} />
          <div className="space-y-1.5">
            <Label htmlFor="editPayDate">Date</Label>
            <Input id="editPayDate" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="editPayNotes">Notes</Label>
            <Input id="editPayNotes" placeholder="Optional" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={updatePayment.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!canSave || updatePayment.isPending} onClick={save}>
            {updatePayment.isPending ? 'Saving...' : 'Save changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NewLenderDialog({ branchId, initialName, onClose, onCreated }: { branchId: string; initialName: string | null; onClose: () => void; onCreated: (name: string) => void }) {
  const { createLender } = useLenders(null);
  const [name, setName] = useState('');
  // Start from what was typed in the search box each time it opens.
  const [seen, setSeen] = useState<string | null>(null);
  if (initialName !== seen) {
    setSeen(initialName);
    setName(initialName ?? '');
  }
  const save = () =>
    createLender.mutate({ name: name.trim(), branchId }, { onSuccess: (created) => onCreated(created.name) });

  return (
    <Dialog open={initialName !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>New lender</DialogTitle>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="newLenderName">Name</Label>
          <Input id="newLenderName" placeholder="Bank or person" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={name.trim() === '' || createLender.isPending} onClick={save}>
            {createLender.isPending ? 'Saving...' : 'Create lender'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const fundsLabel: Record<FundsAccount, string> = { CASH: 'Cash', BANK: 'Bank' };
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString();

const dateKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA');

/** Every borrowing and every payment of the given lenders in date order, with each lender's running balance. */
function dateWiseRows(lenders: Lender[], branchName: (id: string) => string, from?: string, to?: string) {
  const events = lenders.flatMap((l) => [
    ...l.loans.map((loan) => ({ lender: l, at: loan.loanDate, order: 0, type: 'Loan', borrowed: loan.principal, paid: 0, interest: 0, note: loan.notes ?? '' })),
    ...l.payments.map((p) => ({ lender: l, at: p.date, order: 1, type: 'Payment', borrowed: 0, paid: p.principal, interest: p.interest, note: p.notes ?? '' })),
  ]);
  events.sort((a, b) => dateKey(a.at).localeCompare(dateKey(b.at)) || a.order - b.order || a.lender.name.localeCompare(b.lender.name));

  const row = (l: Lender, type: string, date: string, borrowed: number, paid: number, interest: number, balance: number, note: string) => ({
    Date: date,
    Branch: branchName(l.branchId),
    Lender: l.name,
    Type: type,
    Borrowed: borrowed ? money(borrowed) : '',
    Paid: paid ? money(paid) : '',
    Interest: interest ? money(interest) : '',
    Balance: money(balance),
    Notes: note,
  });

  // The running balance runs over everything; only the events inside the dates asked for are listed.
  const balance = new Map<string, number>();
  const opening = new Map<string, number>();
  const listed: typeof events = [];
  for (const e of events) {
    const date = dateKey(e.at);
    if (from && date < from) {
      balance.set(e.lender.key, (balance.get(e.lender.key) ?? 0) + e.borrowed - e.paid);
    } else if (!to || date <= to) {
      if (!opening.has(e.lender.key)) opening.set(e.lender.key, balance.get(e.lender.key) ?? 0);
      listed.push(e);
    }
  }
  // A lender whose only activity was before the start date still has a balance to carry in.
  for (const l of lenders) if (!opening.has(l.key) && (balance.get(l.key) ?? 0) !== 0) opening.set(l.key, balance.get(l.key) ?? 0);

  const openingRows = from
    ? lenders.filter((l) => (opening.get(l.key) ?? 0) !== 0).map((l) => row(l, 'Opening balance', from, 0, 0, 0, opening.get(l.key) ?? 0, ''))
    : [];
  const running = new Map(opening);
  const rows = listed.map((e) => {
    const next = (running.get(e.lender.key) ?? 0) + e.borrowed - e.paid;
    running.set(e.lender.key, next);
    return row(e.lender, e.type, dateKey(e.at), e.borrowed, e.paid, e.interest, next, e.note);
  });
  return [...openingRows, ...rows];
}

/** One lender: every loan taken, every payment made, and what is left. */
function LenderDetailDialog({ lender, branchName, onClose, onPay, canPay, onEditLoan, onEditPayment }: { lender: Lender | null; branchName: (id: string) => string; onClose: () => void; onPay: (l: Lender) => void; canPay: boolean; onEditLoan?: (loan: Loan, lender: Lender) => void; onEditPayment?: (payment: LenderPayment, lender: Lender) => void }) {
  // The dates the report covers (empty = everything).
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const close = () => {
    setFrom('');
    setTo('');
    onClose();
  };
  const reportRows = lender ? dateWiseRows([lender], branchName, from || undefined, to || undefined) : [];
  const period = reportRows.filter((r) => r.Type !== 'Opening balance');
  const sum = (column: 'Borrowed' | 'Paid' | 'Interest') => period.reduce((n, r) => n + (Number(String(r[column] ?? '').replace(/,/g, '')) || 0), 0);
  const closing = reportRows.length ? reportRows[reportRows.length - 1].Balance : money(lender?.outstanding ?? 0);
  const ranged = !!(from || to);
  return (
    <Dialog open={!!lender} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {lender?.name}
            {lender && <span className="ml-2 text-sm font-normal text-muted-foreground">{branchName(lender.branchId)}</span>}
          </DialogTitle>
        </DialogHeader>
        {lender && (
          <div className="space-y-5">
            <StatCards
              className="mb-0"
              items={[
                { title: 'Total borrowed', value: lender.totalBorrowed, hint: `${lender.loanCount} loan${lender.loanCount === 1 ? '' : 's'}` },
                { title: 'Paid', value: lender.principalRepaid },
                { title: 'Interest paid', value: lender.interestPaid },
                { title: 'Remaining', value: lender.outstanding },
              ]}
            />

            <section className="space-y-2">
              <h3 className="text-sm font-semibold">Loans taken</h3>
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead>Received in</TableHead>
                      <TableHead>Notes</TableHead>
                      {onEditLoan && <TableHead />}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {lender.loans.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={onEditLoan ? 5 : 4} className="text-muted-foreground">
                          No loans yet.
                        </TableCell>
                      </TableRow>
                    )}
                    {lender.loans.map((l) => (
                      <TableRow key={l.id}>
                        <TableCell>{fmtDate(l.loanDate)}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(l.principal)}</TableCell>
                        <TableCell>{fundsLabel[l.method]}</TableCell>
                        <TableCell>{l.notes ?? ''}</TableCell>
                        {onEditLoan && (
                          <TableCell className="text-right">
                            <Button size="sm" variant="outline" onClick={() => onEditLoan(l, lender)}>
                              Edit
                            </Button>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                    {lender.loans.length > 0 && (
                      <TableRow>
                        <TableCell className="font-medium">Total</TableCell>
                        <TableCell className="text-right font-medium tabular-nums">{money(lender.totalBorrowed)}</TableCell>
                        <TableCell colSpan={onEditLoan ? 3 : 2} />
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </section>

            <section className="space-y-2">
              <h3 className="text-sm font-semibold">Payments made</h3>
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead className="text-right">Paid</TableHead>
                      <TableHead className="text-right">Interest</TableHead>
                      <TableHead>Paid from</TableHead>
                      <TableHead>Notes</TableHead>
                      {onEditPayment && <TableHead />}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {lender.payments.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={onEditPayment ? 6 : 5} className="text-muted-foreground">
                          No payments yet.
                        </TableCell>
                      </TableRow>
                    )}
                    {lender.payments.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell>{fmtDate(p.date)}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(p.principal)}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(p.interest)}</TableCell>
                        <TableCell>{fundsLabel[p.method]}</TableCell>
                        <TableCell>{p.notes ?? ''}</TableCell>
                        {onEditPayment && (
                          <TableCell className="text-right">
                            <Button size="sm" variant="outline" onClick={() => onEditPayment(p, lender)}>
                              Edit
                            </Button>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                    {lender.payments.length > 0 && (
                      <TableRow>
                        <TableCell className="font-medium">Total</TableCell>
                        <TableCell className="text-right font-medium tabular-nums">{money(lender.principalRepaid)}</TableCell>
                        <TableCell className="text-right font-medium tabular-nums">{money(lender.interestPaid)}</TableCell>
                        <TableCell colSpan={onEditPayment ? 3 : 2} />
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </section>
          </div>
        )}
        <DialogFooter className="flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:space-x-0">
          {lender && (
            <div className="flex flex-wrap items-end gap-2">
              <div className="space-y-1">
                <Label htmlFor="loanReportFrom" className="text-xs text-muted-foreground">From</Label>
                <Input id="loanReportFrom" type="date" className="w-40" max={to || undefined} value={from} onChange={(e) => setFrom(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="loanReportTo" className="text-xs text-muted-foreground">To</Label>
                <Input id="loanReportTo" type="date" className="w-40" min={from || undefined} value={to} onChange={(e) => setTo(e.target.value)} />
              </div>
              <ReportButton
                title={`Loan - ${lender.name}`}
                subtitle={ranged ? `${from || 'start'} to ${to || 'today'}` : 'All dates'}
                summary={
                  ranged
                    ? [
                        ['Borrowed', money(sum('Borrowed'))],
                        ['Paid', money(sum('Paid'))],
                        ['Interest paid', money(sum('Interest'))],
                        ['Balance at end', closing],
                      ]
                    : [
                        ['Total borrowed', money(lender.totalBorrowed)],
                        ['Paid', money(lender.principalRepaid)],
                        ['Interest paid', money(lender.interestPaid)],
                        ['Remaining', money(lender.outstanding)],
                      ]
                }
                info={[`Lender: ${lender.name}`]}
                totalColumns={['Borrowed', 'Paid', 'Interest']}
                rows={reportRows}
              />
            </div>
          )}
          <div className="flex items-center justify-end gap-2 sm:ml-auto">
            <Button variant="outline" onClick={close}>
              Close
            </Button>
            {lender && lender.outstanding > 0.005 && (
              <Button disabled={!canPay} onClick={() => onPay(lender)}>
                Record payment
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A payment to a lender; it clears their oldest loans first. */
function PayDialog({ lender, onClose }: { lender: Lender | null; onClose: () => void }) {
  const { pay } = useLenders(null);
  const [principal, setPrincipal] = useState('');
  const [interest, setInterest] = useState('');
  const [date, setDate] = useState(todayISO());
  const [method, setMethod] = useState<FundsAccount>('CASH');
  const [notes, setNotes] = useState('');
  const tooMuch = !!lender && num(principal) > lender.outstanding + 0.005;
  const canSave = !!lender && num(principal) + num(interest) > 0 && !tooMuch;

  const save = () => {
    if (!lender) return;
    pay.mutate(
      { lender: lender.name, branchId: lender.branchId, date, principal: num(principal), interest: num(interest), method, notes: notes.trim() || undefined },
      {
        onSuccess: () => {
          setPrincipal('');
          setInterest('');
          setNotes('');
          onClose();
        },
      },
    );
  };

  return (
    <Dialog open={!!lender} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Record payment{lender ? ` to ${lender.name}` : ''}</DialogTitle>
        </DialogHeader>
        {lender && <p className="text-sm text-muted-foreground">Remaining: {money(lender.outstanding)}. The payment clears the oldest loans first; interest is an expense.</p>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="payPrincipal">Amount paid</Label>
            <Input id="payPrincipal" type="number" min="0" step="0.01" value={principal} onChange={(e) => setPrincipal(e.target.value)} />
            {tooMuch && <p className="text-xs text-destructive">More than is remaining.</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="payInterest">Interest paid</Label>
            <Input id="payInterest" type="number" min="0" step="0.01" placeholder="0" value={interest} onChange={(e) => setInterest(e.target.value)} />
          </div>
          <FundsSelect label="Paid from" value={method} onChange={setMethod} />
          <div className="space-y-1.5">
            <Label htmlFor="payDate">Date</Label>
            <Input id="payDate" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="payNotes">Notes</Label>
            <Input id="payNotes" placeholder="Optional" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!canSave || pay.isPending} onClick={save}>
            {pay.isPending ? 'Saving...' : 'Record payment'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Table headings that the report names differently, so hiding the column drops it from the report too.
const REPORT_COLUMN_ALIASES: Record<string, string> = { 'Total borrowed': 'Borrowed', 'Interest paid': 'Interest', Remaining: 'Balance' };

export default function LoansPage() {
  const { has } = usePermissions();
  const { branchId } = useBranchFilter();
  const { lenders, isLoading, error } = useLenders(branchId);
  const { branches } = useBranches();
  const branchName = useCallback((id: string) => branches.find((b) => b.id === id)?.name ?? '', [branches]);
  const shown = useShownRows(lenders);
  const reportColumns = useHiddenColumns(REPORT_COLUMN_ALIASES);
  const [newOpen, setNewOpen] = useState(false);
  const [paying, setPaying] = useState<Lender | null>(null);
  const [viewingKey, setViewingKey] = useState<string | null>(null);
  const canCreate = has('acc_loans:create');
  const canEditLoan = has('acc_loans:update');
  const [editing, setEditing] = useState<{ loan: Loan; lenderKey: string } | null>(null);
  const [editingPayment, setEditingPayment] = useState<{ payment: LenderPayment; lenderKey: string } | null>(null);

  const totals = useMemo(
    () => ({
      borrowed: shown.rows.reduce((n, l) => n + l.totalBorrowed, 0),
      paid: shown.rows.reduce((n, l) => n + l.principalRepaid, 0),
      remaining: shown.rows.reduce((n, l) => n + l.outstanding, 0),
      interest: shown.rows.reduce((n, l) => n + l.interestPaid, 0),
    }),
    [shown.rows],
  );

  const columns = useMemo<ColumnDef<Lender>[]>(
    () => [
      { accessorKey: 'name', header: 'Lender' },
      { id: 'branch', header: 'Branch', accessorFn: (l) => branchName(l.branchId) },
      { accessorKey: 'loanCount', header: 'Loans' },
      { accessorKey: 'totalBorrowed', header: 'Total borrowed', cell: ({ getValue }) => money(getValue() as number) },
      { accessorKey: 'principalRepaid', header: 'Paid', cell: ({ getValue }) => money(getValue() as number) },
      { accessorKey: 'interestPaid', header: 'Interest paid', cell: ({ getValue }) => money(getValue() as number) },
      { accessorKey: 'outstanding', header: 'Remaining', cell: ({ getValue }) => money(getValue() as number) },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ getValue }) => <Badge variant={getValue() === 'PAID' ? 'secondary' : 'default'}>{getValue() as string}</Badge>,
      },
      {
        id: 'actions',
        header: '',
        cell: ({ row }) =>
          row.original.outstanding > 0.005 ? (
            <Button
              size="sm"
              variant="outline"
              disabled={!canCreate}
              onClick={(e) => {
                e.stopPropagation();
                setPaying(row.original);
              }}
            >
              Record payment
            </Button>
          ) : null,
      },
    ],
    [canCreate, branchName],
  );

  return (
    <PageAccessGuard requires="acc_loans:read">
      <PageHeader
        back={{ href: '/accounting', label: 'Back to Accounting' }}
        report={
          <ReportButton
            hiddenColumns={reportColumns.hiddenColumns}
            title="Loans"
            subtitle="By date"
            summary={[
              ['Lenders', shown.rows.length],
              ['Total borrowed', money(totals.borrowed)],
              ['Paid', money(totals.paid)],
              ['Remaining', money(totals.remaining)],
              ['Interest paid', money(totals.interest)],
            ]}
            totalColumns={['Borrowed', 'Paid', 'Interest']}
            rows={dateWiseRows(shown.rows, branchName)}
          />
        }
        title="Loans"
        description="Money you borrowed from each lender, what you have paid back, and what is left."
        actions={
          <Button disabled={!canCreate} onClick={() => setNewOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />
            Record Loan
          </Button>
        }
      />

      {error && (
        <Alert variant="destructive" className="mb-6">
          <AlertCircle className="h-4 w-4" />
          <span>Failed to load loans</span>
        </Alert>
      )}

      {!isLoading && (
        <StatCards
          items={[
            { title: 'Lenders', value: shown.rows.length, count: true },
            { title: 'Total borrowed', value: totals.borrowed },
            { title: 'Paid', value: totals.paid },
            { title: 'Remaining', value: totals.remaining, hint: 'Owed (Loans Payable)' },
            { title: 'Interest paid', value: totals.interest, hint: 'Shown in Profit & Loss' },
          ]}
        />
      )}

      {isLoading ? (
        <div className="flex h-96 items-center justify-center">
          <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
        </div>
      ) : (
        <DataTable
          onHiddenColumnsChange={reportColumns.onHiddenColumnsChange}
          onFilteredRowsChange={shown.onFilteredRowsChange}
          columns={columns}
          data={lenders}
          onRowClick={(l) => setViewingKey(l.key)}
          searchPlaceholder="Search lenders..."
          emptyMessage="No loans yet. Use Record Loan."
        />
      )}

      <NewLoanDialog open={newOpen} onOpenChange={setNewOpen} />
      <LenderDetailDialog
        branchName={branchName}
        lender={lenders.find((l) => l.key === viewingKey) ?? null}
        onClose={() => setViewingKey(null)}
        canPay={canCreate}
        onEditPayment={canEditLoan ? (payment, l) => { setViewingKey(null); setEditingPayment({ payment, lenderKey: l.key }); } : undefined}
        onEditLoan={canEditLoan ? (loan, l) => { setViewingKey(null); setEditing({ loan, lenderKey: l.key }); } : undefined}
        onPay={(l) => {
          setViewingKey(null);
          setPaying(l);
        }}
      />
      <EditLoanDialog
        loan={editing?.loan ?? null}
        onClose={() => {
          if (editing) setViewingKey(editing.lenderKey);
          setEditing(null);
        }}
      />
      <EditPaymentDialog
        payment={editingPayment?.payment ?? null}
        onClose={() => {
          if (editingPayment) setViewingKey(editingPayment.lenderKey);
          setEditingPayment(null);
        }}
      />
      <PayDialog lender={paying} onClose={() => setPaying(null)} />
    </PageAccessGuard>
  );
}
