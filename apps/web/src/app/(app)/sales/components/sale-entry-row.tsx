'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Search } from 'lucide-react';
import {
  Button,
  ComboboxWithCreate,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@medicore/ui';
import { useProductBatches, useStockCounts } from '@/hooks/use-inventory';
import { useLastSalePrices } from '@/hooks/use-sales';
import { usePermissions } from '@/hooks/use-permissions';
import { LastPriceHint } from '@/components/last-price-hint';
import { ProductDialog } from '../../products/components/product-dialog';
import type { Batch, Product } from '@medicore/shared-types';
import {
  allocateAcrossBatches,
  eligibleBatches,
  lineTotal,
  restoreStock,
  saleCost,
  saleRate,
  splitPaidAndBonus,
  usedByBatch,
  withRemainingStock,
  type SaleLine,
  type SaleRateMode,
} from './sale-line-utils';
import { useBranches } from '@/hooks/use-branches';
import { moneyAmount, priceAmount, roundPrice } from '@/lib/whole-amount';
import { ProductStatus, dealerPriceFromCp, formatPacking } from '@medicore/shared-types';

export interface EntryDraft {
  productId: string;
  batchId: string;
  quantity: string;
  bonusQuantity: string;
  unitPrice: string;
  discountPercent: string;
  taxPercent: string;
}

export const EMPTY_DRAFT: EntryDraft = {
  productId: '',
  batchId: '',
  quantity: '',
  bonusQuantity: '',
  unitPrice: '',
  discountPercent: '',
  taxPercent: '',
};

/** A committed line group loaded back into the entry row. */
export interface EditTarget {
  groupId: string;
  serial: number;
  draft: EntryDraft;
}

const IDS = {
  product: 'sale-entry-product',
  batch: 'sale-entry-batch',
  quantity: 'sale-entry-qty',
  bonusQuantity: 'sale-entry-bonus',
  unitPrice: 'sale-entry-price',
  discountPercent: 'sale-entry-disc',
  taxPercent: 'sale-entry-tax',
} as const;

const focusId = (id: string) => document.getElementById(id)?.focus();

let lineSeq = 0;

type EntryErrors = Partial<Record<'product' | 'quantity' | 'bonusQuantity' | 'unitPrice' | 'discountPercent' | 'taxPercent', string>>;

interface SaleEntryRowProps {
  products: Product[];
  branchId: string | null;
  customerId?: string;
  /** Committed lines; their quantities are held back from the stock the entry row can use. */
  lines: SaleLine[];
  /** The parent remounts this row (via key) when editing starts or ends, so it only seeds state from it. */
  editing: EditTarget | null;
  onCommit: (lines: SaleLine[], replaceGroupId: string | null) => void;
  onCancelEdit: () => void;
  /** Editing an existing sale: its original allocations, which count as available stock again. */
  restoreByBatch?: Map<string, number>;
}

export function SaleEntryRow({
  products,
  branchId,
  customerId,
  lines,
  editing,
  onCommit,
  onCancelEdit,
  restoreByBatch,
}: SaleEntryRowProps) {
  const [draft, setDraft] = useState<EntryDraft>(editing?.draft ?? EMPTY_DRAFT);
  // A price the user typed (or loaded from an edited line) is never overwritten by auto-fill.
  const [priceTouched, setPriceTouched] = useState(!!editing);
  const [attempted, setAttempted] = useState(false);
  const [productDialogOpen, setProductDialogOpen] = useState(false);
  // After a product is picked focus moves to Batch (or Qty when there is no stock to choose from),
  // and after a batch is picked on to Qty.
  const focusBatchPending = useRef(false);
  const focusQtyAfterBatch = useRef(false);
  const [pickToken, setPickToken] = useState(0);
  // The product search lives in the Items card header; this is where it is drawn once that header is on the page.
  const [searchSlot, setSearchSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSearchSlot(document.getElementById('sale-product-search')), []);

  const product = products.find((p) => p.id === draft.productId);
  // In-stock count beside each product in the list (expired batches left out); products with no batches are at 0.
  // Without stock access (or while loading) the capsule is simply left off.
  const { counts, isLoading: stockLoading, error: stockError } = useStockCounts(branchId);
  const stockOf = useMemo(() => new Map((counts ?? []).map((r) => [r.productId, r.quantity])), [counts]);
  const stockKnown = !stockLoading && !stockError && counts !== undefined;
  const productOptions = useMemo(
    () => products.filter((p) => p.status !== ProductStatus.DISCONTINUED || p.id === draft.productId).map((p) => ({ value: p.id, label: p.name, detail: p.packing, hint: p.genericName, badge: stockKnown ? Math.max(stockOf.get(p.id) ?? 0, 0) : undefined })),
    [products, stockOf, stockKnown, draft.productId],
  );
  const { has, isAdmin } = usePermissions();
  const canViewPrices = has('sales:view_prices');
  const { batches, isLoading: batchesLoading } = useProductBatches(draft.productId || null, branchId);
  const available = useMemo(
    () => withRemainingStock(eligibleBatches(restoreStock(batches, restoreByBatch)), usedByBatch(lines, editing?.groupId)),
    [batches, restoreByBatch, lines, editing?.groupId],
  );
  const totalAvailable = available.reduce((sum, b) => sum + b.quantity, 0);
  // Falls back to the nearest-expiry batch until the user picks one (or the picked one runs out).
  const batchId = available.some((b) => b.id === draft.batchId) ? draft.batchId : (available[0]?.id ?? '');

  const lastPrices = useLastSalePrices(customerId || null, draft.productId ? [draft.productId] : [], branchId);
  const lastPrice = lastPrices.get(draft.productId);

  // The branch's sale rate: Highest TP (default) or Batch Wise (each batch at its own TP, CP and DP). The unit price starts at it;
  // what the customer paid last time is shown under the field, never put in it.
  const { branches } = useBranches();
  const rateMode: SaleRateMode = branches.find((b) => b.id === branchId)?.saleRateMode ?? 'HIGHEST_TP';
  const selectedBatch = available.find((b) => b.id === batchId);
  const priceForBatch = (batch?: Batch) => saleRate(rateMode, batch, available, product?.tp ?? 0);
  const costNow = saleCost(rateMode, selectedBatch, product?.cp ?? 0);

  useEffect(() => focusId(editing ? IDS.quantity : IDS.product), [editing]);

  // Batches load after the pick, so wait for them before deciding where focus goes.
  useEffect(() => {
    if (!focusBatchPending.current || !draft.productId || batchesLoading) return;
    focusBatchPending.current = false;
    const id = requestAnimationFrame(() => focusId(available.length > 0 ? IDS.batch : IDS.quantity));
    return () => cancelAnimationFrame(id);
  }, [pickToken, draft.productId, batchesLoading, available.length]);

  // Auto-filled until the user types a price.
  const unitPrice = priceTouched || !draft.productId ? draft.unitPrice : String(priceForBatch(selectedBatch));

  // An order booker never sells below the dealer price (DP, CP + 6%); an admin, who lowers a confirmed order's price,
  // never below CP. The discounted price is what counts.
  const minPrice = product ? (isAdmin ? roundPrice(costNow) : dealerPriceFromCp(costNow)) : 0;
  const netPrice = (Number(unitPrice) || 0) * (1 - (Number(draft.discountPercent) || 0) / 100);
  const belowFloor = !!product && unitPrice !== '' && Math.round(netPrice * 100) < Math.round(minPrice * 100);
  // An order booker is always told the dealer price: it is the limit they work to. CP is only named to someone who may see prices.
  const floorMessage = !isAdmin
    ? `Below dealer price (${moneyAmount(minPrice)})`
    : canViewPrices
      ? `Below cost (${moneyAmount(minPrice)})`
      : 'Below minimum price';


  const errors = useMemo<EntryErrors>(() => {
    const e: EntryErrors = {};
    const qty = Number(draft.quantity) || 0;
    const bonus = Number(draft.bonusQuantity) || 0;
    if (!draft.productId) e.product = 'Select a product';
    if (draft.bonusQuantity !== '' && !(bonus >= 0)) e.bonusQuantity = 'Bonus must be 0 or more';
    // A line may be bonus only, so Qty can be 0 when a bonus is given.
    if (!(qty >= 0) || qty + bonus <= 0) e.quantity = 'Qty must be greater than 0';
    else if (draft.productId && !batchesLoading) {
      if (available.length === 0) e.quantity = 'No stock available';
      else if (qty + bonus > totalAvailable) e.quantity = `Only ${totalAvailable} in stock${bonus ? ' (qty + bonus)' : ''}`;
    }
    const price = Number(unitPrice);
    if (unitPrice === '' || !(price >= 0)) e.unitPrice = 'Price must be 0 or more';
    else if (belowFloor) e.unitPrice = floorMessage;
    for (const field of ['discountPercent', 'taxPercent'] as const) {
      const n = Number(draft[field]);
      if (draft[field] !== '' && !(n >= 0 && n <= 100)) {
        e[field] = `${field === 'discountPercent' ? 'Disc' : 'Tax'} % must be 0-100`;
      }
    }
    return e;
  }, [draft, unitPrice, available.length, totalAvailable, batchesLoading, belowFloor, floorMessage]);

  const set = (patch: Partial<EntryDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const applyProduct = (productId: string) => {
    set({ productId, batchId: '', unitPrice: '' });
    setPriceTouched(false);
  };

  const clear = () => {
    setDraft(EMPTY_DRAFT);
    setPriceTouched(false);
    setAttempted(false);
    if (editing) onCancelEdit();
    requestAnimationFrame(() => focusId(IDS.product));
  };

  const commit = () => {
    setAttempted(true);
    if (Object.keys(errors).length > 0) return;
    const paid = Number(draft.quantity) || 0;
    const { allocations, unmet } = allocateAcrossBatches(available, batchId, paid + (Number(draft.bonusQuantity) || 0));
    if (unmet > 0 || allocations.length === 0) return;

    const groupId = editing?.groupId ?? `group-${++lineSeq}`;
    const enteredPrice = Number(unitPrice);
    const keepTypedPrice = priceTouched;
    const newLines: SaleLine[] = splitPaidAndBonus(allocations, paid).map(({ batch, quantity, bonus }, i) => ({
      key: `${groupId}-${i}-${++lineSeq}`,
      groupId,
      productId: draft.productId,
      productName: product?.name ?? '',
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      quantity,
      bonus,
      unitPrice: keepTypedPrice ? enteredPrice : priceForBatch(batch),
      discountPercent: draft.discountPercent === '' ? undefined : Number(draft.discountPercent),
      taxPercent: draft.taxPercent === '' ? undefined : Number(draft.taxPercent),
    }));

    onCommit(newLines, editing?.groupId ?? null);
    setDraft(EMPTY_DRAFT);
    setPriceTouched(false);
    setAttempted(false);
    requestAnimationFrame(() => focusId(IDS.product));
  };

  const onEnter = (next: string | 'commit') => (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (!draft.productId) return focusId(IDS.product);
    if (next === 'commit') commit();
    else focusId(next);
  };

  const preview = lineTotal({
    quantity: Number(draft.quantity) || 0,
    unitPrice: Number(unitPrice) || 0,
    discountPercent: Number(draft.discountPercent) || 0,
    taxPercent: Number(draft.taxPercent) || 0,
  });
  const messages = Object.values(errors);
  const invalid = (field: keyof EntryErrors) => attempted && !!errors[field];

  return (
    <div
      role="group"
      aria-label="New line item"
      className="@container border-b bg-muted/40 p-3"
      onKeyDown={(e) => {
        // Only keys from the row itself; Esc inside the portaled product/batch popovers just closes them.
        if (e.key === 'Escape' && e.currentTarget.contains(e.target as Node)) {
          e.preventDefault();
          clear();
        }
      }}
    >
      {editing && (
        <p className="mb-2 text-xs text-primary">
          Editing line {editing.serial}. Press Enter on Tax % to update, Esc to cancel.
        </p>
      )}
      <div><div className="grid grid-cols-12 items-start gap-x-3 gap-y-3">
        <div className="hidden min-w-0 space-y-1">
          <Label className="text-xs text-muted-foreground">Ser #</Label>
          <div className="flex h-9 items-center text-sm tabular-nums text-muted-foreground">
            {editing?.serial ?? lines.length + 1}
          </div>
        </div>

        <div className="col-span-12 min-w-0 space-y-1">
          {searchSlot ? (
            <>
              {createPortal(
                <div className="relative">
                  <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
          <ComboboxWithCreate
                    id={IDS.product}
                    value={draft.productId}
                    onChange={(id) => {
                      applyProduct(id);
                      focusBatchPending.current = true;
                      setPickToken((t) => t + 1);
                    }}
                    onCloseAutoFocus={(e) => {
                      // The effect above moves focus on; don't let the popover hand it back to the trigger.
                      if (focusBatchPending.current) e.preventDefault();
                    }}
                    options={productOptions}
                    hintSearchLabel="Search by generic name"
            contentMinWidth="46rem"
                    placeholder="Search product by name, barcode or generic"
                    onCreateNew={() => setProductDialogOpen(true)}
                    createLabel={() => 'Create new product'}
                    className={`h-10 w-full pl-9 text-sm ${invalid('product') ? 'border-destructive' : ''}`}
                  />
                </div>,
                searchSlot,
              )}
              {product ? (
                <div className="flex items-start justify-between gap-4 rounded-lg bg-muted/40 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-[17px] font-bold leading-tight">
                      {product.name}
                      {product.packing && <span className="text-[13px] font-medium text-muted-foreground"> · {formatPacking(product.packing)}</span>}
                    </p>
                    {product.genericName && <p className="mt-0.5 text-[12.5px] text-muted-foreground">Generic: {product.genericName}</p>}
                    {canViewPrices && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {[
                          ['TP', priceAmount(product.tp)],
                          ['CP', priceAmount(product.cp)],
                          ['DP', priceAmount(dealerPriceFromCp(product.cp))],
                          ...(product.rp !== undefined ? [['RP', moneyAmount(product.rp)]] : []),
                        ].map(([k, v]) => (
                          <span key={k} className="rounded-full border bg-card px-2.5 py-0.5 text-[11.5px] font-semibold text-muted-foreground">
                            {k} <b className="text-foreground">{v}</b>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <span className="whitespace-nowrap rounded-full bg-[#ECFDF3] px-2.5 py-1 text-xs font-semibold text-[#067647] dark:bg-emerald-500/15 dark:text-emerald-300">
                    {totalAvailable} in stock
                  </span>
                </div>
              ) : (
                <p className="py-1 text-sm text-muted-foreground">Search a product above to begin.</p>
              )}
            </>
          ) : (
          <ComboboxWithCreate
            id={IDS.product}
            value={draft.productId}
            onChange={(id) => {
              applyProduct(id);
              focusBatchPending.current = true;
              setPickToken((t) => t + 1);
            }}
            onCloseAutoFocus={(e) => {
              // The effect above moves focus on; don't let the popover hand it back to the trigger.
              if (focusBatchPending.current) e.preventDefault();
            }}
            options={productOptions}
            hintSearchLabel="Search by generic name"
            contentMinWidth="46rem"
            placeholder="Search product"
            onCreateNew={() => setProductDialogOpen(true)}
            createLabel={() => 'Create new product'}
            className={`h-9 text-sm ${invalid('product') ? 'border-destructive' : ''}`}
          />
          )}
          {!searchSlot && canViewPrices && product && (
            <p className="text-xs font-semibold leading-tight text-foreground">
              TP {priceAmount(priceForBatch(selectedBatch))} · CP {priceAmount(costNow)} · DP {priceAmount(dealerPriceFromCp(costNow))}{product.rp !== undefined ? ` · RP ${moneyAmount(product.rp)}` : ''}
            </p>
          )}
        </div>

        <div className="col-span-4 @md:col-span-2 min-w-0 space-y-1">
          <Label htmlFor="sale-entry-packing" className="text-xs text-muted-foreground">Packing</Label>
          {/* Filled in from the product; not editable. */}
          <Input
            id="sale-entry-packing"
            readOnly
            tabIndex={-1}
            className="h-9 cursor-default bg-muted/50 text-sm"
            value={formatPacking(product?.packing)}
            placeholder="—"
          />
        </div>

        <div className="col-span-8 @md:col-span-5 min-w-0 space-y-1">
          <Label className="text-xs text-muted-foreground">Batch #</Label>
          <Select
            value={batchId}
            onValueChange={(batchId) => {
              focusQtyAfterBatch.current = true;
              set({ batchId });
            }}
            disabled={available.length === 0}
          >
            <SelectTrigger id={IDS.batch} className="h-9 w-full px-2 text-sm">
              <SelectValue placeholder="Auto (FEFO)">
                <span className="block truncate">{available.find((b) => b.id === batchId)?.batchNumber}</span>
              </SelectValue>
            </SelectTrigger>
            <SelectContent
              onCloseAutoFocus={(e) => {
                if (!focusQtyAfterBatch.current) return;
                focusQtyAfterBatch.current = false;
                e.preventDefault();
                focusId(IDS.quantity);
              }}
            >
              {available.map((b) => (
                <SelectItem key={b.id} value={b.id}>
                  <span className="flex w-full items-center justify-between gap-3">
                    <span className="whitespace-nowrap">{b.batchNumber}</span>
                    <span
                      className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium tabular-nums text-primary"
                      title="In stock"
                    >
                      {b.quantity}
                    </span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="col-span-12 @md:col-span-5 min-w-0 space-y-1">
          <Label className="text-xs text-muted-foreground">Expiry</Label>
          {/* Same selection as Batch #: picking an expiry picks that batch and vice versa. */}
          <Select
            value={batchId}
            onValueChange={(batchId) => {
              focusQtyAfterBatch.current = true;
              set({ batchId });
            }}
            disabled={available.length === 0}
          >
            <SelectTrigger className="h-9 w-full px-2 text-sm">
              <SelectValue placeholder="Auto (FEFO)" />
            </SelectTrigger>
            <SelectContent
              onCloseAutoFocus={(e) => {
                if (!focusQtyAfterBatch.current) return;
                focusQtyAfterBatch.current = false;
                e.preventDefault();
                focusId(IDS.quantity);
              }}
            >
              {available.map((b) => (
                <SelectItem key={b.id} value={b.id}>
                  {new Date(b.expiryDate).toLocaleDateString('en-GB')}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="col-span-4 @md:col-span-2 min-w-0 space-y-1">
          <Label htmlFor={IDS.quantity} className="text-xs text-muted-foreground">Qty</Label>
          <Input
            id={IDS.quantity}
            type="number"
            integer
            min={0}
            className="h-9 text-sm"
            aria-invalid={invalid('quantity')}
            value={draft.quantity}
            onChange={(e) => set({ quantity: e.target.value })}
            onKeyDown={onEnter(IDS.bonusQuantity)}
          />
          {draft.productId && !batchesLoading && (
            <p className="text-[11px] leading-tight text-muted-foreground">In stock: {totalAvailable}</p>
          )}
        </div>

        <div className="col-span-4 @md:col-span-2 min-w-0 space-y-1">
          <Label htmlFor={IDS.bonusQuantity} className="text-xs text-muted-foreground">Bonus</Label>
          <Input
            id={IDS.bonusQuantity}
            type="number"
            integer
            min={0}
            className="h-9 text-sm"
            aria-invalid={invalid('bonusQuantity')}
            value={draft.bonusQuantity}
            onChange={(e) => set({ bonusQuantity: e.target.value })}
            onKeyDown={onEnter(IDS.unitPrice)}
          />
          <p className="text-[11px] leading-tight text-muted-foreground">Free units</p>
        </div>

        <div className="col-span-4 @md:col-span-2 min-w-0 space-y-1">
          <Label htmlFor={IDS.unitPrice} className="text-xs text-muted-foreground">Unit price</Label>
          <Input
            id={IDS.unitPrice}
            type="number"
            step="0.01"
            min={0}
            className="h-9 text-sm"
            aria-invalid={invalid('unitPrice')}
            value={unitPrice}
            onChange={(e) => {
              setPriceTouched(true);
              set({ unitPrice: e.target.value });
            }}
            onKeyDown={onEnter(IDS.discountPercent)}
          />
          {belowFloor && <p className="text-xs text-destructive">{floorMessage}</p>}
          <LastPriceHint
            label="Last sold to this customer"
            last={lastPrice}
            current={Number(unitPrice) || 0}
            higherIsGood
            compact
          />
        </div>

        <div className="col-span-4 @md:col-span-2 min-w-0 space-y-1">
          <Label htmlFor={IDS.discountPercent} className="text-xs text-muted-foreground">Disc %</Label>
          <Input
            id={IDS.discountPercent}
            type="number"
            step="0.01"
            min={0}
            className="h-9 text-sm"
            aria-invalid={invalid('discountPercent')}
            value={draft.discountPercent}
            onChange={(e) => set({ discountPercent: e.target.value })}
            onKeyDown={onEnter(IDS.taxPercent)}
          />
        </div>

        <div className="col-span-4 @md:col-span-2 min-w-0 space-y-1">
          <Label htmlFor={IDS.taxPercent} className="text-xs text-muted-foreground">Tax %</Label>
          <Input
            id={IDS.taxPercent}
            type="number"
            step="0.01"
            min={0}
            className="h-9 text-sm"
            aria-invalid={invalid('taxPercent')}
            value={draft.taxPercent}
            onChange={(e) => set({ taxPercent: e.target.value })}
            onKeyDown={onEnter('commit')}
          />
        </div>

        <div className="col-span-6 @md:col-span-1 min-w-0 space-y-1">
          <Label className="text-xs text-muted-foreground">Total</Label>
          <div className="flex h-9 items-center whitespace-nowrap text-sm font-medium tabular-nums">{moneyAmount(preview)}</div>
        </div>

        <div className="col-span-6 @md:col-span-1 min-w-0 space-y-1">
          <Label className="invisible text-xs">Add</Label>
          {/* Just the +, so the room goes to the product name. */}
          <Button type="button" size="icon" className="size-9" aria-label={editing ? 'Update line' : 'Add line'} title={editing ? 'Update line' : 'Add line'} onClick={commit}>
            <Plus className="h-4 w-4" />
          </Button>
        </div>
      </div>
      </div>

      {attempted && messages.length > 0 && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {messages.join(' · ')}
        </p>
      )}

      <ProductDialog
        open={productDialogOpen}
        mode="create"
        lockedBranchId={branchId ?? undefined}
        onOpenChange={setProductDialogOpen}
        onCreated={(created) => {
          applyProduct(created.id);
          focusBatchPending.current = true;
          setPickToken((t) => t + 1);
        }}
      />
    </div>
  );
}
