'use client';

import { customerOption } from '@/lib/party-label';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Controller, useForm } from 'react-hook-form';
import { AlertCircle, ArrowLeft, ChevronDown } from 'lucide-react';
import {
  Alert,
  Button,
  ComboboxWithCreate,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  CollapsibleSection,
  toast,
} from '@medicore/ui';
import { TopbarContent, useTopbarRoom } from '@/components/layout/topbar-slot';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import { useCustomerAdvance, useDropPendingOrder, useOrderBookers, useSales, useUpdatePendingOrder } from '@/hooks/use-sales';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { useCustomers } from '@/hooks/use-customers';
import { useFormDraft } from '@/hooks/use-form-draft';
import { CHALLANS_KEY, useCreateChallan, useOpenChallans } from '@/hooks/use-delivery-challans';
import { useTenantQueryClient } from '@/lib/tenant-query';
import { useProducts } from '@/hooks/use-products';
import { useBranchField } from '@/hooks/use-branch-field';
import { useBranches } from '@/hooks/use-branches';
import { ApiError } from '@/lib/api-client';
import { PaymentMethod, PaymentStatus, SaleStatus } from '@medicore/shared-types';
import { CustomerDialog } from '../../customers/components/customer-dialog';
import { SaleEntryRow, type EditTarget } from './sale-entry-row';
import { SaleLinesList } from './sale-lines-list';
import { lineTotal, mergeIdenticalSaleLines, usedByBatch, type SaleLine } from './sale-line-utils';
import type { Customer, DeliveryChallan, Sale, SaleItem } from '@medicore/shared-types';
import { moneyAmount, roundMoney, wholeAmount } from '@/lib/whole-amount';

interface SaleFormValues {
  customerId?: string;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  amountPaid: number;
  /** Remarks: saved as the sale's `notes`. */
  notes?: string;
}

/** What is kept when a new sale is left unfinished (entry row excluded: only added lines and the header fields). */
interface SaleDraft {
  values: SaleFormValues;
  lines: SaleLine[];
  branch: string;
  booker: string;
  challanIds: string[];
}

/** Lines of an existing sale, one per batch allocation; allocations of one item share a groupId. */
function linesFromSale(sale: Sale): SaleLine[] {
  return linesFromItems(sale.items, 'existing');
}

/** The locked lines of a delivery challan: their stock is already out, so the sale takes none for them. */
function linesFromChallan(challan: DeliveryChallan): SaleLine[] {
  return linesFromItems(challan.items, `dc-${challan.id}`).map((line) => ({ ...line, fromChallan: true, challanNumber: challan.challanNumber }));
}

function linesFromItems(items: SaleItem[], prefix: string): SaleLine[] {
  return items.flatMap((item, index) => {
    // Free units ride on the line of their own batch; a batch with only bonus gets a line of its own.
    const bonusOf = new Map<string, number>();
    for (const b of item.bonusAllocations ?? []) bonusOf.set(b.batchId, (bonusOf.get(b.batchId) ?? 0) + b.quantity);
    const at = (allocation: { batchId: string; batchNumber: string }, quantity: number, bonus: number): SaleLine => ({
      key: `${prefix}-${index}-${allocation.batchId}`,
      groupId: `${prefix}-${index}`,
      productId: item.productId,
      productName: item.productName,
      batchId: allocation.batchId,
      batchNumber: allocation.batchNumber,
      quantity,
      bonus,
      unitPrice: item.unitPrice,
      discountPercent: item.discountPercent,
      taxPercent: item.taxPercent,
      ...(item.fromChallan ? { fromChallan: true } : {}),
    });
    const paidLines = item.batchAllocations.map((allocation) => {
      const bonus = bonusOf.get(allocation.batchId) ?? 0;
      bonusOf.delete(allocation.batchId);
      return at(allocation, allocation.quantity, bonus);
    });
    const bonusOnly = (item.bonusAllocations ?? []).filter((b) => bonusOf.has(b.batchId)).map((b) => {
      const bonus = bonusOf.get(b.batchId)!;
      bonusOf.delete(b.batchId);
      return at(b, 0, bonus);
    });
    return [...paidLines, ...bonusOnly];
  });
}

/** The walk-in customer: flagged by the API, or (as a fallback) named like it. */
const isWalkInCustomer = (c: Customer) => !!c.isWalkIn || c.name.trim().toLowerCase() === 'walk-in customer';

