'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Pencil } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  Badge,
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@medicore/ui';
import { useSales, useSale, useSalePayments, useOrderBookers, useReassignOrderBooker } from '@/hooks/use-sales';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { useDocumentPdf } from '@/hooks/use-document-pdf';
import { PaymentMethod, PaymentStatus, ReturnStatus, formatPacking } from '@medicore/shared-types';
import type { Sale, SaleReturn } from '@medicore/shared-types';
import { ReturnTable } from '@/components/returns/return-table';
import { ReturnSummary } from '@/components/returns/return-summary';
import { useReturnMode } from '@/components/returns/use-return-mode';
import { FullReturnConfirm } from '@/components/returns/full-return-confirm';
import { CollapsibleCard } from '@/components/collapsible-card';
import { moneyAmount, signedMoney, wholeAmount } from '@/lib/whole-amount';
import { ReturnsSection } from '@/components/returns/returns-section';
import { useDocumentReturns } from '@/hooks/use-returns';

interface SaleDetailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sale: Sale;
  branchId: string | null;
  /** Opened from the ledger: nothing can be changed (no payment, return, edit or reassign). */
  readOnly?: boolean;
  /** The payment to mark in the Payments table (a ledger payment row). */
  highlightPaymentId?: string | null;
}

const paymentVariant: Record<PaymentStatus, 'default' | 'secondary' | 'warning'> = {
  PAID: 'default',
  PARTIAL: 'warning',
  UNPAID: 'secondary',
};

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

const METHOD_LABELS: Record<PaymentMethod, string> = {
  [PaymentMethod.CASH]: 'Cash',
  [PaymentMethod.CARD]: 'Card',
  [PaymentMethod.CREDIT]: 'Credit',
  [PaymentMethod.BANK_TRANSFER]: 'Bank transfer',
};

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** The chosen day, with the current time of day so same-day payments sort and display sensibly. */
function paymentDateTime(day: string): string {
  const now = new Date();
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, now.getHours(), now.getMinutes(), now.getSeconds()).toISOString();
}

