'use client';

import { useEffect, useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button, ComboboxWithCreate, Input } from '@medicore/ui';
import { karachiDayOf, karachiToday } from '@/lib/karachi-day';
import { moneyAmount, wholeAmount } from '@/lib/whole-amount';
import {
  useOutstandingParties,
  usePartyInvoices,
  useSaveLumpPayment,
  useUpdateLumpTransaction,
  type CashReceiptResult,
} from '@/hooks/use-cash-receipts';
import { PaymentMethod } from '@medicore/shared-types';

/** A saved lump-sum transaction open for editing. */
export type LumpEdit = { number: string; version: number; voucherNumber: string; date: string; entries: Entry[] };

type LooseTx = {
  transactionNumber: string;
  version: number;
  voucherNumber: string;
  date: string;
  lumpEntries?: Array<{ vendorId: string; vendorName: string; amount: number; reference?: string }>;
  rows: Array<{
    vendorId?: string;
    customerId?: string;
    vendorBalance?: number;
    customerBalance?: number;
    invoiceId: string;
    invoiceNumber: string;
    purchaseDate?: string;
    saleDate?: string;
    /** What was owed on the bill before this payment (its own amount added back). */
    balance: number;
  }>;
};

/** The loaded (or just edited) transaction as the editor's state; accepts the raw API shape and the sheet's customer-named one. */
export function lumpEditOf(tx: LooseTx): LumpEdit {
  return {
    number: tx.transactionNumber,
    version: tx.version,
    voucherNumber: tx.voucherNumber,
    date: karachiDayOf(tx.date),
    entries: (tx.lumpEntries ?? []).map((e) => {
      const row = tx.rows.find((r) => (r.vendorId ?? r.customerId) === e.vendorId);
      const bills = tx.rows
        .filter((x) => (x.vendorId ?? x.customerId) === e.vendorId)
        .map((x) => ({ id: x.invoiceId, invoiceNumber: x.invoiceNumber, saleDate: x.purchaseDate ?? x.saleDate ?? tx.date, balance: x.balance }));
      return { vendorId: e.vendorId, vendorName: e.vendorName, amount: e.amount, reference: e.reference ?? '', accountBalance: row?.vendorBalance ?? row?.customerBalance ?? 0, bills };
    }),
  };
}

/** A bill as it stood before the saved payment: what was owed on it then. */
type RestoredBill = { id: string; invoiceNumber: string; saleDate: string; balance: number };
type Entry = { vendorId: string; vendorName: string; amount: number; reference: string; accountBalance: number; bills?: RestoredBill[] };

