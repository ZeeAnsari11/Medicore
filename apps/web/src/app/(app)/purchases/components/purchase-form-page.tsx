'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { AlertCircle, ArrowLeft } from 'lucide-react';
import {
  Alert,
  Button,
  ComboboxWithCreate,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
  CollapsibleSection,
} from '@medicore/ui';
import { TopbarContent, useTopbarRoom } from '@/components/layout/topbar-slot';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import { usePurchases, useVendorAdvance } from '@/hooks/use-purchases';
import { useFormDraft } from '@/hooks/use-form-draft';
import { useVendors } from '@/hooks/use-vendors';
import { useVendorProductsForVendor } from '@/hooks/use-vendor-products';
import { useProducts } from '@/hooks/use-products';
import { useBranchField } from '@/hooks/use-branch-field';
import { useBranches } from '@/hooks/use-branches';
import { ApiError } from '@/lib/api-client';
import { PaymentStatus, type Purchase, type PurchasePriceUpdateRequest, type PurchaseRateBasis } from '@medicore/shared-types';
import { PurchaseEntryRow, type PurchaseEditTarget } from './purchase-entry-row';
import { PurchaseLinesList } from './purchase-lines-list';
import { PriceChangeDialog, type PriceChangeRow } from './price-change-dialog';
import { isBatchMove, lineTotal, mergeIdenticalLines, type PurchaseLine } from './purchase-line-utils';
import { moneyAmount, roundMoney, roundPrice, wholeAmount } from '@/lib/whole-amount';

interface PurchaseFormValues {
  vendorId: string;
  vendorInvoiceNumber?: string;
  purchaseDate: string;
  paymentStatus: PaymentStatus;
  amountPaid: number;
}

/** What is kept when a new purchase is left unfinished (the entry row excluded: only added lines and the header fields). */
interface PurchaseDraft {
  values: PurchaseFormValues;
  lines: PurchaseLine[];
  branch: string;
  rateBasis: PurchaseRateBasis;
  bothRates?: boolean;
}

/** Lines of an existing purchase, one per item. */
function linesFromPurchase(purchase: Purchase): PurchaseLine[] {
  return purchase.items.map((item, index) => ({
    key: `existing-${index}`,
    productId: item.productId,
    productName: item.productName ?? '',
    batchNumber: item.batchNumber,
    expiryDate: item.expiryDate.slice(0, 10),
    quantity: item.quantity,
    bonusQuantity: item.bonusQuantity,
    purchasePrice: item.purchasePrice,
    sellingPrice: item.sellingPrice,
    discountPercent: item.discountPercent,
    taxPercent: item.taxPercent,
    sourceBatchId: item.batchId,
    sourceBatchNumber: item.batchNumber,
    // Units the batch got from this line: paid plus the vendor's bonus.
    sourceQuantity: item.quantity + (item.bonusQuantity ?? 0),
    soldQuantity: item.soldQuantity ?? 0,
  }));
}