export function SaleDetailDialog({ open, onOpenChange, sale: initialSale, branchId, readOnly = false, highlightPaymentId = null }: SaleDetailDialogProps) {
  // Prefer the live record so amount paid / status refresh right after a payment.
  const { sale: liveSale } = useSale(initialSale.id, branchId);
  const sale = liveSale ?? initialSale;
  const { payments } = useSalePayments(initialSale.id, branchId);
  const { has, isAdmin } = usePermissions();
  const { user } = useAuth();
  const { reassign, isReassigning } = useReassignOrderBooker(branchId);
  const [reassigning, setReassigning] = useState(false);
  const [newBookerId, setNewBookerId] = useState('');
  const [reassignReason, setReassignReason] = useState('');
  // Options are only needed once an admin opens the reassign form, for this sale's own branch.
  const { orderBookers } = useOrderBookers(sale.branchId, isAdmin && reassigning);
  const { updatePayment, isUpdatingPayment } = useSales(branchId);
  const { openPdf, isOpening } = useDocumentPdf();
  const netTotal = round2(sale.grandTotal - (sale.returnedTotal ?? 0));
  const outstanding = Math.max(round2(netTotal - (sale.amountPaid - (sale.refundedTotal ?? 0))), 0);
  // Written off at a cash receipt: counted in the paid total, but not money received.
  const differenceTotal = round2(payments.filter((p) => p.isDifference).reduce((s, p) => s + p.amount, 0));
  const { returns } = useDocumentReturns<SaleReturn>('sale', initialSale.id, branchId);
  const ret = useReturnMode({ kind: 'sale', doc: sale, returns }, branchId);
  const returnedQty = (batchIds: string[], free = false) =>
    returns.reduce(
      (sum, r) =>
        sum +
        r.items.reduce(
          (s, i) =>
            s +
            (free ? (i.bonusAllocations ?? []) : i.batchAllocations)
              .filter((a) => batchIds.includes(a.batchId))
              .reduce((t, a) => t + a.quantity, 0),
          0,
        ),
      0,
    );
  // Value that came back on a line (revenue + tax of the returned paid units; returned bonus units are worth nothing).
  const returnedAmount = (item: Sale['items'][number]) => {
    const batchIds = item.batchAllocations.map((a) => a.batchId);
    return returns.reduce(
      (sum, r) =>
        sum +
        r.items.reduce(
          (s, i) => s + i.batchAllocations.filter((a) => batchIds.includes(a.batchId)).reduce((t, a) => t + (a.total ?? 0), 0),
          0,
        ),
      0,
    );
  };
  // What came back on a line: paid units, plus "(+n bonus)"; empty when nothing was returned.
  const returnedText = (item: Sale['items'][number]) => {
    const batchIds = [...item.batchAllocations, ...(item.bonusAllocations ?? [])].map((a) => a.batchId);
    const paid = returnedQty(batchIds);
    const free = returnedQty(batchIds, true);
    return paid || free ? `${paid}${free ? ` (+${free} bonus)` : ''}` : '';
  };
  // Optional columns appear only when some line has something to show in them.
  const showBonus = sale.items.some((i) => (i.bonusQuantity ?? 0) > 0);
  const showReturn = sale.items.some((i) => returnedText(i) !== '');
  const showDiscount = sale.items.some((i) => (i.discountPercent ?? 0) > 0);
  const showTax = sale.items.some((i) => (i.taxPercent ?? 0) > 0);
  const showDescription = sale.items.some((i) => !!i.productDescription);
  const showPacking = sale.items.some((i) => !!i.packing);
  const router = useRouter();
  // Editable only while no payment or return exists; the server decides and says why when it is not.
  // ...and only by the sale's Order Booker or an admin.
  const canEdit = !readOnly && sale.isEditable === true && has('sales:edit_return') && (isAdmin || sale.orderBookerId === user?.userId);
  const lockNote = !readOnly && sale.isEditable === false ? sale.lockReason : undefined;
  const canReturn = !readOnly && sale.returnStatus !== ReturnStatus.FULL && has('sales:edit_return');

  // Bring the highlighted payment into view once the payments have loaded.
  useEffect(() => {
    if (highlightPaymentId && payments.length > 0) {
      const t = setTimeout(() => document.querySelector('.payment-highlight')?.scrollIntoView({ block: 'center' }), 50);
      return () => clearTimeout(t);
    }
  }, [highlightPaymentId, payments]);
  // What the user typed, tied to the balance it was typed against: once a payment or return changes the outstanding,
  // the box follows the new balance again instead of keeping a stale amount.
  const [typedAmount, setTypedAmount] = useState<{ outstanding: number; value: number } | null>(null);
  const paymentAmount = typedAmount?.outstanding === outstanding ? typedAmount.value : Math.round(outstanding);
  const setPaymentAmount = (value: number) => setTypedAmount({ outstanding, value });
  const [method, setMethod] = useState<PaymentMethod>(sale.paymentMethod ?? PaymentMethod.CASH);
  const [paymentDay, setPaymentDay] = useState<string>(todayIso());
  const [reference, setReference] = useState('');
  const [confirmFullReturn, setConfirmFullReturn] = useState(false);

  const handleSavePayment = async () => {
    if (paymentAmount <= 0 || paymentAmount > outstanding + 0.5) return;
    await updatePayment(sale.id, {
      paymentStatus: sale.paymentStatus,
      amountPaid: round2(sale.amountPaid + paymentAmount),
      method,
      paymentDate: paymentDateTime(paymentDay),
      reference: reference.trim() || undefined,
    });
    setTypedAmount(null);
    setReference('');
    setPaymentDay(todayIso());
  };

  const invalidAmount = paymentAmount <= 0 || paymentAmount > outstanding + 0.5;

  const handleViewPdf = () => {
    const query = branchId ? `?branchId=${branchId}` : '';
    void openPdf(`/sales/${sale.id}/pdf${query}`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent expandable className="flex max-h-[95vh] min-h-[85vh] max-w-3xl flex-col overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {sale.invoiceNumber}
            {sale.items.some((i) => i.fromChallan) && <Badge variant="secondary" title="Has delivery challan items">DC</Badge>}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Name, location and order booker sit close together; the gaps below this block stay roomy. */}
          <div className="-mt-1 space-y-0.5">
          {readOnly && <p className="text-sm text-muted-foreground">Opened from the ledger. View only: nothing can be changed here.</p>}
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="text-xl font-bold capitalize text-foreground">{sale.customerName ?? 'Walk-in customer'}</span>
            <span>·</span>
            <span>{new Date(sale.saleDate).toLocaleDateString()}</span>
            <Badge variant="outline">{sale.paymentMethod}</Badge>
            <Badge variant={paymentVariant[sale.paymentStatus]}>{sale.paymentStatus}</Badge>
            {(sale.advanceApplied ?? 0) > 0 && <Badge variant="secondary">Paid from advance</Badge>}
            {sale.returnStatus === ReturnStatus.PARTIAL && <Badge variant="warning">Partially returned</Badge>}
            {sale.returnStatus === ReturnStatus.FULL && <Badge variant="secondary">Fully returned</Badge>}
          </div>
          {(sale.customerAddress || sale.customerCity || sale.customerTerritory) && (
            <p className="flex flex-wrap gap-x-4 gap-y-0 text-base font-bold capitalize leading-snug text-foreground" data-testid="customer-location">
              {sale.customerAddress && <span><span className="font-bold text-muted-foreground">Address:</span> {sale.customerAddress}</span>}
              {sale.customerCity && <span><span className="font-bold text-muted-foreground">City:</span> {sale.customerCity}</span>}
              {sale.customerTerritory && <span><span className="font-bold text-muted-foreground">Territory:</span> {sale.customerTerritory}</span>}
            </p>
          )}

          {(sale.customerPhone || sale.customerLicenseNumber || sale.customerLicenseExpiry) && (
            <p className="flex flex-wrap gap-x-4 text-sm text-muted-foreground" data-testid="customer-license">
              {sale.customerPhone && <span>Phone: <span className="text-foreground">{sale.customerPhone}</span></span>}
              {sale.customerLicenseNumber && <span>License #: <span className="text-foreground">{sale.customerLicenseNumber}</span></span>}
              {sale.customerLicenseExpiry && (
                <span>License Exp: <span className="text-foreground">{new Date(sale.customerLicenseExpiry).toLocaleDateString('en-GB')}</span></span>
              )}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>
              <span className="text-muted-foreground">Order Booker:</span>{' '}
              <span className="font-medium">{sale.orderBookerName ?? '—'}</span>
            </span>
            {isAdmin && !reassigning && !readOnly && (
              <Button variant="ghost" size="sm" className="h-6 px-2" onClick={() => setReassigning(true)}>
                Reassign
              </Button>
            )}
          </div>
          </div>
          {isAdmin && reassigning && (
            <div className="flex flex-wrap items-end gap-2 rounded-lg border p-3">
              <div className="w-52 space-y-1">
                <Label className="text-xs text-muted-foreground">New Order Booker</Label>
                <Select value={newBookerId} onValueChange={setNewBookerId}>
                  <SelectTrigger aria-label="New Order Booker">
                    <SelectValue placeholder="Select Order Booker" />
                  </SelectTrigger>
                  <SelectContent>
                    {orderBookers
                      .filter((o) => o.id !== sale.orderBookerId)
                      .map((o) => (
                        <SelectItem key={o.id} value={o.id}>
                          {o.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="min-w-[10rem] flex-1 space-y-1">
                <Label className="text-xs text-muted-foreground">Reason (optional)</Label>
                <Input value={reassignReason} maxLength={300} onChange={(e) => setReassignReason(e.target.value)} />
              </div>
              <Button
                size="sm"
                disabled={!newBookerId || isReassigning}
                onClick={async () => {
                  try {
                    await reassign({ id: sale.id, dto: { orderBookerId: newBookerId, reason: reassignReason.trim() || undefined } });
                    setReassigning(false);
                    setNewBookerId('');
                    setReassignReason('');
                  } catch {
                    // The mutation already toasted the error; keep the form open.
                  }
                }}
              >
                {isReassigning ? 'Saving...' : 'Reassign'}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setReassigning(false)}>
                Cancel
              </Button>
            </div>
          )}

          {ret.active ? (
            <ReturnTable ret={ret} />
          ) : (
          <div className="overflow-x-auto rounded-lg border">
            <Table className="[&_th]:h-8 [&_th]:px-2 [&_td]:px-2 [&_td]:py-1 [&_td]:leading-tight [&_td]:text-xs [&_th]:text-xs">
              <TableHeader>
                <TableRow>
                  <TableHead>SR#</TableHead>
                  <TableHead>Item</TableHead>
                  {showDescription && <TableHead>Description</TableHead>}
                  {showPacking && <TableHead>Packing</TableHead>}
                  <TableHead>Batch #</TableHead>
                  <TableHead>Expiry</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  {showBonus && <TableHead className="text-right">Bonus</TableHead>}
                  {showReturn && <TableHead className="text-right">Return</TableHead>}
                  <TableHead className="text-right">Rate</TableHead>
                  <TableHead className="text-right">Gross Amount</TableHead>
                  {showDiscount && <TableHead className="text-right">Disc %</TableHead>}
                  {showTax && <TableHead className="text-right">Tax %</TableHead>}
                  <TableHead className="text-right">Net Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sale.items.map((item, i) => (
                  // A line with a discount, a bonus or an unusual price (not TP, not the customer's last price) is highlighted.
                  <TableRow key={i} className={(item.discountPercent ?? 0) > 0 || (item.bonusQuantity ?? 0) > 0 || item.priceFlagged ? 'bg-amber-100/70 hover:bg-amber-100 dark:bg-amber-400/15 dark:hover:bg-amber-400/20' : undefined}>
                    <TableCell className="text-muted-foreground">{i + 1}</TableCell>
                    <TableCell className="font-medium">
                      {item.productName}
                      {item.fromChallan && <Badge variant="secondary" className="ml-2" title="From a delivery challan">DC</Badge>}
                    </TableCell>
                    {showDescription && <TableCell className="text-muted-foreground">{item.productDescription ?? ''}</TableCell>}
                    {showPacking && <TableCell className="whitespace-nowrap">{formatPacking(item.packing)}</TableCell>}
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {item.batchAllocations
                        .map((a) =>
                          item.batchAllocations.length > 1 ? `${a.batchNumber} (${a.quantity})` : a.batchNumber,
                        )
                        .join(', ')}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {[...new Set(item.batchAllocations.map((a) => new Date(a.expiryDate).toLocaleDateString('en-GB')))].join(', ')}
                    </TableCell>
                    <TableCell className="text-right">{item.quantity}</TableCell>
                    {showBonus && <TableCell className="text-right">{item.bonusQuantity || '—'}</TableCell>}
                    {showReturn && <TableCell className="text-right">{returnedText(item) || '—'}</TableCell>}
                    <TableCell className="text-right">{moneyAmount(item.unitPrice)}</TableCell>
                    <TableCell className="text-right">{moneyAmount(item.quantity * item.unitPrice)}</TableCell>
                    {showDiscount && <TableCell className="text-right">{item.discountPercent ? item.discountPercent : '—'}</TableCell>}
                    {showTax && <TableCell className="text-right">{item.taxPercent ? item.taxPercent : '—'}</TableCell>}
                    <TableCell className="text-right font-medium">{moneyAmount(item.lineTotal - returnedAmount(item))}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          )}
          {ret.active && <ReturnSummary ret={ret} />}

          <div className="ml-auto max-w-xs space-y-1 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span>{moneyAmount(sale.subtotal)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Discount</span><span>{signedMoney('-', sale.discountTotal)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Tax</span><span>{signedMoney('+', sale.taxTotal)}</span></div>
            <div className="flex justify-between font-semibold border-t pt-1"><span>Grand total</span><span>{wholeAmount(sale.grandTotal)}</span></div>
            {(sale.returnedTotal ?? 0) > 0 && (
              <>
                <div className="flex justify-between"><span className="text-muted-foreground">Returned</span><span>{signedMoney('-', sale.returnedTotal ?? 0)}</span></div>
                <div className="flex justify-between font-semibold"><span>Net total</span><span>{moneyAmount(netTotal)}</span></div>
              </>
            )}
            {/* Only present when this customer is set to show it (Customers > Show outstanding balance on invoice). */}
            {sale.customerOutstandingBalance !== undefined && (
              <>
                <div className="flex justify-between border-t pt-1"><span className="text-muted-foreground">Previous balance</span><span>{wholeAmount(sale.customerPreviousBalance ?? 0)}</span></div>
                <div className="flex justify-between font-bold"><span>Accumulative balance</span><span>{wholeAmount(sale.customerOutstandingBalance)}</span></div>
              </>
            )}
            {/* Only on an invoice that was paid from the customer's advance: what is left of it. */}
            {sale.customerAdvanceBalance !== undefined && (
              <div className="flex justify-between border-t pt-1 font-bold">
                <span>Remaining advance</span>
                <span>{moneyAmount(sale.customerAdvanceBalance)}</span>
              </div>
            )}
          </div>

          {sale.notes && (
            <p className="text-sm">
              <span className="text-muted-foreground">Remarks:</span> {sale.notes}
            </p>
          )}

          <CollapsibleCard title="Payments" summary={payments.length > 0 ? `${payments.length} ${payments.length === 1 ? 'payment' : 'payments'}` : undefined}>
            {payments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No payments yet</p>
            ) : (
              <div className="rounded-lg border">
                <Table className="[&_th]:h-8 [&_th]:px-2 [&_td]:px-2 [&_td]:py-1 [&_td]:leading-tight">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Payment ID</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Amount</TableHead>
                      <TableHead>Method</TableHead>
                      <TableHead>Reference #</TableHead>
                      <TableHead>Recorded by</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {payments.map((payment) => (
                      <TableRow
                        key={payment.id}
                        className={
                          payment.id === highlightPaymentId
                            ? 'payment-highlight bg-primary/10 [&>td:first-child]:border-l-4 [&>td:first-child]:border-primary'
                            : undefined
                        }
                      >
                        <TableCell className="text-sm">
                          {payment.paymentNumber ? (
                            <Link href={`/accounting/receipts?open=${payment.id}`} className="text-primary hover:underline">
                              {payment.paymentNumber}
                            </Link>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-sm">{new Date(payment.paymentDate).toLocaleDateString()}</TableCell>
                        <TableCell className="tabular-nums">{payment.isRefund ? '-' : ''}{wholeAmount(payment.amount)}</TableCell>
                        <TableCell className="text-sm">
                          {payment.isRefund
                            ? `Refund${payment.method ? ` · ${METHOD_LABELS[payment.method]}` : ''}`
                            : payment.isDifference
                            ? (
                                <>
                                  Difference (Sales Difference)
                                  {payment.expenseId && (
                                    <>
                                      {' · '}
                                      <Link href={`/accounting/expenses?open=${payment.expenseId}`} className="text-primary hover:underline">
                                        Expense {payment.expenseNumber ?? ''}
                                      </Link>
                                    </>
                                  )}
                                </>
                              )
                            : payment.isAdvance
                            ? 'Paid from advance'
                            : payment.isInitial
                            ? `Paid at sale${payment.method ? ` · ${METHOD_LABELS[payment.method]}` : ''}`
                            : payment.method
                              ? METHOD_LABELS[payment.method]
                              : '—'}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">{payment.reference ?? '—'}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{payment.recordedBy ?? '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CollapsibleCard>

          <ReturnsSection kind="sale" docId={sale.id} branchId={branchId} returns={returns} />

          {!ret.active && has('sales:edit_return') && (
            <div className="space-y-1.5 rounded-lg border p-3 bg-muted/30">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">{differenceTotal > 0 ? 'Received' : 'Total paid'}</span>
                <span>{wholeAmount(sale.amountPaid - differenceTotal)}</span>
              </div>
              {differenceTotal > 0 && (
                <>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Difference (written off)</span>
                    <span>{moneyAmount(differenceTotal)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Total settled</span>
                    <span>{wholeAmount(sale.amountPaid)}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between text-sm font-bold">
                <span>Balance due</span>
                <span>{wholeAmount(outstanding)}</span>
              </div>
              {outstanding <= 0.01 ? (
                <p className="text-sm text-muted-foreground">This invoice is fully paid.</p>
              ) : readOnly || !isAdmin ? null : (
                <div className="space-y-1">
                  <Label className="text-xs">Record a payment</Label>
                  <div className="flex gap-2">
                    <Input
                      className="h-8"
                      type="number"
                      min="0"
                      step="1"
                      value={paymentAmount}
                      onChange={(e) => setPaymentAmount(Number(e.target.value))}
                    />
                    <Button type="button" variant="outline" size="sm" className="h-8" onClick={() => setPaymentAmount(Math.round(outstanding))}>
                      Full amount
                    </Button>
                  </div>
                  {paymentAmount > outstanding + 0.5 && (
                    <p className="text-xs text-destructive">Amount cannot exceed the outstanding {wholeAmount(outstanding)}.</p>
                  )}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <div className="space-y-1">
                      <Label className="text-xs">Payment method *</Label>
                      <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethod)}>
                        <SelectTrigger className="h-8">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={PaymentMethod.CASH}>Cash</SelectItem>
                          <SelectItem value={PaymentMethod.CARD}>Card</SelectItem>
                          <SelectItem value={PaymentMethod.BANK_TRANSFER}>Bank transfer</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Date</Label>
                      <Input className="h-8" type="date" max={todayIso()} value={paymentDay} onChange={(e) => setPaymentDay(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Reference # (optional)</Label>
                      <Input className="h-8" value={reference} onChange={(e) => setReference(e.target.value)} />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {ret.active ? (
          <DialogFooter>
            <Button variant="outline" onClick={ret.cancel} disabled={ret.isCreating}>Cancel</Button>
            <Button onClick={ret.confirm} disabled={!ret.canConfirm}>
              {ret.isCreating ? 'Saving...' : 'Confirm return'}
            </Button>
          </DialogFooter>
        ) : (
        <>
        {lockNote && <p className="text-xs text-muted-foreground">Not editable: {lockNote}</p>}
        {/* One row when it fits: the invoice's actions on the left, Close / pay on the right. When the dialog is too narrow the right group drops to its own row, still right-aligned. */}
        <DialogFooter className="mt-auto flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:space-x-0 sm:pt-6">
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <Button
                variant="outline"
                onClick={() => {
                  onOpenChange(false);
                  router.push(`/sales/${sale.id}/edit?branchId=${sale.branchId}`);
                }}
              >
                <Pencil />
                Edit
              </Button>
            )}
            {canReturn && (
              <Button variant="outline" onClick={ret.start}>
                Return items
              </Button>
            )}
            <Button variant="outline" onClick={handleViewPdf} disabled={isOpening}>
              {isOpening ? 'Preparing...' : 'Sale Invoice'}
            </Button>
            {canReturn && ret.canFullReturn && (
              <Button
                variant="outline"
                className="border-destructive text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => setConfirmFullReturn(true)}
              >
                Full Return
              </Button>
            )}
          </div>
          <div className="flex items-center justify-end gap-2 sm:ml-auto">
            <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
            {!readOnly && isAdmin && outstanding > 0.01 && (
              <Button onClick={handleSavePayment} disabled={isUpdatingPayment || invalidAmount || !paymentDay}>
                {isUpdatingPayment ? 'Saving...' : 'Record payment'}
              </Button>
            )}
          </div>
        </DialogFooter>
        </>
        )}
      </DialogContent>
      <FullReturnConfirm
        open={confirmFullReturn}
        onOpenChange={setConfirmFullReturn}
        documentNumber={sale.invoiceNumber}
        isPending={ret.isCreating}
        onConfirm={async () => {
          await ret.fullReturn();
          setConfirmFullReturn(false);
        }}
      />
    </Dialog>
  );
}
