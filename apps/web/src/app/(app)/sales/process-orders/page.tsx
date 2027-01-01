'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  FilterPanel,
} from '@medicore/ui';
import { PageHeader } from '@/components/layout/page-header';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import { BranchFilter } from '@/components/branch-filter';
import { useBranchFilter } from '@/hooks/use-branch-filter';
import { usePermissions } from '@/hooks/use-permissions';
import { useProducts } from '@/hooks/use-products';
import { useUrlState } from '@/hooks/use-url-state';
import {
  usePendingOrderSummary,
  usePendingOrders,
  usePendingOrdersPreview,
  useFixOrderQuantity,
  useProcessOrders,
  useRemoveOrderItems,
  useSale,
  useUpdateOrderPrices,
} from '@/hooks/use-sales';
import { moneyAmount, priceAmount, roundPrice, wholeAmount } from '@/lib/whole-amount';
import { SaleStatus, dealerPriceFromCp, formatPacking } from '@medicore/shared-types';
import type { Sale } from '@medicore/shared-types';
import { customerLabel } from '@/lib/party-label';

/** Calendar day in Pakistan time (UTC+5, no DST), matching the SSR page. */
const karachiToday = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);

/**
 * The lines of an order, with the same fields as the invoice: Item, Packing, Batch # and Expiry always; Bonus, Disc % and Tax %
 * only when some line has them; then Rate, Gross Amount and Net Amount.
 */
/** Green when the rate is above the price the customer last paid for the product, red when below; none when equal or there is no last price. */
const rateTone = (price: number, last?: number) => (last === undefined || price === last ? undefined : price > last ? 'up' : 'down');
const TONE_BOX = {
  up: 'bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-300',
  down: 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300',
} as const;
const TONE_INPUT = {
  up: 'border-green-600 bg-green-50 text-green-800 dark:bg-green-500/10 dark:text-green-300',
  down: 'border-red-600 bg-red-50 text-red-800 dark:bg-red-500/10 dark:text-red-300',
} as const;

