'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { Button, ComboboxWithCreate, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, Input, Label } from '@medicore/ui';
import { useLastPurchasePrices } from '@/hooks/use-purchases';
import { formatRs } from '@/components/last-price-hint';
import { cn } from '@/lib/utils';
import type { Product, VendorProduct } from '@medicore/shared-types';
import { lineTotal, todayIso, type PurchaseLine } from './purchase-line-utils';
import { moneyAmount, priceAmount, roundPrice } from '@/lib/whole-amount';
import { dealerPriceFromCp } from '@medicore/shared-types';

export interface PurchaseEntryDraft {
  productId: string;
  batchNumber: string;
  expiryDate: string;
  quantity: string;
  bonusQuantity: string;
  purchasePrice: string;
  sellingPrice: string;
  discountPercent: string;
  taxPercent: string;
  /** CP/TP entry only: the CP typed beside the TP (the rate). */
  costRate: string;
}

const EMPTY_DRAFT: PurchaseEntryDraft = {
  productId: '',
  batchNumber: '',
  expiryDate: '',
  quantity: '',
  bonusQuantity: '',
  purchasePrice: '',
  sellingPrice: '',
  discountPercent: '',
  taxPercent: '',
  costRate: '',
};

/** A committed line loaded back into the entry row. */
export interface PurchaseEditTarget {
  key: string;
  serial: number;
  draft: PurchaseEntryDraft;
}

const IDS = {
  product: 'purchase-entry-product',
  batchNumber: 'purchase-entry-batch',
  expiryDate: 'purchase-entry-expiry',
  quantity: 'purchase-entry-qty',
  bonusQuantity: 'purchase-entry-bonus',
  purchasePrice: 'purchase-entry-price',
  sellingPrice: 'purchase-entry-sale',
  discountPercent: 'purchase-entry-disc',
  costRate: 'purchase-entry-cost',
  taxPercent: 'purchase-entry-tax',
} as const;

/** The product list opens as wide as the row up to the Rate field, so long names and generic names show in full. */
const RATE_IDS = [IDS.purchasePrice, IDS.costRate];

const focusId = (id: string) => document.getElementById(id)?.focus();

let lineSeq = 0;

type EntryErrors = Partial<Record<keyof PurchaseEntryDraft, string>>;

interface PurchaseEntryRowProps {
  /** What the rate is: the trade price (TP) or the cost price (CP). */
  rateBasis?: 'TP' | 'CP';
  /** Both the CP and the TP are typed (a TP-rate line): the Disc % is worked out from them instead of being entered. */
  bothRates?: boolean;
  /** The branch's "Calculate CP / TP on %": taken off the rate for the CP of a line with no Disc % (0 when switched off). */
  cpDefaultPercent?: number;
  /** Only the selected vendor's products. */
  products: Product[];
  /** The selected vendor's product links, used to prefill this vendor's cost price. */
  vendorProducts: VendorProduct[];
  vendorId: string;
  branchId: string | null;
  serial: number;
  /** The parent remounts this row (via key) when editing starts or ends, so it only seeds state from it. */
  editing: PurchaseEditTarget | null;
  onCommit: (line: PurchaseLine, replaceKey: string | null) => void;
  onCancelEdit: () => void;
}