/** The New Sale screen, or (with `editSale`) the same screen prefilled to edit an unpaid sale. */
export function SaleFormPage({ editSale }: { editSale?: Sale }) {
  const router = useRouter();

  const { branches, isLoading: branchesLoading } = useBranches();
  const branchField = useBranchField();
  // The sale's branch is this form's own field (defaults to the main branch, locked for branch users), never the top bar.
  const [pickedBranch, setPickedBranch] = useState(editSale?.branchId ?? '');
  const mainBranchId = (branches.find((b) => b.isMain) ?? branches[0])?.id;
  const branchId = editSale?.branchId ?? (pickedBranch || branchField.defaultBranchId || mainBranchId || null);
  // Products are per branch: the picker lists the sale's own branch, not the top-bar one.
  const { user } = useAuth();
  const { isAdmin, has } = usePermissions();
  // Order Booker: whoever placed the sale. Everyone defaults to themselves; only admins get a select to book for
  // others. The server stamps the name from the user record, so only the id is ever sent.
  const canPickBooker = isAdmin;
  const { orderBookers } = useOrderBookers(editSale ? null : branchId, !editSale);
  const [pickedBooker, setPickedBooker] = useState('');
  const ownId = user?.userId ?? '';
  const orderBookerId =
    pickedBooker && orderBookers.some((o) => o.id === pickedBooker) ? pickedBooker : ownId;
  const orderBookerName = editSale
    ? editSale.orderBookerName
    : (orderBookers.find((o) => o.id === orderBookerId)?.name ?? user?.fullName ?? '');
  const { customers } = useCustomers(undefined, branchId);
  const { products } = useProducts({ branchId });
  const { create, isCreating, createError, update, isUpdating, updateError } = useSales(branchId);
  const { updateOrder, isUpdatingOrder, updateOrderError } = useUpdatePendingOrder(branchId);
  const dropPendingOrder = useDropPendingOrder();
  const isEdit = !!editSale;
  // An order still waiting in Process Orders: its Order Booker edits it here, and it is saved as an order, not an invoice.
  const isPendingOrder = editSale?.status === SaleStatus.PENDING;
  const isSaving = isCreating || isUpdating || isUpdatingOrder;
  const saveError = isPendingOrder ? updateOrderError : isEdit ? updateError : createError;
  // The original sale's stock counts as available again while it is being edited.
  const restoreByBatch = useMemo(() => usedByBatch(editSale ? linesFromSale(editSale) : []), [editSale]);

  const branchName = branches.find((b) => b.id === branchId)?.name;

  const [customerDialogOpen, setCustomerDialogOpen] = useState(false);
  const [lines, setLines] = useState<SaleLine[]>(() => (editSale ? linesFromSale(editSale) : []));
  const [editing, setEditing] = useState<EditTarget | null>(null);
  // Delivery challans of the customer already put into this sale, and the confirm pop-up for making a new one.
  const [challanIds, setChallanIds] = useState<string[]>([]);
  const [challanPrompt, setChallanPrompt] = useState(false);
  // An unfinished new sale is kept as a draft: leave for another menu and come back to find it as it was.
  const draft = useFormDraft<SaleDraft>('sale', !editSale);
  const [draftReady, setDraftReady] = useState(false);
  const [resumed, setResumed] = useState(false);
  // Set while a restored customer is applied, so the customer-change effect does not wipe the restored challan lines.
  const restoringCustomer = useRef(false);
  // Bumped after each completed sale to remount the entry row (clears it and refocuses Product).
  const [resetToken, setResetToken] = useState(0);

  const { register, handleSubmit, control, setValue, watch, reset } = useForm<SaleFormValues>({
    defaultValues: {
      customerId: editSale?.customerId,
      paymentMethod: editSale?.paymentMethod ?? PaymentMethod.CASH,
      paymentStatus: PaymentStatus.UNPAID,
      amountPaid: 0,
      notes: editSale?.notes ?? '',
    },
  });

  const customerId = watch('customerId');
  const { openChallans } = useOpenChallans(branchId, customerId, !isEdit);
  const createChallan = useCreateChallan();
  const queryClient = useTenantQueryClient();
  const paymentMethod = watch('paymentMethod');
  const paymentStatus = watch('paymentStatus');

  // Totals come from the committed lines only, never from the entry row's preview.
  // The invoice total is a whole amount (1,012.2 becomes 1,012); the lines keep their decimals.
  const grandTotal = Math.round(lines.reduce((sum, line) => sum + lineTotal(line), 0));

  // A customer's unspent advance (e.g. from a return) can pay this invoice; the cashier has to accept it.
  const { advanceBalance, canApply: canApplyAdvance } = useCustomerAdvance(branchId, isEdit ? undefined : customerId);
  const [applyAdvance, setApplyAdvance] = useState(false);
  const [advancePrompt, setAdvancePrompt] = useState(false);
  const [advanceDeclined, setAdvanceDeclined] = useState(false);
  useEffect(() => {
    setApplyAdvance(false);
    setAdvanceDeclined(false);
    // Challan lines belong to the customer they were made for.
    if (restoringCustomer.current) {
      restoringCustomer.current = false;
      return;
    }
    if (!isEdit) {
      setChallanIds([]);
      setLines((prev) => (prev.some((l) => l.fromChallan) ? prev.filter((l) => !l.fromChallan) : prev));
    }
  }, [customerId, isEdit]);
  // Resume the draft once, as soon as the user is known.
  useEffect(() => {
    if (!draft.enabled || draftReady) return;
    const saved = draft.read();
    if (saved && (saved.lines.length > 0 || saved.values.customerId)) {
      if (saved.values.customerId) restoringCustomer.current = true;
      setPickedBranch(saved.branch);
      setPickedBooker(saved.booker);
      setLines(saved.lines);
      setChallanIds(saved.challanIds);
      reset(saved.values);
      setResumed(true);
    }
    setDraftReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.enabled, draftReady]);

  const draftNotes = watch('notes');
  const draftAmountPaid = watch('amountPaid');
  useEffect(() => {
    if (!draft.enabled || !draftReady) return;
    const empty = lines.length === 0 && !customerId && !(draftNotes ?? '').trim();
    draft.write(
      empty
        ? null
        : {
            values: { customerId, paymentMethod, paymentStatus, amountPaid: Number(draftAmountPaid) || 0, notes: draftNotes },
            lines,
            branch: pickedBranch,
            booker: pickedBooker,
            challanIds,
          },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.enabled, draftReady, lines, customerId, paymentMethod, paymentStatus, draftAmountPaid, draftNotes, pickedBranch, pickedBooker, challanIds]);

  // Throws the draft away and starts the form again from empty.
  const discardDraft = () => {
    reset({ paymentMethod: PaymentMethod.CASH, paymentStatus: PaymentStatus.UNPAID, amountPaid: 0, customerId: undefined, notes: '' });
    setLines([]);
    setChallanIds([]);
    setEditing(null);
    setPickedBranch('');
    setPickedBooker('');
    setResumed(false);
    setResetToken((t) => t + 1);
    draft.clear();
  };

  const advanceOffer = Math.min(advanceBalance, grandTotal);
  const advanceOffered = !isEdit && canApplyAdvance && advanceBalance > 0.005 && advanceOffer > 0.005;
  const advanceUsed = applyAdvance && advanceOffered ? advanceOffer : 0;

  const syncAmountToStatus = (v: PaymentStatus) => {
    if (v === PaymentStatus.PAID) setValue('amountPaid', grandTotal);
    else if (v === PaymentStatus.UNPAID) setValue('amountPaid', 0);
  };
  const selectedCustomer = customers.find((c) => c.id === customerId);
  // Only an admin can sell to the walk-in customer; for anyone else it is not offered on a new sale (an existing sale keeps it).
  const hideWalkIn = !isAdmin && !isEdit;
  useEffect(() => {
    if (hideWalkIn && selectedCustomer && isWalkInCustomer(selectedCustomer)) setValue('customerId', undefined);
  }, [hideWalkIn, selectedCustomer, setValue]);
  // Sale information is open until a customer is chosen, then folds away; the header toggles it back.
  const [infoOpen, setInfoOpen] = useState(true);
  useEffect(() => {
    if (customerId) setInfoOpen(false);
  }, [customerId]);
  // The branch's walk-in customer always pays in full.
  // The figures in the Summary panel: line subtotal, discount and tax, then what the customer owes before and after.
  const summary = (() => {
    let subtotal = 0;
    let discount = 0;
    let tax = 0;
    for (const l of lines) {
      const gross = roundMoney((l.quantity || 0) * (l.unitPrice || 0));
      const off = roundMoney(gross * ((l.discountPercent || 0) / 100));
      subtotal += gross;
      discount += off;
      tax += roundMoney((gross - off) * ((l.taxPercent || 0) / 100));
    }
    const previous = isEdit ? 0 : (selectedCustomer?.outstandingBalance ?? 0);
    const paidNow = Number(draftAmountPaid) || 0;
    return { subtotal, discount, tax, previous, paidNow, after: previous + grandTotal - advanceUsed - paidNow };
  })();
  const mustPayInFull = !isEdit && !!selectedCustomer?.isWalkIn;

  useEffect(() => {
    if (mustPayInFull && paymentStatus !== PaymentStatus.PAID) setValue('paymentStatus', PaymentStatus.PAID);
  }, [mustPayInFull, paymentStatus, setValue]);

  useEffect(() => {
    if (isEdit) return;
    if (paymentStatus === PaymentStatus.PAID) setValue('amountPaid', grandTotal);
    else if (paymentStatus === PaymentStatus.UNPAID) setValue('amountPaid', 0);
  }, [isEdit, paymentStatus, grandTotal, setValue]);

  // Opened with a branch that doesn't exist (e.g. typed URL): send the user back.
  const branchInvalid = !branchesLoading && !!branchId && !branches.some((b) => b.id === branchId);
  useEffect(() => {
    if (branchInvalid) router.replace('/sales');
  }, [branchInvalid, router]);

  const goToSales = () => router.push(isPendingOrder ? '/sales/pending-orders' : '/sales');

  const handleCustomerCreated = (customer: Customer) => {
    setValue('customerId', customer.id);
  };

  const handleCommit = (newLines: SaleLine[], replaceGroupId: string | null) => {
    const withNew = (prev: SaleLine[]) => {
      const at = replaceGroupId ? prev.findIndex((l) => l.groupId === replaceGroupId) : -1;
      if (at < 0) return [...prev, ...newLines];
      const rest = prev.filter((l) => l.groupId !== replaceGroupId);
      rest.splice(at, 0, ...newLines);
      return rest;
    };
    // The same product, batch, price, discount and tax twice is one line: their quantities (and bonus) are added.
    const combined = withNew(lines);
    const next = mergeIdenticalSaleLines(combined.map((l) => ({ ...l })));
    if (next.length < combined.length) toast.success('Added to the identical line already in the list');
    // First product for a customer who has delivery challans: their items come in too, locked.
    const waiting = !isEdit && challanIds.length === 0 ? openChallans : [];
    if (waiting.length > 0) {
      setLines([...waiting.flatMap(linesFromChallan), ...next]);
      setChallanIds(waiting.map((c) => c.id));
      toast.info(`${selectedCustomer?.name ?? 'This customer'} has delivery challan ${waiting.map((c) => c.challanNumber).join(', ')}. Its items were added and are locked.`);
    } else {
      setLines(next);
    }
    setEditing(null);
  };

  // A line split across batches is edited as one entry: combined qty, starting at its first batch.
  const handleEdit = (line: SaleLine) => {
    if (line.fromChallan) return;
    const at = lines.findIndex((l) => l.groupId === line.groupId);
    const group = lines.filter((l) => l.groupId === line.groupId);
    const first = group[0];
    setEditing({
      groupId: line.groupId,
      serial: at + 1,
      draft: {
        productId: first.productId,
        batchId: first.batchId,
        quantity: String(group.reduce((sum, l) => sum + l.quantity, 0)),
        bonusQuantity: group.some((l) => l.bonus) ? String(group.reduce((sum, l) => sum + l.bonus, 0)) : '',
        unitPrice: String(first.unitPrice),
        discountPercent: first.discountPercent === undefined ? '' : String(first.discountPercent),
        taxPercent: first.taxPercent === undefined ? '' : String(first.taxPercent),
      },
    });
  };

  const handleRemove = (key: string) => {
    setLines((prev) => prev.filter((l) => l.key !== key || l.fromChallan));
  };

  const onSubmit = async (values: SaleFormValues, applyOverride?: boolean) => {
    if (!branchId || lines.length === 0 || isSaving) return;
    // Challan lines are not sent as lines: the server adds them from their challans without taking the stock again.
    const items = lines.filter((line) => !line.fromChallan).map((line) => ({
      productId: line.productId,
      // A bonus-only row (quantity 0) has no paid batch pick.
      manualAllocations: line.quantity > 0 ? [{ batchId: line.batchId, quantity: line.quantity }] : [],
      quantity: line.quantity,
      bonusQuantity: line.bonus || undefined,
      bonusManualAllocations: line.bonus > 0 ? [{ batchId: line.batchId, quantity: line.bonus }] : undefined,
      unitPrice: line.unitPrice,
      discountPercent: line.discountPercent,
      taxPercent: line.taxPercent,
    }));
    if (editSale) {
      try {
        if (isPendingOrder) {
          await updateOrder({ id: editSale.id, dto: { customerId: values.customerId || undefined, notes: values.notes?.trim() ?? '', items } });
          goToSales();
          return;
        }
        await update(editSale.id, { customerId: values.customerId || undefined, notes: values.notes?.trim() ?? '', items });
        goToSales();
      } catch (err) {
        // A 409 means a payment/return landed meanwhile; the hook already refreshed the invoice, so
        // leave this screen for the list where it now shows as locked. A pending order that was confirmed meanwhile
        // must not linger in Pending Orders, so it leaves the cached lists first.
        if (err instanceof ApiError && err.status === 409) {
          if (isPendingOrder) dropPendingOrder(editSale.id);
          goToSales();
        }
      }
      return;
    }
    try {
      await create({
        branchId,
        orderBookerId: canPickBooker ? orderBookerId : undefined,
        customerId: values.customerId || undefined,
        paymentMethod: isEdit ? values.paymentMethod : PaymentMethod.CASH,
        paymentStatus: values.paymentStatus,
        amountPaid: Number(values.amountPaid),
        notes: values.notes?.trim() || undefined,
        applyAdvance: (applyOverride ?? advanceUsed > 0) && advanceOffered ? true : undefined,
        items,
        deliveryChallanIds: challanIds.length > 0 ? challanIds : undefined,
      });
    } catch {
      // The mutation already toasted the error and createError shows below; keep the form as entered.
      return;
    }
    if (challanIds.length > 0) queryClient.invalidateQueries({ queryKey: CHALLANS_KEY });
    // Stay on the page for the next sale, on the same branch.
    reset({ paymentMethod: PaymentMethod.CASH, paymentStatus: PaymentStatus.UNPAID, amountPaid: 0, customerId: undefined, notes: '' });
    setLines([]);
    setChallanIds([]);
    setEditing(null);
    setApplyAdvance(false);
    setAdvanceDeclined(false);
    setResetToken((t) => t + 1);
  };

  // Hands the goods over without placing an order: the stock leaves, nothing is billed, and the items wait for this
  // customer's next sale. Only the lines added on this screen go into the challan (earlier challan lines stay theirs).
  const newLines = lines.filter((l) => !l.fromChallan);
  const onCreateChallan = async (values: SaleFormValues) => {
    if (!branchId || !values.customerId || newLines.length === 0 || createChallan.isPending) return;
    try {
      await createChallan.mutateAsync({
        branchId,
        orderBookerId: canPickBooker ? orderBookerId : undefined,
        customerId: values.customerId,
        notes: values.notes?.trim() || undefined,
        items: newLines.map((line) => ({
          productId: line.productId,
          manualAllocations: line.quantity > 0 ? [{ batchId: line.batchId, quantity: line.quantity }] : [],
          quantity: line.quantity,
          bonusQuantity: line.bonus || undefined,
          bonusManualAllocations: line.bonus > 0 ? [{ batchId: line.batchId, quantity: line.bonus }] : undefined,
          unitPrice: line.unitPrice,
          discountPercent: line.discountPercent,
          taxPercent: line.taxPercent,
        })),
      });
    } catch {
      return; // the hook already toasted the error; keep the form as entered
    }
    setChallanPrompt(false);
    // The lines now live in the challan, so the draft must not bring them back.
    draft.clear(true);
    router.push('/delivery-challans');
  };

  // Customers and products belong to a branch, so changing it clears the customer and the lines.
  const handleBranchChange = (nextBranchId: string) => {
    if (nextBranchId === branchId) return;
    setPickedBranch(nextBranchId);
    // Who may sell differs per branch, so the Order Booker goes back to the signed-in user.
    setPickedBooker('');
    setValue('customerId', undefined);
    setLines([]);
    setEditing(null);
  };

  // The fields sit in the top bar only while it has room for them; otherwise above the line items.
  const headerFits = false;

  const renderCustomerAndMethod = (inHeader: boolean) => {
    const labelClass = inHeader
      ? 'text-[10px] font-medium uppercase tracking-wide text-muted-foreground'
      : 'text-[13px] font-medium text-foreground';
    return (
      <>
        <div className={inHeader ? 'min-w-[9rem] flex-[2_1_14rem] space-y-0.5' : 'order-1 min-w-0 space-y-1.5'}>
          <Label className={labelClass}>Customer</Label>
          <Controller
            control={control}
            name="customerId"
            render={({ field: { value, onChange } }) => (
              <ComboboxWithCreate
                value={value}
                onChange={onChange}
                options={customers
                  .filter((c) => (c.isActive !== false || c.id === customerId) && (!hideWalkIn || !isWalkInCustomer(c)))
                  .map(customerOption)}
                placeholder={branchId ? 'Select a customer' : 'Select a branch first'}
                disabled={!branchId}
                onCreateNew={() => setCustomerDialogOpen(true)}
                createLabel={() => 'Create new customer'}
                className={inHeader ? 'h-9 text-sm' : 'max-sm:h-9 max-sm:text-sm'}
              />
            )}
          />
          {!inHeader && !isEdit && selectedCustomer && (
            <p className="text-xs text-muted-foreground">Previous balance {wholeAmount(summary.previous)} · Advance {wholeAmount(advanceBalance)}</p>
          )}
        </div>
        <div className={inHeader ? 'min-w-[6rem] flex-[1_1_9rem] space-y-0.5' : 'hidden'}>
          <Label className={labelClass}>Payment method</Label>
          <Controller
            control={control}
            name="paymentMethod"
            render={({ field: { value, onChange } }) => (
              <Select
                value={value}
                onValueChange={(v) => {
                  onChange(v);
                  if (!isEdit) syncAmountToStatus(v as PaymentStatus);
                }}
              >
                <SelectTrigger className={inHeader ? 'h-9 text-sm' : 'max-sm:h-9 max-sm:text-sm'}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={PaymentMethod.CASH}>Cash</SelectItem>
                  <SelectItem value={PaymentMethod.CARD}>Card</SelectItem>
                  <SelectItem value={PaymentMethod.CREDIT}>Credit</SelectItem>
                  <SelectItem value={PaymentMethod.BANK_TRANSFER}>Bank transfer</SelectItem>
                </SelectContent>
              </Select>
            )}
          />
        </div>
        <div className={inHeader ? 'min-w-[7rem] flex-[1_1_11rem] space-y-0.5' : 'order-2 min-w-0 space-y-1.5'}>
          <Label htmlFor={`saleBranch-${inHeader ? 'header' : 'body'}`} className={labelClass}>
            Branch *
          </Label>
          {isEdit || branchField.locked ? (
            <Input
              id={`saleBranch-${inHeader ? 'header' : 'body'}`}
              value={branchName ?? ''}
              disabled
              readOnly
              className={inHeader ? 'h-9 text-sm' : 'max-sm:h-9 max-sm:text-sm'}
            />
          ) : (
            <Select value={branchId ?? ''} onValueChange={handleBranchChange}>
              <SelectTrigger
                id={`saleBranch-${inHeader ? 'header' : 'body'}`}
                aria-label="Branch"
                className={inHeader ? 'h-9 text-sm' : 'max-sm:h-9 max-sm:text-sm'}
              >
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
        <div className={inHeader ? 'min-w-[7rem] flex-[1_1_11rem] space-y-0.5' : 'order-3 min-w-0 space-y-1.5'}>
          <Label htmlFor={`saleOrderBooker-${inHeader ? 'header' : 'body'}`} className={labelClass}>
            Order Booker
          </Label>
          {isEdit || !canPickBooker ? (
            <Input
              id={`saleOrderBooker-${inHeader ? 'header' : 'body'}`}
              value={orderBookerName}
              disabled
              readOnly
              className={inHeader ? 'h-9 text-sm' : 'max-sm:h-9 max-sm:text-sm'}
            />
          ) : (
            <Select value={orderBookerId} onValueChange={setPickedBooker}>
              <SelectTrigger
                id={`saleOrderBooker-${inHeader ? 'header' : 'body'}`}
                aria-label="Order Booker"
                className={inHeader ? 'h-9 text-sm' : 'max-sm:h-9 max-sm:text-sm'}
              >
                <SelectValue placeholder={orderBookerName || 'Select Order Booker'} />
              </SelectTrigger>
              <SelectContent>
                {orderBookers.map((o) => (
                  <SelectItem key={o.id} value={o.id}>
                    {o.name}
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
    <PageAccessGuard requires={isPendingOrder ? 'pending_orders:read' : isEdit ? 'sales:edit_return' : 'sales:create'}>
      <TopbarContent>
        <span hidden />
      </TopbarContent>

      <div className="mc-up mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 items-start gap-3">
          <button
            type="button"
            onClick={goToSales}
            title={isPendingOrder ? 'Back to Pending Orders' : 'Back to Sales'}
            aria-label={isPendingOrder ? 'Back to Pending Orders' : 'Back to Sales'}
            className="mt-1 flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground shadow-sm hover:text-foreground"
          >
            <ArrowLeft className="size-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold leading-tight tracking-tight sm:text-[1.625rem]">{isPendingOrder ? `Edit Order ${editSale.orderNumber}` : isEdit ? `Edit Invoice ${editSale.invoiceNumber}` : 'New sale'}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{isPendingOrder ? 'Waiting in Process Orders; saving updates it there' : isEdit ? 'Payments and returns are blocked once money is recorded' : branchName ? `Selling from ${branchName}` : 'Selling'}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              // Discard means "abandon this sale": the draft goes too (the back arrow keeps it).
              draft.clear(true);
              goToSales();
            }}
          >
            Discard
          </Button>
          {!isEdit && (
            <Button type="button" variant="outline" onClick={goToSales} title="Your unfinished sale is kept and resumes next time">
              Save draft
            </Button>
          )}
          <Button
            type="submit"
            form="sale-form"
            disabled={isSaving || !branchId || !customerId || lines.length === 0}
            title={customerId ? undefined : 'Choose a customer first'}
          >
            {isSaving ? (isEdit ? 'Saving...' : 'Saving...') : isEdit ? 'Save Changes' : 'Save invoice'}
          </Button>
        </div>
      </div>

      {saveError && (
        <Alert variant="destructive" className="mb-6">
          <AlertCircle className="h-4 w-4" />
          <span>{saveError instanceof ApiError ? saveError.message : isPendingOrder ? 'Failed to update order' : isEdit ? 'Failed to update sale' : 'Failed to create sale'}</span>
        </Alert>
      )}

      {resumed && (
        <Alert className="mb-3 flex items-center justify-between gap-3">
          <span>Resumed your unfinished sale.</span>
          <Button type="button" variant="outline" size="sm" onClick={discardDraft}>
            Discard draft
          </Button>
        </Alert>
      )}

      <form
        id="sale-form"
        onSubmit={handleSubmit((values) => {
          // Ask before posting: an unspent advance should not be skipped by accident.
          if (!isEdit && advanceOffered && !applyAdvance && !advanceDeclined) {
            setAdvancePrompt(true);
            return;
          }
          return onSubmit(values);
        })}
        className="-mt-2 space-y-3 sm:-mt-3 sm:space-y-4"
      >

        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-3 sm:space-y-4">
        <section className="@container rounded-xl border bg-card p-5 shadow-[var(--shadow-sm)]">
          <button
            type="button"
            onClick={() => setInfoOpen((o) => !o)}
            aria-expanded={infoOpen}
            className="flex w-full items-center justify-between gap-3 text-left"
          >
            <h2 className="shrink-0 text-[15px] font-semibold">Sale information</h2>
            {!infoOpen && (
              <span className="min-w-0 flex-1 truncate text-right text-sm text-muted-foreground">
                <b className="font-semibold text-foreground">{selectedCustomer?.name ?? 'No customer'}</b>
                {branchName ? ` · ${branchName}` : ''}
                {orderBookerName ? ` · ${orderBookerName}` : ''}
              </span>
            )}
            <ChevronDown aria-hidden className={`size-4 shrink-0 text-muted-foreground transition-transform ${infoOpen ? 'rotate-180' : ''}`} />
          </button>
          <div className={`mt-4 grid grid-cols-1 gap-4 @min-[22rem]:grid-cols-2 @min-[30rem]:grid-cols-3 ${infoOpen ? '' : 'hidden'}`}>
            {renderCustomerAndMethod(false)}
          {isAdmin && isEdit && (
            <p className="text-sm text-muted-foreground @min-[22rem]:col-span-2 @min-[30rem]:col-span-3">{isPendingOrder ? 'Payment is recorded once the order is processed.' : 'Unpaid invoice: payment is recorded separately after saving.'}</p>
          )}
          </div>
        </section>
        <div className="space-y-1.5">
          <div className="overflow-hidden rounded-xl border bg-card shadow-[var(--shadow-sm)]">
            <div className="flex flex-wrap items-center gap-3 px-5 pb-3 pt-4">
              <h2 className="text-[15px] font-semibold">Items</h2>
              {/* Next to the title (not at the far right), so the wide product list opens inside this card instead of over the Summary. */}
              <div id="sale-product-search" className="w-full min-w-0 sm:max-w-[34rem] sm:flex-1" />
            </div>
            <SaleEntryRow
              key={`${editing?.groupId ?? 'new'}-${resetToken}`}
              products={products}
              branchId={branchId}
              customerId={customerId}
              lines={lines}
              editing={editing}
              onCommit={handleCommit}
              onCancelEdit={() => setEditing(null)}
              restoreByBatch={restoreByBatch}
            />
            <SaleLinesList
              lines={lines}
              editingGroupId={editing?.groupId ?? null}
              onEdit={handleEdit}
              onRemove={handleRemove}
            />
          </div>
          {!isEdit && openChallans.length > 0 && challanIds.length === 0 && (
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <span>
                {selectedCustomer?.name ?? 'This customer'} has delivery challan {openChallans.map((c) => c.challanNumber).join(', ')}. Its items are added, locked, when you enter the first product.
              </span>
            </Alert>
          )}
          <p className="text-xs text-muted-foreground">
            Each line defaults to the nearest-expiry batch; a quantity beyond that batch&apos;s stock splits into the next batches.
            Press Enter in Tax % to add the line, Esc to clear the entry row.
          </p>
        </div>

        {advanceOffered && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/40 bg-primary/5 p-4">
            <p className="text-sm">
              This customer has <span className="font-semibold tabular-nums">{moneyAmount(advanceBalance)}</span> advance.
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
                <> Do you want to adjust it in this invoice?</>
              )}
            </p>
            <Button
              type="button"
              size="sm"
              variant={applyAdvance ? 'outline' : 'default'}
              onClick={() => setApplyAdvance((v) => !v)}
            >
              {applyAdvance ? "Don't apply" : 'Apply advance'}
            </Button>
          </div>
        )}

        </div>
        <aside className="rounded-xl border bg-card p-5 shadow-[var(--shadow-sm)] lg:sticky lg:top-4">
          <h2 className="mb-3 text-[15px] font-semibold">Summary</h2>
          <div className="grid gap-x-10 sm:grid-cols-3 lg:block">
          {[
            ['Subtotal', summary.subtotal],
            ['Discount', summary.discount],
            ['Tax', summary.tax],
            ['Previous balance', summary.previous],
            ['Advance applied', advanceUsed],
            ['Amount paid now', summary.paidNow],
          ].map(([label, value]) => (
            <div key={label as string} className="flex justify-between py-1.5 text-[13px] text-muted-foreground">
              <span>{label}</span>
              <span className="font-semibold tabular-nums text-foreground">{wholeAmount(value as number)}</span>
            </div>
          ))}
          </div>
          <div className="mt-2 flex border-t pt-3 justify-between text-[13px] text-muted-foreground">
            <span>Balance after this sale</span>
            <span className={`font-bold tabular-nums ${summary.after > 0.5 ? 'text-[#B42318] dark:text-[#FDA29B]' : 'text-foreground'}`}>{wholeAmount(summary.after)}</span>
          </div>
          <div className="mt-3 flex items-end justify-between">
            <span className="text-sm font-semibold">Grand total</span>
            <span className="text-[2rem] font-bold leading-none tracking-tight tabular-nums">{wholeAmount(grandTotal)}</span>
          </div>
          {isAdmin && !isEdit && (
            <>
            <div className="mt-4 space-y-1.5">
              <Label htmlFor="amountPaid" className="text-[13px] font-medium text-foreground">Amount paid</Label>
              <Input id="amountPaid" type="number" step="1" className="h-10 w-full" {...register('amountPaid')} />
            </div>
            <div className="mt-4 space-y-1.5">
              <Label className="text-[13px] font-medium text-foreground">Payment status</Label>
              <Controller
                control={control}
                name="paymentStatus"
                render={({ field: { value, onChange } }) => (
                  <Select value={value} onValueChange={onChange} disabled={mustPayInFull}>
                    <SelectTrigger className="h-10 w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={PaymentStatus.UNPAID}>Unpaid</SelectItem>
                      <SelectItem value={PaymentStatus.PARTIAL}>Partial</SelectItem>
                      <SelectItem value={PaymentStatus.PAID}>Paid</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
            </>
          )}
          <div className="mt-4 grid gap-2">
            <Button type="submit" disabled={isSaving || !branchId || !customerId || lines.length === 0} title={customerId ? undefined : 'Choose a customer first'}>
              {isSaving ? (isEdit ? 'Saving...' : 'Selling...') : isEdit ? 'Save Changes' : 'Save invoice'}
            </Button>
            {!isEdit && has('delivery_challan:create') && (
              <Button
                type="button"
                variant="outline"
                disabled={isSaving || createChallan.isPending || !branchId || !customerId || newLines.length === 0}
                title={customerId ? undefined : 'Choose a customer first'}
                onClick={() => setChallanPrompt(true)}
              >
                Delivery Challan
              </Button>
            )}
          </div>
          <div className="mt-4 space-y-1.5">
            <Label htmlFor="remarks" className="text-[13px] font-medium text-foreground">Remarks</Label>
            <Input id="remarks" maxLength={500} placeholder="Optional" className="h-10" {...register('notes')} />
          </div>
        </aside>
        </div>

      </form>

      {challanPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md space-y-4 rounded-lg border bg-background p-6 shadow-lg">
            <h2 className="text-lg font-semibold">Create delivery challan?</h2>
            <p className="text-sm text-muted-foreground">
              {newLines.length} line{newLines.length === 1 ? '' : 's'} for {selectedCustomer?.name ?? 'this customer'} will leave stock now.
              No order or invoice is made and nothing is charged. The items are added to this customer&apos;s next sale.
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={createChallan.isPending} onClick={() => setChallanPrompt(false)}>
                No
              </Button>
              <Button type="button" disabled={createChallan.isPending} onClick={() => void handleSubmit((v) => onCreateChallan(v))()}>
                {createChallan.isPending ? 'Creating...' : 'Yes, create challan'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {advancePrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md space-y-4 rounded-lg border bg-background p-6 shadow-lg">
            <h2 className="text-lg font-semibold">Apply customer advance?</h2>
            <p className="text-sm text-muted-foreground">
              {selectedCustomer?.name ?? 'This customer'} has{' '}
              <span className="font-semibold tabular-nums text-foreground">{moneyAmount(advanceBalance)}</span> advance.
              Apply <span className="font-semibold tabular-nums text-foreground">{moneyAmount(advanceOffer)}</span> to this invoice?
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setAdvancePrompt(false);
                  setAdvanceDeclined(true);
                  void handleSubmit((v) => onSubmit(v, false))();
                }}
              >
                No, keep unpaid
              </Button>
              <Button
                type="button"
                onClick={() => {
                  setAdvancePrompt(false);
                  setApplyAdvance(true);
                  void handleSubmit((v) => onSubmit(v, true))();
                }}
              >
                Apply advance
              </Button>
            </div>
          </div>
        </div>
      )}

      <CustomerDialog
        open={customerDialogOpen}
        mode="create"
        onOpenChange={setCustomerDialogOpen}
        onCreated={handleCustomerCreated}
      />
    </PageAccessGuard>
  );
}