/** `edit`: the Rate of each line becomes a box (a pending order's price can be changed before it is confirmed). */
function OrderLinesTable({
  items,
  edit,
  remove,
  fixQty,
}: {
  items: Sale['items'];
  /** Out-of-stock lines (an offline booking whose stock ran out) get a checkbox so they can be deleted. */
  remove?: { checked: Set<number>; onToggle: (index: number) => void };
  /** An out-of-stock line shows what is left and lets the admin lower the quantity to it. */
  fixQty?: { busy: boolean; onSave: (index: number, quantity: number) => void };
  edit?: { values: Record<number, string>; onChange: (index: number, value: string) => void; errors?: Record<number, string> };
}) {
  const showBonus = items.some((i) => (i.bonusQuantity ?? 0) > 0);
  const showDiscount = items.some((i) => (i.discountPercent ?? 0) > 0);
  const showTax = items.some((i) => (i.taxPercent ?? 0) > 0);
  const showDescription = items.some((i) => i.productDescription);
  const expiryOf = (item: Sale['items'][number]) =>
    [...new Set(item.batchAllocations.map((a) => new Date(a.expiryDate).toLocaleDateString('en-GB')))].join(', ');
  return (
    <Table className="[&_th]:h-8 [&_th]:px-2 [&_td]:px-2 [&_td]:py-1 [&_td]:text-xs [&_th]:text-xs">
      <TableHeader>
        <TableRow>
          {remove && <TableHead className="w-8" />}
          <TableHead>SR#</TableHead>
          <TableHead>Item</TableHead>
          {showDescription && <TableHead>Description</TableHead>}
          <TableHead>Packing</TableHead>
          <TableHead>Batch #</TableHead>
          <TableHead>Expiry</TableHead>
          <TableHead className="text-right">Qty</TableHead>
          {showBonus && <TableHead className="text-right">Bonus</TableHead>}
          <TableHead className="text-right">Rate</TableHead>
          <TableHead className="text-right">Gross Amount</TableHead>
          {showDiscount && <TableHead className="text-right">Disc %</TableHead>}
          {showTax && <TableHead className="text-right">Tax %</TableHead>}
          <TableHead className="text-right">Net Amount</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item, i) => (
          <TableRow key={`${item.productId}-${i}`} className={highlightClass(item)}>
            {remove && (
              <TableCell>
                <Checkbox
                  className="size-4 border-2 border-red-600 bg-white data-[state=checked]:bg-red-600 data-[state=checked]:text-white"
                  aria-label={`Select ${item.productName}`}
                  checked={remove.checked.has(i)}
                  onCheckedChange={() => remove.onToggle(i)}
                />
              </TableCell>
            )}
            <TableCell className="text-muted-foreground">{i + 1}</TableCell>
            <TableCell className="font-medium">{item.productName}</TableCell>
            {showDescription && <TableCell className="text-muted-foreground">{item.productDescription ?? ''}</TableCell>}
            <TableCell className="whitespace-nowrap">{formatPacking(item.packing) || '—'}</TableCell>
            <TableCell className="whitespace-nowrap text-muted-foreground">
              {item.batchAllocations.map((a) => a.batchNumber).join(', ')}
            </TableCell>
            <TableCell className="whitespace-nowrap">{expiryOf(item)}</TableCell>
            <TableCell className="text-right">
              {item.outOfStock && fixQty ? (
                <QtyFixer item={item} busy={fixQty.busy} onSave={(q) => fixQty.onSave(i, q)} />
              ) : (
                item.quantity
              )}
            </TableCell>
            {showBonus && <TableCell className="text-right">{item.bonusQuantity || '—'}</TableCell>}
            <TableCell className="text-right">
              {edit ? (
                <>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    aria-label={`Rate for ${item.productName}`}
                    aria-invalid={!!edit.errors?.[i]}
                    title={item.lastPrice !== undefined ? `Last price ${moneyAmount(item.lastPrice)}` : undefined}
                    className={`ml-auto h-7 w-20 text-right text-xs ${
                      edit.errors?.[i] ? 'border-destructive' : (() => {
                        const tone = rateTone(Number(edit.values[i] ?? item.unitPrice), item.lastPrice);
                        return tone ? TONE_INPUT[tone] : '';
                      })()
                    }`}
                    value={edit.values[i] ?? String(item.unitPrice)}
                    onChange={(e) => edit.onChange(i, e.target.value)}
                  />
                  {edit.errors?.[i] && <p className="mt-0.5 text-xs font-normal text-destructive">{edit.errors[i]}</p>}
                </>
              ) : (
                (() => {
                  const tone = rateTone(item.unitPrice, item.lastPrice);
                  return tone ? (
                    <span
                      className={`inline-block rounded px-1.5 py-0.5 ${TONE_BOX[tone]}`}
                      title={`Last price ${moneyAmount(item.lastPrice ?? 0)}`}
                    >
                      {moneyAmount(item.unitPrice)}
                    </span>
                  ) : (
                    moneyAmount(item.unitPrice)
                  );
                })()
              )}
            </TableCell>
            <TableCell className="text-right">{moneyAmount(item.quantity * item.unitPrice)}</TableCell>
            {showDiscount && <TableCell className="text-right">{item.discountPercent ? item.discountPercent : '—'}</TableCell>}
            {showTax && <TableCell className="text-right">{item.taxPercent ? item.taxPercent : '—'}</TableCell>}
            <TableCell className="text-right font-medium">{moneyAmount(item.lineTotal)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Out-of-stock line: the booked quantity, how many are left, and a box (starting at what is left) to lower it to. */
function QtyFixer({ item, busy, onSave }: { item: Sale['items'][number]; busy: boolean; onSave: (quantity: number) => void }) {
  const left = item.availableQuantity ?? 0;
  const [qty, setQty] = useState(String(Math.min(left, item.quantity) || ''));
  return (
    <div className="flex flex-col items-end gap-1 font-normal">
      <span>
        Booked {item.quantity} · <b>{left} in stock</b>
      </span>
      {left > 0 && (
        <span className="flex items-center gap-1">
          <Input
            type="number"
            min={1}
            max={Math.min(left, item.quantity)}
            aria-label={`Quantity for ${item.productName}`}
            className="h-7 w-16 bg-white text-right text-xs text-foreground"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
          />
          <Button size="sm" className="h-7 px-2 text-xs" disabled={busy || !Number(qty) || Number(qty) > Math.min(left, item.quantity)} onClick={() => onSave(Number(qty))}>
            Set qty
          </Button>
        </span>
      )}
    </div>
  );
}

/** A line with a discount, a bonus or an unusual price (not the TP, not the customer's last price) is highlighted and bold. */
const highlightClass = (item: { discountPercent?: number; bonusQuantity?: number; priceFlagged?: boolean; outOfStock?: boolean }) =>
  item.outOfStock
    ? 'bg-red-100 font-semibold text-red-700 hover:bg-red-100 dark:bg-red-500/15 dark:text-red-300'
    : (item.discountPercent ?? 0) > 0 || (item.bonusQuantity ?? 0) > 0 || item.priceFlagged
    ? 'bg-amber-100/70 font-semibold hover:bg-amber-100 dark:bg-amber-400/15 dark:hover:bg-amber-400/20'
    : undefined;

const money = (n: number) => moneyAmount(n);
const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Karachi' });

export default function ProcessOrdersPage() {
  return (
    <PageAccessGuard requires="process_orders:read">
      <Suspense fallback={null}>
        <Content />
      </Suspense>
    </PageAccessGuard>
  );
}

function Content() {
  const url = useUrlState();
  const branchFilter = useBranchFilter(url.get('branch'));
  const date = url.get('date') || karachiToday();
  const bookerId = url.get('booker');
  const { bookers, isLoading, error } = usePendingOrderSummary(date, branchFilter.branchId);
  const booker = bookers.find((b) => b.orderBookerId === bookerId);

  return (
    <div>
      <PageHeader back={{ href: '/sales', label: 'Back to Sales' }} title="Process Orders" description="Confirm or reject the orders placed by each Order Booker." />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <FilterPanel activeCount={url.get('date') || bookerId ? 1 : 0}>
          <Input
            type="date"
            aria-label="Order date"
            className="w-44"
            value={date}
            max={karachiToday()}
            onChange={(e) => url.set({ date: e.target.value || null, booker: null })}
          />
          <BranchFilter filter={branchFilter} />
          <Button
            disabled={!((url.get('date') || bookerId))} variant="outline" size="sm" onClick={() => url.set({ date: null, booker: null })}>
            Clear filters
          </Button>
        </FilterPanel>
      </div>

      {error ? (
        <Alert variant="destructive">Could not load pending orders.</Alert>
      ) : isLoading ? (
        <p className="text-sm text-muted-foreground">Loading...</p>
      ) : booker ? (
        <BookerOrders
          date={date}
          booker={booker}
          branchId={branchFilter.branchId}
          onBack={() => url.set({ booker: null })}
        />
      ) : bookerId ? (
        // The booker's last order was just processed, so there is nothing left to show.
        <BackToList onBack={() => url.set({ booker: null })} />
      ) : bookers.length === 0 ? (
        <p className="text-sm text-muted-foreground">No pending orders for this date.</p>
      ) : (
        <div className="max-w-xl rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order Booker</TableHead>
                <TableHead className="text-right">Order Count</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {bookers.map((b) => (
                <TableRow
                  key={b.orderBookerId}
                  className="cursor-pointer"
                  onClick={() => url.set({ booker: b.orderBookerId })}
                >
                  <TableCell className="font-medium">{b.orderBookerName}</TableCell>
                  <TableCell className="text-right">{b.count}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

function BackToList({ onBack }: { onBack: () => void }) {
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">No pending orders left for this Order Booker.</p>
      <Button variant="outline" size="sm" onClick={onBack}>
        <ArrowLeft className="mr-1 h-4 w-4" /> Order Bookers
      </Button>
    </div>
  );
}

function BookerOrders({
  date,
  booker,
  branchId,
  onBack,
}: {
  date: string;
  booker: { orderBookerId: string; orderBookerName: string };
  branchId: string | null;
  onBack: () => void;
}) {
  const { orders, isLoading } = usePendingOrders(date, booker.orderBookerId, branchId);
  const { confirmOrders, rejectOrders, isProcessing } = useProcessOrders(branchId);
  const [picked, setSelected] = useState<Set<string>>(new Set());
  const [action, setAction] = useState<'confirm' | 'reject' | null>(null);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  // Orders (with a customer advance) the admin chose to confirm without paying from the advance.
  const [noAdvance, setNoAdvance] = useState<Set<string>>(new Set());

  // Only orders still in the list count as selected (others were processed, or the day changed).
  const selected = useMemo(() => {
    const ids = new Set(orders.map((o) => o.id));
    return new Set([...picked].filter((id) => ids.has(id)));
  }, [picked, orders]);

  const allSelected = orders.length > 0 && selected.size === orders.length;
  const headerState = allSelected ? true : selected.size > 0 ? 'indeterminate' : false;
  const toggle = (id: string) =>
    setSelected(() => {
      const next = new Set(selected);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(orders.map((o) => o.id)));

  const run = async () => {
    if (!action) return;
    const ids = [...selected];
    try {
      await (action === 'confirm'
        ? confirmOrders({ saleIds: ids, noAdvanceSaleIds: ids.filter((id) => noAdvance.has(id)) })
        : rejectOrders(ids));
      setSelected(new Set());
    } catch {
      // The mutation already toasted the error; the selection stays so the admin can retry.
    } finally {
      setAction(null);
    }
  };

  // The selected orders whose customer has an advance: the admin decides, order by order, whether it pays them.
  const advanceOrders = orders.filter((o) => selected.has(o.id) && o.advanceWouldCover !== undefined);
  const toggleNoAdvance = (id: string) =>
    setNoAdvance((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const day = date === karachiToday() ? "Today's" : `${date}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" size="sm" onClick={onBack}>
          <ArrowLeft className="mr-1 h-4 w-4" /> Order Bookers
        </Button>
        <h2 className="text-base font-semibold">
          {booker.orderBookerName} — {day} Orders
        </h2>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-muted-foreground">
          {selected.size} {selected.size === 1 ? 'order' : 'orders'} selected
        </span>
        <Button size="sm" disabled={selected.size === 0 || isProcessing} onClick={() => {
            setNoAdvance(new Set());
            setAction('confirm');
          }}>
          Confirm Selected
        </Button>
        <Button
          size="sm"
          variant="destructive"
          disabled={selected.size === 0 || isProcessing}
          onClick={() => setAction('reject')}
        >
          Reject Selected
        </Button>
        <Button size="sm" variant="outline" disabled={orders.length === 0} onClick={() => setPreviewOpen(true)}>
          Preview
        </Button>
      </div>

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  aria-label="Select all"
                  checked={headerState}
                  disabled={orders.length === 0}
                  onCheckedChange={toggleAll}
                />
              </TableHead>
              <TableHead>Order Number</TableHead>
              <TableHead>Time</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Items</TableHead>
              <TableHead className="text-right">Total</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={6} className="text-muted-foreground">
                  Loading...
                </TableCell>
              </TableRow>
            ) : (
              orders.map((o) => (
                <TableRow key={o.id}>
                  <TableCell>
                    <Checkbox
                      aria-label={`Select ${o.orderNumber}`}
                      checked={selected.has(o.id)}
                      onCheckedChange={() => toggle(o.id)}
                    />
                  </TableCell>
                  <TableCell>
                    <button
                      type="button"
                      className="font-medium text-primary underline-offset-4 hover:underline"
                      onClick={() => setViewingId(o.id)}
                    >
                      {o.orderNumber}
                    </button>
                  </TableCell>
                  <TableCell>{timeOf(o.placedAt)}</TableCell>
                  <TableCell>
                    {o.customerName ?? 'Walk-in customer'}
                    {o.advanceWouldCover !== undefined && (
                      <span
                        className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary"
                        title="This customer has an advance. Confirming pays the invoice from it."
                      >
                        {o.advanceWouldCover >= o.grandTotal - 0.005
                          ? 'Paid from advance'
                          : `Advance ${moneyAmount(o.advanceWouldCover)} applied`}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    {o.itemCount} {o.itemCount === 1 ? 'item' : 'items'}
                  </TableCell>
                  <TableCell className="text-right">{money(o.grandTotal)}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={action !== null} onOpenChange={(open) => !open && !isProcessing && setAction(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{action === 'confirm' ? 'Confirm orders' : 'Reject orders'}</DialogTitle>
            <DialogDescription>
              {action === 'confirm'
                ? `Confirm ${selected.size} ${selected.size === 1 ? 'order' : 'orders'}? Each gets an invoice number and appears on the Sales page.`
                : `Reject ${selected.size} ${selected.size === 1 ? 'order' : 'orders'}? The stock goes back to its batches and the orders are removed. This cannot be undone.`}
            </DialogDescription>
          </DialogHeader>
          {action === 'confirm' && advanceOrders.length > 0 && (
            <div className="space-y-2 rounded-md border bg-primary/5 p-3">
              <p className="text-sm font-medium">
                {advanceOrders.length === 1 ? 'This customer has' : 'These customers have'} an advance on account. Tick an order to
                adjust the advance in its invoice.
              </p>
              {advanceOrders.map((o) => (
                <label key={o.id} className="flex cursor-pointer items-start gap-2 text-sm">
                  <Checkbox
                    className="mt-0.5"
                    checked={!noAdvance.has(o.id)}
                    onCheckedChange={() => toggleNoAdvance(o.id)}
                    aria-label={`Adjust advance in ${o.orderNumber}`}
                  />
                  <span>
                    <span className="font-medium">{o.orderNumber}</span> · {o.customerName ?? 'Customer'}
                    <span className="block text-xs text-muted-foreground">
                      Advance {moneyAmount(o.customerAdvance ?? o.advanceWouldCover ?? 0)}. Adjusts{' '}
                      {wholeAmount(o.advanceWouldCover ?? 0)} of the {wholeAmount(o.grandTotal)} invoice.
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAction(null)} disabled={isProcessing}>
              Cancel
            </Button>
            <Button variant={action === 'reject' ? 'destructive' : 'default'} onClick={run} disabled={isProcessing}>
              {isProcessing ? 'Processing...' : action === 'confirm' ? 'Yes, confirm' : 'Yes, reject'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <OrderDetailDialog id={viewingId} branchId={branchId} onClose={() => setViewingId(null)} />
      <OrdersPreviewDialog
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title={`${booker.orderBookerName} — ${day} Orders`}
        date={date}
        orderBookerId={booker.orderBookerId}
        branchId={branchId}
      />
    </div>
  );
}

/** Every pending order of the booker with its lines, as one scrollable report. */
function OrdersPreviewDialog({
  open,
  onClose,
  title,
  date,
  orderBookerId,
  branchId,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  date: string;
  orderBookerId: string;
  branchId: string | null;
}) {
  const { sales, isLoading } = usePendingOrdersPreview(date, orderBookerId, branchId, open);
  const itemCount = sales.reduce((sum, s) => sum + s.items.length, 0);
  const grandTotal = sales.reduce((sum, s) => sum + s.grandTotal, 0);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {isLoading
              ? 'Loading...'
              : `${sales.length} ${sales.length === 1 ? 'order' : 'orders'} · ${itemCount} ${itemCount === 1 ? 'item' : 'items'} · ${money(grandTotal)}`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6">
          {sales.map((sale) => (
            <section key={sale.id} className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b pb-1">
                <h3 className="text-sm font-semibold">{sale.orderNumber}</h3>
                <p className="text-xs text-muted-foreground">
                  {timeOf(sale.createdAt as unknown as string)} · {sale.customerName ? customerLabel({ name: sale.customerName, territory: sale.customerTerritory }) : 'Walk-in customer'}
                </p>
              </div>
              <OrderLinesTable items={sale.items} />
              <p className="text-right text-sm">
                <span className="text-muted-foreground">Paid {money(sale.amountPaid)} · </span>
                <span className="font-semibold">Order total {money(sale.grandTotal)}</span>
              </p>
            </section>
          ))}
        </div>

        {sales.length > 0 && (
          <div className="flex flex-wrap justify-between gap-2 border-t pt-3 text-sm font-semibold">
            <span>
              {sales.length} {sales.length === 1 ? 'order' : 'orders'} · {itemCount} {itemCount === 1 ? 'item' : 'items'}
            </span>
            <span>Grand total {money(grandTotal)}</span>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Read-only view of one pending order and its lines. */
function OrderDetailDialog({
  id,
  branchId,
  onClose,
}: {
  id: string | null;
  branchId: string | null;
  onClose: () => void;
}) {
  const { sale } = useSale(id, branchId);
  const { updatePrices, isUpdating } = useUpdateOrderPrices(branchId);
  const { removeItems, isRemoving } = useRemoveOrderItems(branchId);
  const { fixQuantity, isFixing } = useFixOrderQuantity(branchId);
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [confirmReject, setConfirmReject] = useState(false);
  useEffect(() => setTicked(new Set()), [id, sale?.items.length]);
  // Rates typed in the boxes (by line); an untouched line keeps its price.
  const [typed, setTyped] = useState<Record<number, string>>({});
  useEffect(() => setTyped({}), [id, sale?.grandTotal]);
  const pending = sale?.status === SaleStatus.PENDING;
  // The lowest rate: the dealer price for an order booker, CP for an admin (as when the order was booked).
  const { isAdmin, has } = usePermissions();
  const { products } = useProducts({ branchId: sale?.branchId });
  const cpOf = useMemo(() => new Map(products.map((p) => [p.id, p.cp])), [products]);
  const errors: Record<number, string> = {};
  sale?.items.forEach((item, index) => {
    const text = typed[index];
    const cp = cpOf.get(item.productId);
    if (text === undefined || text.trim() === '' || cp === undefined) return;
    const net = (Number(text) || 0) * (1 - (item.discountPercent ?? 0) / 100);
    const floor = isAdmin ? roundPrice(cp) : dealerPriceFromCp(cp);
    if (roundPrice(net) < floor) {
      errors[index] = !isAdmin
        ? `Below dealer price (${priceAmount(floor)})`
        : has('sales:view_prices')
          ? `Below cost (${priceAmount(floor)})`
          : 'Below minimum price';
    }
  });
  const changed = sale
    ? sale.items.flatMap((item, index) => {
        const text = typed[index];
        return text !== undefined && text.trim() !== '' && Number(text) !== item.unitPrice ? [{ index, unitPrice: Number(text) }] : [];
      })
    : [];
  const savePrices = async () => {
    if (!id || changed.length === 0) return;
    try {
      await updatePrices({ id, lines: changed });
      setTyped({});
    } catch {
      // The mutation already toasted the reason (for example a price below the minimum); the boxes keep what was typed.
    }
  };
  const outOfStock = sale?.items.filter((i) => i.outOfStock).length ?? 0;
  const deleteTicked = async () => {
    if (!id || ticked.size === 0) return;
    try {
      const all = ticked.size >= (sale?.items.length ?? Infinity);
      await removeItems({ id, indexes: [...ticked] });
      setTicked(new Set());
      setConfirmReject(false);
      if (all) onClose();
    } catch {
      // The mutation already toasted the reason.
    }
  };
  return (
    <Dialog open={id !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{sale?.orderNumber ?? 'Order'}</DialogTitle>
          <DialogDescription>
            {sale
              ? `${sale.orderBookerName} · ${sale.customerName ? customerLabel({ name: sale.customerName, territory: sale.customerTerritory }) : 'Walk-in customer'} · ${timeOf(sale.createdAt as unknown as string)}`
              : 'Loading...'}
          </DialogDescription>
        </DialogHeader>
        {sale && (
          <div className="space-y-3">
            {pending && outOfStock > 0 && (
              <Alert variant="destructive">
                {outOfStock} item(s) in red are no longer in stock and need attention. {isAdmin ? 'Lower the quantity to what is in stock (Set qty), or tick them and press Delete items. The order cannot be confirmed until then.' : 'An admin must delete them before the order can be confirmed.'}
              </Alert>
            )}
            <OrderLinesTable
              items={sale.items}
              fixQty={pending && isAdmin ? { busy: isFixing, onSave: (index, quantity) => id && void fixQuantity({ id, index, quantity }).catch(() => undefined) } : undefined}
              remove={pending && isAdmin ? { checked: ticked, onToggle: (i) => setTicked((p) => { const n = new Set(p); if (!n.delete(i)) n.add(i); return n; }) } : undefined}
              edit={pending ? { values: typed, errors, onChange: (i, v) => setTyped((p) => ({ ...p, [i]: v })) } : undefined}
            />
            {pending && isAdmin && ticked.size > 0 && (
              <div className="flex justify-end">
                <Button size="sm" variant="destructive" disabled={isRemoving} onClick={() => (ticked.size >= sale.items.length ? setConfirmReject(true) : deleteTicked())}>
                  {isRemoving ? 'Deleting...' : ticked.size >= sale.items.length ? `Delete items (${ticked.size}) and reject order` : `Delete items (${ticked.size})`}
                </Button>
              </div>
            )}
            {pending && (
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground">
                  Change a rate before confirming; the customer&apos;s advance is then applied to the new total.
                </p>
                <Button size="sm" disabled={changed.length === 0 || isUpdating || Object.keys(errors).length > 0} onClick={savePrices}>
                  {isUpdating ? 'Saving...' : 'Save prices'}
                </Button>
              </div>
            )}
            <dl className="ml-auto w-56 space-y-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Subtotal</dt>
                <dd>{money(sale.subtotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Discount</dt>
                <dd>{money(sale.discountTotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Tax</dt>
                <dd>{money(sale.taxTotal)}</dd>
              </div>
              <div className="flex justify-between font-semibold">
                <dt>Total</dt>
                <dd>{money(sale.grandTotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Paid</dt>
                <dd>{money(sale.amountPaid)}</dd>
              </div>
            </dl>
            {sale.notes && <p className="text-sm text-muted-foreground">{sale.notes}</p>}
          </div>
        )}
      </DialogContent>
      <Dialog open={confirmReject} onOpenChange={(open) => !open && !isRemoving && setConfirmReject(false)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reject this order?</DialogTitle>
            <DialogDescription>
              Every item on {sale?.orderNumber} is being deleted, so the order will be rejected and removed. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={isRemoving} onClick={() => setConfirmReject(false)}>Cancel</Button>
            <Button variant="destructive" disabled={isRemoving} onClick={deleteTicked}>{isRemoving ? 'Rejecting...' : 'Yes, reject order'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