/** The New Purchase screen, or (with `editPurchase`) the same screen prefilled to edit an unpaid purchase. */
export function PurchaseFormPage({ editPurchase }: { editPurchase?: Purchase }) {
  const router = useRouter();

  const { branches, isLoading: branchesLoading } = useBranches();
  const branchField = useBranchField();
  // The purchase's branch is this form's own field (defaults to the main branch, locked for branch users), never the top bar.
  const [pickedBranch, setPickedBranch] = useState(editPurchase?.branchId ?? '');
  // What the rate on the lines is: TP (CP worked out from Disc % or the branch percentage) or CP (TP worked out from the branch percentage).
  const [rateBasis, setRateBasis] = useState<PurchaseRateBasis>(editPurchase?.rateBasis ?? 'TP');
  // CP/TP: both rates are typed on each line and the percentage between them is worked out (sent as a TP-rate line with that Disc %).
  const [bothRates, setBothRates] = useState(editPurchase?.cpTpEntry ?? false);
  const mainBranchId = (branches.find((b) => b.isMain) ?? branches[0])?.id;
  const branchId = editPurchase?.branchId ?? (pickedBranch || branchField.defaultBranchId || mainBranchId || null);
  // Products are per branch: the picker lists the purchase's own branch, not the top-bar one.
  // Vendors and products are per branch: the pickers list this purchase's own branch, not the top-bar one.
  const { vendors } = useVendors(undefined, branchId);
  const { products } = useProducts({ branchId });
  const { create, isCreating, createError, update, isUpdating, updateError } = usePurchases(branchId);
  const isEdit = !!editPurchase;
  const isSaving = isCreating || isUpdating;
  const saveError = isEdit ? updateError : createError;

  const branchName = branches.find((b) => b.id === branchId)?.name;

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pendingVendorId, setPendingVendorId] = useState<string | null>(null);
  const [lines, setLines] = useState<PurchaseLine[]>(() => (editPurchase ? linesFromPurchase(editPurchase) : []));
  const [editing, setEditing] = useState<PurchaseEditTarget | null>(null);
  const [pendingMove, setPendingMove] = useState<PurchaseFormValues | null>(null);
  // Bumped after each received purchase to remount the entry row and clear it.
  const [resetToken, setResetToken] = useState(0);

  const freshFormValues = (): PurchaseFormValues => ({
    vendorId: editPurchase?.vendorId ?? '',
    vendorInvoiceNumber: editPurchase?.vendorInvoiceNumber ?? '',
    purchaseDate: (editPurchase?.purchaseDate ?? new Date().toISOString()).slice(0, 10),
    paymentStatus: PaymentStatus.UNPAID,
    amountPaid: 0,
  });

  const { register, handleSubmit, setValue, watch, reset } = useForm<PurchaseFormValues>({
    defaultValues: freshFormValues(),
  });

  const vendorId = watch('vendorId');
  const purchaseDate = watch('purchaseDate');
  const paymentStatus = watch('paymentStatus');

  // An unfinished new purchase is kept as a draft: leave for another menu and come back to find it as it was.
  const draft = useFormDraft<PurchaseDraft>('purchase', !editPurchase);
  const [draftReady, setDraftReady] = useState(false);
  const [resumed, setResumed] = useState(false);
  const invoiceNo = watch('vendorInvoiceNumber');
  const draftAmountPaid = watch('amountPaid');
  // Resume the draft once, as soon as the user is known.
  useEffect(() => {
    if (!draft.enabled || draftReady) return;
    const saved = draft.read();
    if (saved && (saved.lines.length > 0 || saved.values.vendorId)) {
      setPickedBranch(saved.branch);
      setRateBasis(saved.rateBasis);
      setBothRates(saved.bothRates ?? false);
      setLines(saved.lines);
      reset(saved.values);
      setResumed(true);
    }
    setDraftReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.enabled, draftReady]);
  useEffect(() => {
    if (!draft.enabled || !draftReady) return;
    const empty = lines.length === 0 && !vendorId && !(invoiceNo ?? '').trim();
    draft.write(
      empty
        ? null
        : {
            values: { vendorId, vendorInvoiceNumber: invoiceNo, purchaseDate, paymentStatus, amountPaid: Number(draftAmountPaid) || 0 },
            lines,
            branch: pickedBranch,
            rateBasis,
            bothRates,
          },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.enabled, draftReady, lines, vendorId, invoiceNo, purchaseDate, paymentStatus, draftAmountPaid, pickedBranch, rateBasis, bothRates]);

  // Throws the draft away and starts the form again from empty.
  const discardDraft = () => {
    reset(freshFormValues());
    setLines([]);
    setEditing(null);
    setPickedBranch('');
    setRateBasis('TP');
    setBothRates(false);
    setResumed(false);
    setResetToken((t) => t + 1);
    draft.clear();
  };

  // Only products linked (and active) for the selected vendor can be received.
  const { vendorProducts } = useVendorProductsForVendor(vendorId || null);
  const activeVendorProducts = vendorProducts.filter((vp) => vp.isActive);
  const vendorProductIds = new Set(activeVendorProducts.map((vp) => vp.productId));
  const vendorScopedProducts = products.filter((p) => vendorProductIds.has(p.id));

  // Totals come from the committed lines only, never from the entry row's preview.
  // The bill total is a whole amount; the lines keep their decimals.
  const grandTotal = Math.round(lines.reduce((sum, line) => sum + lineTotal(line), 0));

  // An advance paid to this vendor (Accounting > Payments, no bill selected) can pay this bill; the user is always asked.
  const { advanceBalance } = useVendorAdvance(branchId, isEdit ? undefined : vendorId || undefined);
  const [applyAdvance, setApplyAdvance] = useState(false);
  const [pendingPrices, setPendingPrices] = useState<{ values: PurchaseFormValues; rows: PriceChangeRow[] } | null>(null);
  const [advancePrompt, setAdvancePrompt] = useState<{ values: PurchaseFormValues; priceUpdates?: PurchasePriceUpdateRequest[] } | null>(null);
  const [advanceDeclined, setAdvanceDeclined] = useState(false);
  useEffect(() => {
    setApplyAdvance(false);
    setAdvanceDeclined(false);
  }, [vendorId]);
  const advanceOffer = Math.min(advanceBalance, grandTotal);
  const advanceOffered = !isEdit && advanceBalance > 0.005 && advanceOffer > 0.005;
  const advanceUsed = applyAdvance && advanceOffered ? advanceOffer : 0;

  useEffect(() => {
    if (isEdit) return;
    if (paymentStatus === PaymentStatus.PAID) setValue('amountPaid', grandTotal);
    else if (paymentStatus === PaymentStatus.UNPAID) setValue('amountPaid', 0);
  }, [isEdit, paymentStatus, grandTotal, setValue]);

  const handleVendorChange = (nextVendorId: string) => {
    if (nextVendorId === vendorId) return;
    if (lines.length > 0) {
      setPendingVendorId(nextVendorId);
      return;
    }
    setValue('vendorId', nextVendorId);
  };

  // Vendors and products belong to a branch, so changing it clears the vendor and the lines.
  const handleBranchChange = (nextBranchId: string) => {
    if (nextBranchId === branchId) return;
    setPickedBranch(nextBranchId);
    setValue('vendorId', '');
    setLines([]);
    setEditing(null);
  };

  const confirmVendorChange = () => {
    if (pendingVendorId) {
      setValue('vendorId', pendingVendorId);
      setLines([]);
      setEditing(null);
    }
    setPendingVendorId(null);
  };

  const handleCommit = (line: PurchaseLine, replaceKey: string | null) => {
    // The same product, batch, expiry, rate, discount and tax twice is one line: their quantities are added.
    const withLine = (prev: PurchaseLine[]) =>
      replaceKey && prev.some((l) => l.key === replaceKey)
        ? prev.map((l) =>
            // The edited line keeps what ties it to its current batch (unless the product itself changed).
            l.key === replaceKey
              ? l.productId === line.productId
                ? { ...line, sourceBatchId: l.sourceBatchId, sourceBatchNumber: l.sourceBatchNumber, sourceQuantity: l.sourceQuantity, soldQuantity: l.soldQuantity }
                : line
              : l,
          )
        : [...prev, line];
    const next = mergeIdenticalLines(withLine(lines).map((l) => ({ ...l })));
    if (next.length < withLine(lines).length) toast.success('Added to the identical line already in the list');
    setLines(next);
    setEditing(null);
  };

  const handleEdit = (line: PurchaseLine) => {
    setEditing({
      key: line.key,
      serial: lines.findIndex((l) => l.key === line.key) + 1,
      draft: {
        productId: line.productId,
        batchNumber: line.batchNumber,
        expiryDate: line.expiryDate,
        quantity: String(line.quantity),
        bonusQuantity: line.bonusQuantity ? String(line.bonusQuantity) : '',
        purchasePrice: String(line.purchasePrice),
        sellingPrice: String(line.sellingPrice),
        discountPercent: line.discountPercent === undefined ? '' : String(line.discountPercent),
        taxPercent: line.taxPercent === undefined ? '' : String(line.taxPercent),
        costRate: bothRates ? String(roundPrice(line.purchasePrice * (1 - (line.discountPercent ?? 0) / 100))) : '',
      },
    });
  };

  const handleRemove = (key: string) => {
    setLines((prev) => prev.filter((l) => l.key !== key));
    if (editing?.key === key) setEditing(null);
  };

  /** Products whose TP or CP this purchase would change: the last line of a product sets them (CP-rate: TP is CP plus the branch %; TP-rate: CP is the rate less the Disc % or the branch %). */
  const buildPriceRows = (): PriceChangeRow[] => {
    const branchPct = (() => {
      const b = branches.find((x) => x.id === branchId);
      return (b?.cpPercentEnabled ?? true) ? (b?.cpPercent ?? 15) : 0;
    })();
    const last = new Map<string, PurchaseLine>();
    for (const l of lines) last.set(l.productId, l);
    const rows: PriceChangeRow[] = [];
    for (const [productId, l] of last) {
      const product = products.find((p) => p.id === productId);
      if (!product) continue;
      const rate = Number(l.purchasePrice);
      const pct = (l.discountPercent ?? 0) > 0 ? (l.discountPercent ?? 0) : branchPct;
      const newCp = rateBasis === 'CP' ? roundPrice(rate) : roundPrice(rate * (1 - pct / 100));
      const newTp = rateBasis === 'TP' ? roundPrice(rate) : roundPrice(newCp * (1 + branchPct / 100));
      const oldCp = product.cp ?? 0;
      const oldTp = product.tp ?? 0;
      if (Math.abs(newCp - oldCp) > 0.005 || Math.abs(newTp - oldTp) > 0.005) {
        rows.push({ productId, name: product.name, oldCp, newCp, oldTp, newTp });
      }
    }
    return rows;
  };

  // Opened with a branch that doesn't exist (e.g. typed URL): send the user back.
  const branchInvalid = !branchesLoading && !!branchId && !branches.some((b) => b.id === branchId);
  useEffect(() => {
    if (branchInvalid) router.replace('/purchases');
  }, [branchInvalid, router]);

  const goToPurchases = () => router.push('/purchases');

  const onSubmit = async (values: PurchaseFormValues) => {
    if (!branchId || lines.length === 0 || isSaving) return;
    if (!values.vendorId) {
      setSubmitError('Select a vendor before receiving this purchase.');
      return;
    }
    setSubmitError(null);
    if (editPurchase) {
      for (const l of lines.filter((x) => x.sourceBatchId && (x.soldQuantity ?? 0) > 0)) {
        if (l.quantity + (l.bonusQuantity ?? 0) < (l.soldQuantity ?? 0)) {
          setSubmitError(`${l.productName}: ${l.soldQuantity} units of batch "${l.sourceBatchNumber}" are already sold, so the quantity cannot go below that.`);
          return;
        }
        if (isBatchMove(l) && (l.soldQuantity ?? 0) >= (l.sourceQuantity ?? 0)) {
          setSubmitError(`${l.productName}: all units of batch "${l.sourceBatchNumber}" are already sold, so its batch cannot be changed.`);
          return;
        }
      }
      // Moving part of a batch needs the user's acknowledgement first.
      if (lines.some(isBatchMove)) {
        setPendingMove(values);
        return;
      }
      await saveEdit(values);
      return;
    }
    const rows = buildPriceRows();
    if (rows.length > 0) {
      setPendingPrices({ values, rows });
      return;
    }
    await submitPurchase(values);
  };

  const saveEdit = async (values: PurchaseFormValues) => {
    if (!editPurchase) return;
    {
      try {
        await update(editPurchase.id, {
          rateBasis,
          cpTpEntry: bothRates,
          vendorId: values.vendorId,
          vendorInvoiceNumber: values.vendorInvoiceNumber || undefined,
          purchaseDate: values.purchaseDate,
          items: lines.map((line) => ({
            productId: line.productId,
            batchNumber: line.batchNumber,
            expiryDate: line.expiryDate,
            quantity: line.quantity,
            bonusQuantity: line.bonusQuantity,
            purchasePrice: line.purchasePrice,
            sellingPrice: line.sellingPrice,
            discountPercent: line.discountPercent,
            taxPercent: line.taxPercent,
            sourceBatchId: line.sourceBatchId,
          })),
        });
        goToPurchases();
      } catch (err) {
        // A 409 means a payment landed or the stock was already sold; the hook already refreshed the
        // invoice. A locked one goes back to the list; a batch conflict keeps the form so it can be fixed.
        if (err instanceof ApiError && err.status === 409 && /locked/i.test(err.message)) goToPurchases();
      }
    }
  };

  const submitPurchase = async (values: PurchaseFormValues, priceUpdates?: PurchasePriceUpdateRequest[], applyOverride?: boolean) => {
    if (!branchId) return;
    // Ask before posting: an advance already paid to this vendor should not be skipped by accident.
    if (applyOverride === undefined && advanceOffered && !applyAdvance && !advanceDeclined) {
      setAdvancePrompt({ values, priceUpdates });
      return;
    }
    const useAdvance = (applyOverride ?? applyAdvance) && advanceOffered;
    try {
      await create({
        branchId,
        rateBasis,
        cpTpEntry: bothRates,
        vendorId: values.vendorId,
        vendorInvoiceNumber: values.vendorInvoiceNumber || undefined,
        purchaseDate: values.purchaseDate,
        paymentStatus: values.paymentStatus,
        amountPaid: Number(values.amountPaid),
        applyAdvance: useAdvance ? true : undefined,
        priceUpdates,
        items: lines.map((line) => ({
          productId: line.productId,
          batchNumber: line.batchNumber,
          expiryDate: line.expiryDate,
          quantity: line.quantity,
          bonusQuantity: line.bonusQuantity,
          purchasePrice: line.purchasePrice,
          sellingPrice: line.sellingPrice,
          discountPercent: line.discountPercent,
          taxPercent: line.taxPercent,
        })),
      });
    } catch {
      // The mutation already toasted the error and createError shows below; keep the form as entered.
      return;
    }
    // Stay on the page for the next purchase, at the same branch.
    reset(freshFormValues());
    setLines([]);
    setEditing(null);
    setApplyAdvance(false);
    setAdvanceDeclined(false);
    setPendingVendorId(null);
    setResetToken((t) => t + 1);
    // Product is disabled until a vendor is picked, so the vendor field is next.
    requestAnimationFrame(() => {
      // The vendor field renders in the header (xl+) and in the body card below; focus whichever is visible.
      const visible = ['purchase-vendor-header', 'purchase-vendor-body']
        .map((id) => document.getElementById(id))
        .find((el) => el && el.offsetParent !== null);
      visible?.focus();
    });
  };

  // The fields sit in the top bar only while it has room for them; otherwise above the line items.
  const headerFits = useTopbarRoom(880);

  const renderPurchaseFields = (inHeader: boolean) => {
    const suffix = inHeader ? 'header' : 'body';
    const labelClass = inHeader
      ? 'text-[10px] font-medium uppercase tracking-wide text-muted-foreground'
      : 'text-xs text-muted-foreground';
    const controlClass = inHeader ? 'h-9 text-sm' : 'max-sm:h-9 max-sm:text-sm';
    return (
      <>
        <div className={inHeader ? 'min-w-[9rem] flex-[2_1_14rem] space-y-0.5' : 'col-span-2 min-w-0 space-y-1 sm:col-span-1 sm:flex-1 sm:min-w-[16rem]'}>
          <Label className={labelClass}>Vendor *</Label>
          <ComboboxWithCreate
            id={`purchase-vendor-${suffix}`}
            value={vendorId}
            onChange={handleVendorChange}
            options={vendors.map((v) => ({ value: v.id, label: v.company }))}
            placeholder={branchId ? 'Select vendor' : 'Select a branch first'}
            searchPlaceholder="Search vendors..."
            disabled={!branchId}
            className={controlClass}
          />
        </div>

        <div className={inHeader ? 'min-w-[6rem] flex-[1_1_9rem] space-y-0.5' : 'w-full space-y-1 sm:w-52'}>
          <Label htmlFor={`vendorInvoiceNumber-${suffix}`} className={labelClass}>
            Vendor invoice #
          </Label>
          <Input
            id={`vendorInvoiceNumber-${suffix}`}
            placeholder="Optional"
            className={controlClass}
            {...register('vendorInvoiceNumber')}
          />
        </div>

        <div className={inHeader ? 'min-w-[8.5rem] flex-[1_1_9rem] space-y-0.5' : 'w-full space-y-1 sm:w-44'}>
          <Label htmlFor={`purchaseDate-${suffix}`} className={labelClass}>
            Purchase date
          </Label>
          <Input
            id={`purchaseDate-${suffix}`}
            type="date"
            className={controlClass}
            {...register('purchaseDate', { required: true })}
          />
        </div>

        <div className={inHeader ? 'min-w-[7rem] flex-[1_1_11rem] space-y-0.5' : 'w-full space-y-1 sm:w-52'}>
          <Label htmlFor={`purchaseBranch-${suffix}`} className={labelClass}>
            Branch *
          </Label>
          {isEdit || branchField.locked ? (
            <Input id={`purchaseBranch-${suffix}`} value={branchName ?? ''} disabled readOnly className={controlClass} />
          ) : (
            <Select value={branchId ?? ''} onValueChange={handleBranchChange}>
              <SelectTrigger id={`purchaseBranch-${suffix}`} aria-label="Branch" className={controlClass}>
                <SelectValue placeholder="Select branch" />
              </SelectTrigger>
              <SelectContent>
                {branches.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.isMain ? `${b.name} (Main)` : b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </>
    );
  };

  return (
    <PageAccessGuard requires={isEdit ? 'purchases:update' : 'purchases:create'}>
      <TopbarContent>
        <button
          type="button"
          onClick={goToPurchases}
          title="Back to Purchases"
          aria-label="Back to Purchases"
          className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="min-w-[8rem] max-w-[24rem] shrink">
          <h1 className="truncate text-lg font-bold leading-tight tracking-tight">
            {isEdit ? `Edit Purchase ${editPurchase.purchaseNumber}` : 'New Purchase'}
          </h1>
          <p className="truncate text-xs leading-tight text-muted-foreground">
            {isEdit ? 'Stock is adjusted; changing the batch of a partly sold line moves only the units still in stock' : branchName ? `Receiving stock at ${branchName}` : 'Receiving stock'}
          </p>
        </div>
        {headerFits && <div className="ml-4 flex min-w-0 flex-1 items-end gap-3">{renderPurchaseFields(true)}</div>}
      </TopbarContent>

      {saveError && (
        <Alert variant="destructive" className="mb-6">
          <AlertCircle className="h-4 w-4" />
          <span>{saveError instanceof ApiError ? saveError.message : isEdit ? 'Failed to update purchase' : 'Failed to create purchase'}</span>
        </Alert>
      )}

      {submitError && (
        <Alert variant="destructive" className="mb-6">
          <AlertCircle className="h-4 w-4" />
          <span>{submitError}</span>
        </Alert>
      )}

      {resumed && (
        <Alert className="mb-3 flex items-center justify-between gap-3">
          <span>Resumed your unfinished purchase.</span>
          <Button type="button" variant="outline" size="sm" onClick={discardDraft}>
            Discard draft
          </Button>
        </Alert>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="-mt-2 space-y-3 sm:-mt-3 sm:space-y-4">
        {/* Below xl the top bar has no room for these, so they sit above the line items instead. */}
        <CollapsibleSection
          className={`rounded-lg border p-2 sm:p-3 ${headerFits ? 'hidden' : ''}`}
          contentClassName="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end sm:gap-3"
          forceOpen={!vendorId}
          defaultOpen={!isEdit}
          summary={
            <>
              <span className="font-medium">{vendors.find((v) => v.id === vendorId)?.company ?? 'Select vendor'}</span>
              <span className="text-muted-foreground">
                {' · '}
                {purchaseDate}
                {branchName ? ` · ${branchName}` : ''}
              </span>
            </>
          }
        >
          {renderPurchaseFields(false)}
        </CollapsibleSection>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <Label>Line items</Label>
            <div role="radiogroup" aria-label="Rate basis" className="flex items-center gap-4 text-sm">
              {(['TP', 'CP', 'BOTH'] as const).map((basis) => (
                <label
                  key={basis}
                  className={`flex items-center gap-1.5 ${lines.length > 0 ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
                >
                  <input
                    type="radio"
                    name="rateBasis"
                    className="size-4 accent-primary"
                    checked={basis === 'BOTH' ? bothRates : !bothRates && rateBasis === basis}
                    disabled={lines.length > 0}
                    onChange={() => {
                      setBothRates(basis === 'BOTH');
                      setRateBasis(basis === 'CP' ? 'CP' : 'TP');
                    }}
                  />
                  {basis === 'BOTH' ? 'CP/TP' : `Rate (${basis})`}
                </label>
              ))}
              {lines.length > 0 && <span className="text-xs text-muted-foreground">Remove the lines to change it.</span>}
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border">
            <PurchaseEntryRow
              key={`${editing?.key ?? 'new'}-${resetToken}`}
              products={vendorScopedProducts}
              vendorProducts={activeVendorProducts}
              vendorId={vendorId}
              branchId={branchId}
              rateBasis={rateBasis}
              bothRates={bothRates}
              cpDefaultPercent={(() => {
                const b = branches.find((x) => x.id === branchId);
                return (b?.cpPercentEnabled ?? true) ? (b?.cpPercent ?? 15) : 0;
              })()}
              serial={lines.length + 1}
              editing={editing}
              onCommit={handleCommit}
              onCancelEdit={() => setEditing(null)}
            />
            <PurchaseLinesList
              rateBasis={rateBasis}
              bothRates={bothRates}
              lines={lines}
              editingKey={editing?.key ?? null}
              onEdit={handleEdit}
              onRemove={handleRemove}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Press Enter in Tax % to add the line, Esc to clear the entry row.
          </p>
        </div>

        {advanceOffered && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/40 bg-primary/5 p-4">
            <p className="text-sm">
              You have already paid this vendor <span className="font-semibold tabular-nums">{wholeAmount(advanceBalance)}</span> in advance.
              {applyAdvance ? (
                <>
                  {' '}
                  <span className="font-semibold tabular-nums">{wholeAmount(advanceUsed)}</span> will be paid from it
                  {advanceBalance - advanceUsed > 0.005 && (
                    <> and <span className="font-semibold tabular-nums">{moneyAmount(advanceBalance - advanceUsed)}</span> stays as advance</>
                  )}
                  .
                </>
              ) : (
                <> Do you want to adjust it in this purchase?</>
              )}
            </p>
            <Button type="button" size="sm" variant={applyAdvance ? 'outline' : 'default'} onClick={() => setApplyAdvance((v) => !v)}>
              {applyAdvance ? "Don't apply" : 'Apply advance'}
            </Button>
          </div>
        )}

        <div className="flex flex-wrap items-end justify-between gap-4 rounded-lg border p-4">
          {isEdit ? (
            <p className="text-sm text-muted-foreground">
              {(editPurchase?.amountPaid ?? 0) > 0
                ? `Payment of ${wholeAmount(editPurchase!.amountPaid)} is already recorded and stays as it is; the payment status follows the new total.`
                : 'Unpaid purchase: payment is recorded separately after saving.'}
            </p>
          ) : (
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Payment status</Label>
              <Select
                value={paymentStatus}
                onValueChange={(v) => setValue('paymentStatus', v as PaymentStatus)}
              >
                <SelectTrigger className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={PaymentStatus.UNPAID}>Unpaid</SelectItem>
                  <SelectItem value={PaymentStatus.PARTIAL}>Partial</SelectItem>
                  <SelectItem value={PaymentStatus.PAID}>Paid</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="amountPaid">Amount paid</Label>
              <Input id="amountPaid" type="number" step="1" {...register('amountPaid')} />
            </div>
          </div>
          )}
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Grand total</p>
            <p className="text-2xl font-semibold tabular-nums">{wholeAmount(grandTotal)}</p>
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              // Cancel means "abandon this purchase": the draft goes too (the back arrow keeps it).
              draft.clear(true);
              goToPurchases();
            }}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={isSaving || !branchId || lines.length === 0}>
            {isSaving ? (isEdit ? 'Saving...' : 'Receiving...') : isEdit ? 'Save Changes' : 'Receive Purchase'}
          </Button>
        </div>
      </form>

      {advancePrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md space-y-4 rounded-lg border bg-background p-6 shadow-lg">
            <h2 className="text-lg font-semibold">Apply vendor advance?</h2>
            <p className="text-sm text-muted-foreground">
              {vendors.find((v) => v.id === vendorId)?.company ?? 'This vendor'} has an advance of{' '}
              <span className="font-semibold tabular-nums text-foreground">{moneyAmount(advanceBalance)}</span>. Apply{' '}
              <span className="font-semibold tabular-nums text-foreground">{moneyAmount(advanceOffer)}</span> to this purchase?
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={isCreating}
                onClick={() => {
                  const { values, priceUpdates } = advancePrompt;
                  setAdvancePrompt(null);
                  setAdvanceDeclined(true);
                  void submitPurchase(values, priceUpdates, false);
                }}
              >
                No, keep unpaid
              </Button>
              <Button
                type="button"
                disabled={isCreating}
                onClick={() => {
                  const { values, priceUpdates } = advancePrompt;
                  setAdvancePrompt(null);
                  setApplyAdvance(true);
                  void submitPurchase(values, priceUpdates, true);
                }}
              >
                Apply advance
              </Button>
            </div>
          </div>
        </div>
      )}

      {pendingPrices && (
        <PriceChangeDialog
          rows={pendingPrices.rows}
          isSaving={isCreating}
          onCancel={() => setPendingPrices(null)}
          onConfirm={async (updates) => {
            const { values } = pendingPrices;
            try {
              await submitPurchase(values, updates);
            } finally {
              setPendingPrices(null);
            }
          }}
        />
      )}

      <Dialog open={pendingMove !== null} onOpenChange={(open) => !open && setPendingMove(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change batch of sold stock?</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 text-sm">
            {lines.filter(isBatchMove).map((l) => (
              <p key={l.key}>
                <span className="font-medium">{l.productName}</span>: {l.soldQuantity} of {l.sourceQuantity} units of batch{' '}
                <span className="font-medium">{l.sourceBatchNumber}</span> are already sold, so they stay on that batch. Only the remaining{' '}
                {l.quantity + (l.bonusQuantity ?? 0) - (l.soldQuantity ?? 0)} move to batch <span className="font-medium">{l.batchNumber}</span>. The purchase will show two rows for this product.
              </p>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingMove(null)}>Cancel</Button>
            <Button
              disabled={isSaving}
              onClick={async () => {
                const values = pendingMove;
                setPendingMove(null);
                if (values) await saveEdit(values);
              }}
            >
              I acknowledge, save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={pendingVendorId !== null} onOpenChange={(open) => !open && setPendingVendorId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change vendor?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Changing the vendor will clear all line items you have added.
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPendingVendorId(null)}>
              Keep current vendor
            </Button>
            <Button type="button" onClick={confirmVendorChange}>
              Change vendor
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </PageAccessGuard>
  );
}