export function PurchaseEntryRow({
  products,
  vendorProducts,
  vendorId,
  branchId,
  rateBasis = 'TP',
  bothRates = false,
  cpDefaultPercent = 0,
  serial,
  editing,
  onCommit,
  onCancelEdit,
}: PurchaseEntryRowProps) {
  const [draft, setDraft] = useState<PurchaseEntryDraft>(editing?.draft ?? EMPTY_DRAFT);
  const [attempted, setAttempted] = useState(false);
  // Asked before adding a line whose CP cannot be calculated (no Disc % and "Calculate CP / TP on %" off).
  const [confirmNoCp, setConfirmNoCp] = useState(false);
  const focusBatchOnClose = useRef(false);
  const vendorSelected = !!vendorId;

  const lastPrices = useLastPurchasePrices(vendorId || null, draft.productId ? [draft.productId] : [], branchId);
  const lastPrice = lastPrices.get(draft.productId);

  useEffect(() => focusId(editing ? IDS.quantity : IDS.product), [editing]);

  const set = (patch: Partial<PurchaseEntryDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const handleProduct = (productId: string) => {
    const product = products.find((p) => p.id === productId);
    set({
      productId,
      // The one price on a purchase line is the product's TP or CP, by what the purchase's rate is.
      sellingPrice: String(product?.tp ?? 0),
      costRate: bothRates && product?.cp ? String(product.cp) : '',
      // A product with no price yet leaves the box empty (0 shows only as the placeholder).
      purchasePrice: String((bothRates ? product?.tp : rateBasis === 'CP' ? product?.cp : product?.tp) || ''),
    });
    focusBatchOnClose.current = true;
  };

  const errors = useMemo<EntryErrors>(() => {
    const e: EntryErrors = {};
    if (!draft.productId) e.productId = 'Select a product';
    if (!draft.batchNumber.trim()) e.batchNumber = 'Batch # is required';
    if (!draft.expiryDate) e.expiryDate = 'Expiry is required';
    else if (draft.expiryDate < todayIso()) e.expiryDate = 'Expiry cannot be in the past';
    if (!(Number(draft.quantity) > 0)) e.quantity = 'Qty must be greater than 0';
    if (!(Number(draft.purchasePrice) > 0)) e.purchasePrice = bothRates ? 'TP Rate must be greater than 0' : 'Rate must be greater than 0';
    if (bothRates) {
      if (!(Number(draft.costRate) > 0)) e.costRate = 'CP Rate must be greater than 0';
      else if (Number(draft.costRate) >= Number(draft.purchasePrice)) e.costRate = 'CP Rate must be lower than TP Rate';
    }
    for (const field of ['discountPercent', 'taxPercent'] as const) {
      const n = Number(draft[field]);
      if (draft[field] !== '' && !(n >= 0 && n <= 100)) {
        e[field] = `${field === 'discountPercent' ? 'Disc' : 'Tax'} % must be 0-100`;
      }
    }
    return e;
  }, [draft, bothRates]);

  const clear = () => {
    setDraft(EMPTY_DRAFT);
    setAttempted(false);
    if (editing) onCancelEdit();
    requestAnimationFrame(() => focusId(IDS.product));
  };

  const commit = (confirmed = false) => {
    setAttempted(true);
    if (Object.keys(errors).length > 0) return;
    if (!confirmed && !bothRates && cpPercent <= 0) {
      setConfirmNoCp(true);
      return;
    }
    setConfirmNoCp(false);
    onCommit(
      {
        key: `purchase-line-${++lineSeq}`,
        productId: draft.productId,
        productName: products.find((p) => p.id === draft.productId)?.name ?? '',
        batchNumber: draft.batchNumber.trim(),
        expiryDate: draft.expiryDate,
        quantity: Number(draft.quantity),
        bonusQuantity: Number(draft.bonusQuantity) > 0 ? Number(draft.bonusQuantity) : undefined,
        purchasePrice: Number(draft.purchasePrice),
        // There is no separate sale price any more: the batch's selling price is the rate (TP) entered.
        sellingPrice: Number(draft.purchasePrice),
        // A TP-rate line with no Disc % carries the branch's percentage: it comes off the total as well as making the CP.
        discountPercent: bothRates ? derivedPercent : rateBasis === 'TP' ? (cpPercent > 0 ? cpPercent : undefined) : draft.discountPercent === '' ? undefined : Number(draft.discountPercent),
        taxPercent: draft.taxPercent === '' ? undefined : Number(draft.taxPercent),
      },
      editing?.key ?? null,
    );
    setDraft(EMPTY_DRAFT);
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

  // Rate is TP: CP follows the line's Disc % when it has one, else the branch's "Calculate CP / TP on %".
  // Rate is CP: the TP follows the branch's percentage only (the Disc % is not involved).
  // CP and TP both typed: the percentage between them is the line's Disc %, so the total is Qty x CP and the product gets exactly that CP and TP.
  const derivedPercent =
    bothRates && Number(draft.purchasePrice) > 0 && Number(draft.costRate) > 0 && Number(draft.costRate) < Number(draft.purchasePrice)
      ? (1 - Number(draft.costRate) / Number(draft.purchasePrice)) * 100
      : undefined;
  const cpPercent = bothRates ? (derivedPercent ?? 0) : rateBasis === 'CP' ? cpDefaultPercent : Number(draft.discountPercent) > 0 ? Number(draft.discountPercent) : cpDefaultPercent;

  const preview = lineTotal({
    quantity: Number(draft.quantity) || 0,
    purchasePrice: Number(draft.purchasePrice) || 0,
    discountPercent: rateBasis === 'TP' || bothRates ? cpPercent : Number(draft.discountPercent) || 0,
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
        // Only keys from the row itself; Esc inside the portaled product popover just closes it.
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
      <div className={bothRates ? "grid grid-cols-6 items-start gap-2 @min-[1040px]:grid-cols-[2.5rem_minmax(8rem,2fr)_6rem_10rem_5rem_4.5rem_5.5rem_5.5rem_4rem_4rem_minmax(5.5rem,max-content)_2.25rem]" : "grid grid-cols-6 items-start gap-2 @min-[1040px]:grid-cols-[2.5rem_minmax(8rem,2fr)_6rem_10rem_5rem_4.5rem_5.5rem_4rem_4rem_minmax(5.5rem,max-content)_2.25rem]"}>
        <div className="col-span-1 space-y-1 @min-[1040px]:col-span-1">
          <Label className="text-xs text-muted-foreground">Ser #</Label>
          <div className="flex h-9 items-center text-sm tabular-nums text-muted-foreground">
            {editing?.serial ?? serial}
          </div>
        </div>

        <div className="col-span-5 space-y-1 @min-[1040px]:col-span-1">
          <Label className="text-xs text-muted-foreground">Product</Label>
          <ComboboxWithCreate
            id={IDS.product}
            widenToIds={RATE_IDS}
            value={draft.productId}
            onChange={handleProduct}
            onCloseAutoFocus={(e) => {
              if (!focusBatchOnClose.current) return;
              focusBatchOnClose.current = false;
              e.preventDefault();
              focusId(IDS.batchNumber);
            }}
            options={products.map((p) => ({ value: p.id, label: p.name, detail: p.packing, hint: p.genericName }))}
            hintSearchLabel="Search by generic name"
            placeholder={vendorSelected ? 'Search product' : 'Select a vendor first'}
            disabled={!vendorSelected}
            className={`h-9 text-sm ${invalid('productId') ? 'border-destructive' : ''}`}
          />
        </div>

        <div className="col-span-3 space-y-1 @min-[1040px]:col-span-1">
          <Label htmlFor={IDS.batchNumber} className="text-xs text-muted-foreground">Batch #</Label>
          <Input
            id={IDS.batchNumber}
            className="h-9 text-sm"
            aria-invalid={invalid('batchNumber')}
            value={draft.batchNumber}
            onChange={(e) => set({ batchNumber: e.target.value })}
            onKeyDown={onEnter(IDS.expiryDate)}
          />
        </div>

        <div className="col-span-3 space-y-1 @min-[1040px]:col-span-1">
          <Label htmlFor={IDS.expiryDate} className="text-xs text-muted-foreground">Expiry</Label>
          <Input
            id={IDS.expiryDate}
            type="date"
            min={todayIso()}
            className="h-9 pr-3 text-sm"
            aria-invalid={invalid('expiryDate')}
            value={draft.expiryDate}
            onChange={(e) => set({ expiryDate: e.target.value })}
            onKeyDown={onEnter(IDS.quantity)}
          />
        </div>

        <div className="col-span-2 space-y-1 @min-[1040px]:col-span-1">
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
        </div>

        <div className="col-span-2 space-y-1 @min-[1040px]:col-span-1">
          <Label htmlFor={IDS.bonusQuantity} className="text-xs text-muted-foreground">Bonus</Label>
          <Input
            id={IDS.bonusQuantity}
            type="number"
            integer
            min={0}
            className="h-9 text-sm"
            title="Free units from the vendor: added to stock, not paid for"
            value={draft.bonusQuantity}
            onChange={(e) => set({ bonusQuantity: e.target.value })}
            onKeyDown={onEnter(IDS.purchasePrice)}
          />
        </div>

        <div className="col-span-2 space-y-1 @min-[1040px]:col-span-1">
          <Label htmlFor={IDS.purchasePrice} className="text-xs text-muted-foreground">{bothRates ? 'TP Rate' : 'Rate'}</Label>
          <Input
            id={IDS.purchasePrice}
            type="number"
            step="0.01"
            min={0}
            className="h-9 text-sm"
            placeholder="0"
            aria-invalid={invalid('purchasePrice')}
            value={draft.purchasePrice}
            onChange={(e) => set({ purchasePrice: e.target.value })}
            onKeyDown={onEnter(bothRates ? IDS.costRate : IDS.discountPercent)}
          />
        </div>

        {bothRates && (
          <div className="col-span-2 space-y-1 @min-[1040px]:col-span-1">
            <Label htmlFor={IDS.costRate} className="text-xs text-muted-foreground">CP Rate</Label>
            <Input
              id={IDS.costRate}
              type="number"
              step="0.01"
              min={0}
              className="h-9 text-sm"
              placeholder="0"
              aria-invalid={invalid('costRate')}
              value={draft.costRate}
              onChange={(e) => set({ costRate: e.target.value })}
              onKeyDown={onEnter(IDS.taxPercent)}
            />
          </div>
        )}

        <div className="col-span-2 space-y-1 @min-[1040px]:col-span-1">
          <Label htmlFor={IDS.discountPercent} className="text-xs text-muted-foreground">Disc %</Label>
          <Input
            id={IDS.discountPercent}
            type="number"
            step="0.01"
            min={0}
            className="h-9 text-sm"
            aria-invalid={invalid('discountPercent')}
            title={bothRates ? 'Worked out from the CP and TP rates' : undefined}
            readOnly={bothRates}
            tabIndex={bothRates ? -1 : undefined}
            value={bothRates ? (derivedPercent === undefined ? '' : String(Math.round(derivedPercent * 100) / 100)) : draft.discountPercent}
            onChange={(e) => set({ discountPercent: e.target.value })}
            onKeyDown={onEnter(IDS.taxPercent)}
          />
        </div>

        <div className="col-span-2 space-y-1 @min-[1040px]:col-span-1">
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

        <div className="col-span-2 space-y-1 @min-[1040px]:col-span-1">
          <Label className="text-xs text-muted-foreground">Total</Label>
          <div className="flex h-9 items-center whitespace-nowrap text-sm font-medium tabular-nums">{moneyAmount(preview)}</div>
        </div>

        <div className="col-span-6 space-y-1 @min-[1040px]:col-span-1">
          <Label className="invisible hidden text-xs @min-[1040px]:block">Add</Label>
          {/* Just the +, so the room goes to the product name. */}
          <Button type="button" size="icon" className="size-9" aria-label={editing ? 'Update line' : 'Add line'} title={editing ? 'Update line' : 'Add line'} onClick={() => commit()}>
            <Plus className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Under the row, to the right (the Rate box is too narrow for it): last price | how this rate compares | the derived prices. */}
      {(() => {
        const rate = Number(draft.purchasePrice) || 0;
        const last = lastPrice?.price ?? null;
        const diff = last === null ? 0 : rate - last;
        const derived =
          bothRates
            ? derivedPercent !== undefined
              ? `Disc ${(Math.round(derivedPercent * 100) / 100).toString()}% · DP ${priceAmount(dealerPriceFromCp(roundPrice(Number(draft.costRate))))}`
              : ''
            : rate > 0 && cpPercent > 0
            ? rateBasis === 'CP'
              ? `TP ${priceAmount(roundPrice(rate * (1 + cpPercent / 100)))} · DP ${priceAmount(dealerPriceFromCp(roundPrice(rate)))}`
              : `CP ${priceAmount(roundPrice(rate * (1 - cpPercent / 100)))} · DP ${priceAmount(dealerPriceFromCp(roundPrice(rate * (1 - cpPercent / 100))))}`
            : '';
        if (!lastPrice && !derived) return null;
        // A purchase price that is lower than last time is good (green); higher is bad (red).
        const tone = last === null || diff === 0 ? 'bg-muted text-muted-foreground' : diff < 0 ? 'bg-green-50 text-green-700 dark:bg-green-950/40 dark:text-green-400' : 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400';
        return (
          <div className="mt-1.5 flex justify-end">
            <p className={cn('inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md px-2.5 py-1 text-xs', tone)}>
              {last === null ? (
                <span>First purchase</span>
              ) : (
                <>
                  <span>
                    Last price {formatRs(last)}
                    {lastPrice?.date && ` (${new Date(lastPrice.date).toLocaleDateString()})`}
                  </span>
                  <span aria-hidden>|</span>
                  <span className="inline-flex items-center gap-0.5 font-medium">
                    {diff > 0 && <ArrowUp className="h-3.5 w-3.5" aria-label="higher" />}
                    {diff < 0 && <ArrowDown className="h-3.5 w-3.5" aria-label="lower" />}
                    {diff === 0 ? 'Same' : moneyAmount(Math.abs(diff))}
                  </span>
                </>
              )}
              {derived && (
                <>
                  <span aria-hidden>|</span>
                  <span>{derived}</span>
                </>
              )}
            </p>
          </div>
        );
      })()}

      {attempted && messages.length > 0 && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {messages.join(' · ')}
        </p>
      )}

      <Dialog open={confirmNoCp} onOpenChange={setConfirmNoCp}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{rateBasis === 'CP' ? "TP can't be calculated" : "CP can't be calculated"}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {rateBasis === 'CP'
              ? `Calculate CP / TP on % is not enabled for this branch, so it's not possible to calculate the TP. Enable that configuration (Configurations menu), or continue and the TP will be the same as the CP (${Number(draft.purchasePrice) || 0}).`
              : `This line has no Disc % and Calculate CP / TP on % is not enabled for this branch, so it's not possible to calculate the CP. Enable that configuration (Configurations menu), or continue and the CP will be the same as the TP (${Number(draft.purchasePrice) || 0}).`}
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirmNoCp(false)}>
              Go back
            </Button>
            <Button type="button" onClick={() => commit(true)}>
              {rateBasis === 'CP' ? 'Continue, TP = CP' : 'Continue, CP = TP'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