/** The vendor's open bills and how an amount is split across them, oldest first (what the server does on save). */
function Breakdown({ vendorId, amount, branchId, restored }: { vendorId: string; amount: number; branchId: string | null; restored?: RestoredBill[] }) {
  const bills = usePartyInvoices(vendorId, branchId, 'purchase');
  // The bills open now, plus (when editing) the ones the saved payment settled, each as it stood before that payment.
  const open = useMemo(() => {
    const byId = new Map<string, { id: string; invoiceNumber: string; saleDate: string; balance: number }>();
    for (const b of bills.data ?? []) if (b.balance > 0.01) byId.set(b.id, { id: b.id, invoiceNumber: b.invoiceNumber, saleDate: b.saleDate, balance: b.balance });
    for (const b of restored ?? []) byId.set(b.id, b);
    // The bill created first is paid first, like the server; invoice numbers run in creation order.
    return [...byId.values()]
      .filter((b) => b.balance > 0.01)
      .sort((a, b) => a.invoiceNumber.localeCompare(b.invoiceNumber, undefined, { numeric: true }));
  }, [bills.data, restored]);
  const owed = open.reduce((s, b) => s + b.balance, 0);
  let left = amount;
  const preview = open.map((b) => {
    const applied = Math.max(0, Math.min(left, b.balance));
    left -= applied;
    return { ...b, applied };
  });
  return (
    <div className="rounded-lg border">
      <table className="w-full text-sm">
        <thead className="bg-muted/40 text-left">
          <tr>
            <th className="p-2">P-Invoice#</th>
            <th className="p-2 text-right">Balance</th>
            <th className="p-2 text-right">This payment</th>
            <th className="p-2 text-right">Left</th>
          </tr>
        </thead>
        <tbody>
          {preview.length === 0 ? (
            <tr>
              <td colSpan={4} className="p-4 text-center text-muted-foreground">
                {bills.isLoading ? 'Loading...' : 'No open bills for this vendor.'}
              </td>
            </tr>
          ) : (
            preview.map((b) => (
              <tr key={b.id} className="border-t">
                <td className="p-2">{b.invoiceNumber}</td>
                <td className="p-2 text-right tabular-nums">{moneyAmount(b.balance)}</td>
                <td className="p-2 text-right tabular-nums">{b.applied > 0 ? moneyAmount(b.applied) : '-'}</td>
                <td className="p-2 text-right tabular-nums">{moneyAmount(b.balance - b.applied)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
      {amount - owed > 0.005 && (
        <p className="border-t p-2 text-sm text-muted-foreground">
          {wholeAmount(amount - owed)} is more than the open bills and will be held as an advance with this vendor.
        </p>
      )}
    </div>
  );
}

/**
 * Bulk Purchase Receipt in lump-sum mode (Configurations > Vendor payment mode): add a vendor and one amount per row, as many
 * vendors as needed, then Save pays them all. Each vendor's amount is applied to their open bills, oldest first.
 */
export function LumpVendorPayment({
  branchId,
  canCreate,
  canUpdate,
  onSaved,
  editing,
  onEdited,
  onExit,
  transactionInput,
  onTransactionInput,
  onLoad,
  loading,
}: {
  branchId: string | null;
  canCreate: boolean;
  canUpdate: boolean;
  onSaved: (result: CashReceiptResult) => void;
  /** A saved lump-sum transaction loaded by number; Save then edits it in place. */
  editing: LumpEdit | null;
  onEdited: (tx: LumpEdit) => void;
  onExit: () => void;
  transactionInput: string;
  onTransactionInput: (value: string) => void;
  onLoad: () => void;
  loading: boolean;
}) {
  const [vendorId, setVendorId] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(karachiToday());
  const [reference, setReference] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [shown, setShown] = useState<string | null>(null);
  const [batchId, setBatchId] = useState(() => crypto.randomUUID());
  const vendors = useOutstandingParties(branchId, 'purchase', !!branchId);
  const bills = usePartyInvoices(vendorId, branchId, 'purchase');
  const save = useSaveLumpPayment();
  const update = useUpdateLumpTransaction();

  // A transaction loaded for editing fills the list; leaving it empties the list again.
  useEffect(() => {
    if (!editing) return;
    setEntries(editing.entries);
    setDate(editing.date);
    setShown(null);
  }, [editing]);

  const owed = (bills.data ?? []).filter((b) => b.balance > 0.01).reduce((s, b) => s + b.balance, 0);
  const accountBalance = (bills.data ?? [])[0]?.customerBalance ?? 0;
  const amountNum = Number(amount) || 0;
  const vendorName = (vendors.data ?? []).find((v) => v.id === vendorId)?.name ?? '';
  const available = (vendors.data ?? []).filter((v) => !entries.some((e) => e.vendorId === v.id));
  const vendorOptions = available.map((v) => ({
    value: v.id,
    label: v.name,
    hint: `${v.openInvoices} ${v.openInvoices === 1 ? 'invoice' : 'invoices'} · ${wholeAmount(v.due)}`,
  }));
  const total = entries.reduce((s, e) => s + e.amount, 0);

  const add = () => {
    setEntries((rows) => [...rows, { vendorId, vendorName, amount: amountNum, reference: reference.trim(), accountBalance }]);
    setVendorId('');
    setAmount('');
    setReference('');
  };

  const submit = () => {
    if (editing) {
      update.mutate(
        {
          number: editing.number,
          dto: {
            expectedVersion: editing.version,
            date: new Date(date).toISOString(),
            entries: entries.map((e) => ({ vendorId: e.vendorId, amount: e.amount, reference: e.reference || undefined })),
          },
        },
        { onSuccess: (tx) => onEdited(lumpEditOf(tx)) },
      );
      return;
    }
    save.mutate(
      {
        branchId,
        batchId,
        date: new Date(date).toISOString(),
        method: PaymentMethod.CASH,
        entries: entries.map((e) => ({ vendorId: e.vendorId, amount: e.amount, reference: e.reference || undefined })),
      },
      {
        onSuccess: (result) => {
          onSaved(result);
          setEntries([]);
          setBatchId(crypto.randomUUID());
        },
      },
    );
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border bg-card p-4">
        {editing && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/40 bg-primary/5 p-3 text-sm">
            <span>
              Editing <b>{editing.number}</b> ({editing.voucherNumber}, version {editing.version}). Change, add or remove vendors, then save the edits.
            </span>
            <Button type="button" size="sm" variant="outline" onClick={() => { setEntries([]); onExit(); }}>
              Exit editing
            </Button>
          </div>
        )}
        <>
          <div className="grid items-end gap-4 md:grid-cols-[1.1fr_1.3fr_0.8fr_1fr_1fr_auto]">
            <div className="space-y-1 text-sm">
              <span className="font-medium">Transaction #</span>
              <div className="flex gap-2">
                <Input
                  value={transactionInput}
                  onChange={(e) => onTransactionInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && onLoad()}
                  aria-label="Transaction #"
                />
                <Button type="button" variant="outline" onClick={onLoad} disabled={loading}>
                  Load
                </Button>
              </div>
            </div>
            <div className="space-y-1 text-sm">
              <span className="font-medium">Vendor</span>
              <ComboboxWithCreate
                options={vendorOptions}
                value={vendorId || undefined}
                onChange={setVendorId}
                placeholder="Search vendor"
                searchPlaceholder="Search vendor..."
                emptyMessage="No vendor found."
                disabled={!branchId}
              />
            </div>
            <label className="space-y-1 text-sm">
              <span className="font-medium">Date</span>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <div className="space-y-1 text-sm">
              <span className="font-medium">Amount</span>
              <div className="flex gap-2">
                <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount" />
                <Button type="button" variant="outline" disabled={!vendorId || owed <= 0} onClick={() => setAmount(String(owed))}>
                  Full
                </Button>
              </div>
            </div>
            <label className="space-y-1 text-sm">
              <span className="font-medium">Reference</span>
              <Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} />
            </label>
            <Button type="button" onClick={add} disabled={!vendorId || amountNum <= 0 || owed <= 0}>
              Add
            </Button>
          </div>
          <div className="mt-4 grid gap-4 text-sm md:grid-cols-3">
            <div>
              <div className="text-muted-foreground">Account Balance</div>
              <div className="font-semibold tabular-nums">{vendorId ? wholeAmount(accountBalance) : '-'}</div>
            </div>
            <div>
              <div className="text-muted-foreground">Open bills total</div>
              <div className="font-semibold tabular-nums">{vendorId ? wholeAmount(owed) : '-'}</div>
            </div>
            <div>
              <div className="text-muted-foreground">Balance</div>
              <div className="font-semibold tabular-nums">{vendorId ? wholeAmount(accountBalance - amountNum) : '-'}</div>
            </div>
          </div>
            {vendorId && (
              <div className="mt-3">
                <Button type="button" variant="outline" size="sm" onClick={() => setShown(shown === 'form' ? null : 'form')}>
                  {shown === 'form' ? 'Hide invoice breakdown' : 'View invoice breakdown'}
                </Button>
                {shown === 'form' && (
                  <div className="mt-3">
                    <Breakdown vendorId={vendorId} amount={amountNum} branchId={branchId} />
                  </div>
                )}
              </div>
            )}
        </>
      </div>

      {entries.length > 0 && (
        <div className="rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left">
              <tr>
                <th className="p-2">Ser #</th>
                <th className="p-2">Vendor</th>
                <th className="p-2 text-right">Vendor Bal.</th>
                <th className="p-2 text-right">Amount</th>
                <th className="p-2 text-right">Final Bal.</th>
                <th className="p-2">Reference</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {entries.map((e, i) => (
                <FragmentRow
                  key={e.vendorId}
                  index={i}
                  entry={e}
                  branchId={branchId}
                  open={shown === e.vendorId}
                  onToggle={() => setShown(shown === e.vendorId ? null : e.vendorId)}
                  onAmount={(amt) => setEntries((rows) => rows.map((r) => (r.vendorId === e.vendorId ? { ...r, amount: amt } : r)))}
                  onRemove={() => setEntries((rows) => rows.filter((r) => r.vendorId !== e.vendorId))}
                />
              ))}
            </tbody>
          </table>
          <div className="flex items-center justify-between border-t p-3 text-sm">
            <span>
              Vendors: <b>{entries.length}</b>
            </span>
            <span>
              Total: <b>Rs. {moneyAmount(total)}</b>
            </span>
          </div>
        </div>
      )}

      <div className="flex justify-end">
        <Button
          onClick={submit}
          disabled={!(editing ? canUpdate : canCreate) || entries.length === 0 || entries.some((e) => e.amount <= 0) || save.isPending || update.isPending}
        >
          {save.isPending || update.isPending ? 'Saving...' : editing ? 'Save edits' : entries.length > 1 ? `Pay ${entries.length} vendors` : 'Save'}
        </Button>
      </div>
    </div>
  );
}

function FragmentRow({
  index,
  entry,
  branchId,
  open,
  onToggle,
  onAmount,
  onRemove,
}: {
  index: number;
  entry: Entry;
  branchId: string | null;
  open: boolean;
  onToggle: () => void;
  onAmount: (amount: number) => void;
  onRemove: () => void;
}) {
  return (
    <>
      <tr className="border-t">
        <td className="p-2">{index + 1}</td>
        <td className="p-2">{entry.vendorName}</td>
        <td className="p-2 text-right tabular-nums">{wholeAmount(entry.accountBalance)}</td>
        <td className="p-2 text-right">
          <Input
            inputMode="decimal"
            className="ml-auto h-8 w-28 text-right tabular-nums"
            aria-label={`Amount for ${entry.vendorName}`}
            value={entry.amount === 0 ? '' : String(entry.amount)}
            onChange={(e) => onAmount(Number(e.target.value.replace(/[^0-9.]/g, '')) || 0)}
          />
        </td>
        <td className="p-2 text-right tabular-nums">{wholeAmount(entry.accountBalance - entry.amount)}</td>
        <td className="p-2">{entry.reference}</td>
        <td className="p-2 text-right">
          <Button type="button" variant="ghost" size="sm" onClick={onToggle}>
            {open ? 'Hide invoices' : 'View invoices'}
          </Button>
          <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${entry.vendorName}`} onClick={onRemove}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={7} className="p-2">
            <Breakdown vendorId={entry.vendorId} amount={entry.amount} branchId={branchId} restored={entry.bills} />
          </td>
        </tr>
      )}
    </>
  );
}
