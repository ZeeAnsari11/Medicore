'use client';

import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Input, Label, ComboboxWithCreate } from '@medicore/ui';
import { usePermissions } from '@/hooks/use-permissions';
import { useManufacturers } from '@/hooks/use-manufacturers';
import { useCategories } from '@/hooks/use-categories';
import { useBranches } from '@/hooks/use-branches';
import { useBranchField } from '@/hooks/use-branch-field';
import { BranchField } from '@/components/branch-field';
import { useVendors } from '@/hooks/use-vendors';
import { VendorDialog } from '../../vendors/components/vendor-dialog';
import { ManufacturerDialog } from '../../manufacturers/components/manufacturer-dialog';
import { CategoryQuickCreateDialog } from './category-quick-create-dialog';
import { DEALER_PRICE_PERCENT, dealerPriceFromCp, formatPacking } from '@medicore/shared-types';
import type { Product } from '@medicore/shared-types';
import { moneyAmount, priceAmount } from '@/lib/whole-amount';
import { DraftNotice } from '@/components/layout/draft-notice';
import { useDialogDraft } from '@/hooks/use-dialog-draft';

const PRICE_FIELDS = [
  { name: 'tp', label: 'TP', hint: 'trade, sale' },
  { name: 'cp', label: 'CP', hint: 'cost' },
  { name: 'rp', label: 'RP', hint: 'retail' },
] as const;

export interface ProductFormValues {
  /** Branch the product belongs to; chosen on create, fixed afterwards. */
  branchId: string;
  name: string;
  genericName: string;
  manufacturerId: string;
  categoryId?: string;
  barcode?: string;
  unit: string;
  packing?: string;
  description?: string;
  tp: number;
  cp: number;
  rp?: number;
  minStockLevel?: number;
  /** Create-mode only: vendor to link the new product to (not part of the Product itself). */
  vendorId?: string;
}

interface ProductFormProps {
  formId: string;
  product?: Product;
  showVendor?: boolean;
  /** Create the product in this branch with the Branch field locked (opened from a branch-bound screen). */
  lockedBranchId?: string;
  onSubmit: (values: ProductFormValues) => void | Promise<void>;
}

/**
 * The Product Add/Edit form fields, extracted so every entry point (the
 * Products page dialog, the Vendor → Products screen) shares one
 * implementation rather than maintaining parallel copies. Purely
 * presentational — owns its react-hook-form state and renders its own
 * <form>, but the actual create/update mutation call stays with the caller.
 */
export function ProductForm({ formId, product, showVendor, lockedBranchId, onSubmit }: ProductFormProps) {
  const { manufacturers } = useManufacturers();
  const { categories } = useCategories();
  const branchField = useBranchField({ preselect: true });
  const { has } = usePermissions();
  const { branches } = useBranches();
  // Prices are fixed at creation; changing them later needs the edit_prices action.
  const priceLocked = !!product && !has('products:edit_prices');

  const [manufacturerDialogOpen, setManufacturerDialogOpen] = useState(false);
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);
  const [vendorDialogOpen, setVendorDialogOpen] = useState(false);

  const {
    register,
    handleSubmit,
    control,
    setValue,
    getValues,
    trigger,
    watch,
    reset,
    formState: { errors },
  } = useForm<ProductFormValues>({
    defaultValues: {
      branchId: product?.branchId ?? lockedBranchId ?? branchField.defaultBranchId,
      name: product?.name ?? '',
      genericName: product?.genericName ?? '',
      manufacturerId: product?.manufacturerId ?? '',
      categoryId: product?.categoryId ?? '',
      barcode: product?.barcode ?? '',
      unit: product?.unit ?? '1',
      packing: product?.packing ?? '',
      description: product?.description ?? '',
      tp: product?.tp,
      cp: product?.cp,
      rp: product?.rp,
      minStockLevel: product?.minStockLevel,
      vendorId: '',
    },
  });

  const branchId = watch('branchId');

  // A new product that was typed but not saved is kept when the dialog is closed, and comes back when it is opened again.
  // The branch (and a locked branch) always stays what this form was opened with.
  const draft = useDialogDraft(
    'product',
    !product,
    watch(),
    (saved) => reset({ ...saved, unit: saved.unit || '1', branchId: getValues('branchId') }),
    (v) => !(v.name ?? '').trim() && !(v.genericName ?? '').trim() && !(v.barcode ?? '').trim() && !(v.packing ?? '').trim() && !(v.description ?? '').trim(),
  );

  // DP follows the CP being typed, like the other prices.
  const cpValue = Number(watch('cp'));
  const { vendors } = useVendors(undefined, branchId);
  // Manufacturers and vendors come from the product's own branch (a manufacturer with no branch is shared);
  // the top-bar branch has no say here, and nothing is offered until a branch is chosen.
  const branchManufacturers = branchId ? manufacturers.filter((m) => !m.branchId || m.branchId === branchId) : [];
  const branchVendors = branchId ? vendors.filter((v) => v.branchId === branchId) : [];

  return (
    <>
      {draft.resumed && <DraftNotice what="product" onDiscard={() => { draft.clear(); reset(); }} />}
      <form
        id={formId}
        onSubmit={handleSubmit(async (values) => {
          await onSubmit(values);
          if (!product) draft.clear();
        })}
        className="space-y-4"
      >
        {product || lockedBranchId ? (
          <div className="space-y-1.5">
            <Label htmlFor="branchName">Branch</Label>
            <Input id="branchName" value={branches.find((b) => b.id === (product?.branchId ?? lockedBranchId))?.name ?? '—'} disabled readOnly />
          </div>
        ) : (
          <Controller
            control={control}
            name="branchId"
            rules={{ required: 'Branch is required' }}
            render={({ field: { value, onChange } }) => (
              <BranchField
                field={branchField}
                value={value}
                onChange={(v) => {
                  onChange(v);
                  // The chosen manufacturer/vendor may not exist in the new branch.
                  setValue('manufacturerId', '');
                  setValue('vendorId', '');
                }}
                error={errors.branchId?.message}
              />
            )}
          />
        )}

        <div className="space-y-1.5">
          <Label htmlFor="name">Name</Label>
          <Input
            id="name"
            placeholder="e.g., Panadol 500mg"
            aria-invalid={!!errors.name}
            {...register('name', { required: 'Name is required' })}
          />
          {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="genericName">
            Generic name <span className="text-destructive">*</span>
          </Label>
          <Input
            id="genericName"
            placeholder="e.g., Paracetamol"
            aria-invalid={!!errors.genericName}
            {...register('genericName', { required: 'Generic name is required', validate: (v) => !!v?.trim() || 'Generic name is required' })}
          />
          {errors.genericName && <p className="text-xs text-destructive">{errors.genericName.message}</p>}
        </div>

        <div className="space-y-1.5">
          <Label>
            Manufacturer <span className="text-destructive">*</span>
          </Label>
          <Controller
            control={control}
            name="manufacturerId"
            rules={{ required: 'Manufacturer is required' }}
            render={({ field: { value, onChange } }) => (
              <ComboboxWithCreate
                value={value}
                onChange={onChange}
                options={branchManufacturers.map((m) => ({ value: m.id, label: m.name }))}
                placeholder={branchId ? 'Select manufacturer' : 'Select a branch first'}
                disabled={!branchId}
                onCreateNew={() => setManufacturerDialogOpen(true)}
                createLabel={() => 'Create new manufacturer'}
              />
            )}
          />
          {errors.manufacturerId && <p className="text-xs text-destructive">{errors.manufacturerId.message}</p>}
        </div>

        {showVendor && (
          <div className="space-y-1.5">
            <Label>
              Vendor <span className="text-destructive">*</span>
            </Label>
            <Controller
              control={control}
              name="vendorId"
              rules={{ required: 'Vendor is required' }}
              render={({ field: { value, onChange } }) => (
                <ComboboxWithCreate
                  value={value}
                  onChange={onChange}
                  options={branchVendors.map((v) => ({ value: v.id, label: v.company }))}
                  placeholder={branchId ? 'Select vendor' : 'Select a branch first'}
                  disabled={!branchId}
                  onCreateNew={() => setVendorDialogOpen(true)}
                  createLabel={() => 'Create new vendor'}
                />
              )}
            />
            {errors.vendorId && <p className="text-xs text-destructive">{errors.vendorId.message}</p>}
            <p className="text-xs text-muted-foreground">Needed to purchase this product from the vendor.</p>
          </div>
        )}

        <div className="space-y-1.5">
          <Label>Category</Label>
          <Controller
            control={control}
            name="categoryId"
            render={({ field: { value, onChange } }) => (
              <ComboboxWithCreate
                value={value}
                onChange={onChange}
                options={categories.map((c) => ({ value: c.id, label: c.name }))}
                placeholder="Select category (optional)"
                onCreateNew={() => setCategoryDialogOpen(true)}
                createLabel={() => 'Create new category'}
              />
            )}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="barcode">Barcode</Label>
          <Input id="barcode" placeholder="Optional" {...register('barcode')} />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="unit">Unit</Label>
            <Input
              id="unit"
              placeholder="e.g., tablet"
              aria-invalid={!!errors.unit}
              {...register('unit', { required: 'Unit is required' })}
            />
            {errors.unit && <p className="text-xs text-destructive">{errors.unit.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="packing">Packing</Label>
            <Input
              id="packing"
              placeholder="12's"
              {...register('packing', {
                // The 's is always there: typing 12 shows 12's with the caret before the 's; "12, 15" becomes 12's 15's.
                onChange: (e) => {
                  const el = e.target as HTMLInputElement;
                  const typed = el.value.replace(/['’]s/gi, '');
                  const trailingSeparator = /[\s,]$/.test(typed);
                  const tokens = typed.split(/[\s,]+/).filter(Boolean);
                  const text = tokens.map((t) => (/^\d+$/.test(t) ? `${t}'s` : t)).join(' ') + (trailingSeparator && tokens.length ? ' ' : '');
                  el.value = text;
                  const caret = !trailingSeparator && /^\d+$/.test(tokens[tokens.length - 1] ?? '') ? text.length - 2 : text.length;
                  el.setSelectionRange(caret, caret);
                  setValue('packing', text);
                },
                onBlur: (e) => setValue('packing', formatPacking(e.target.value)),
              })}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="description">Description (optional)</Label>
          <Input id="description" maxLength={500} placeholder="Shown on sale invoices" {...register('description')} />
        </div>

        {/* TP / CP / RP are not asked for when a product is created; they are set later from Edit. */}
        {product && (
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            {PRICE_FIELDS.map(({ name, label, hint }) => (
              <div key={name} className="space-y-1.5">
                <Label htmlFor={name}>
                  {label} <span className="text-xs text-muted-foreground">({hint})</span>
                </Label>
                <Input
                  id={name}
                  type="number"
                  step={name === 'rp' ? '1' : '0.01'}
                  placeholder={name === 'rp' ? 'Optional' : '0'}
                  disabled={priceLocked}
                  aria-invalid={!!errors[name]}
                  {...register(name, {
                    required: name === 'rp' ? false : 'Required',
                    valueAsNumber: true,
                    min: { value: 0, message: 'Must be ≥ 0' },
                    // TP depends on CP and RP on TP, so editing one re-checks its neighbours.
                    onChange: () => void trigger(['tp', 'rp']),
                    validate: (v) => {
                      const { tp, cp } = getValues();
                      if (v === undefined || Number.isNaN(v)) return name === 'rp' ? true : 'Required';
                      if (name === 'tp' && v < cp) return `Must be ≥ CP (${cp})`;
                      if (name === 'rp' && v < tp) return `Must be ≥ TP (${tp})`;
                      return true;
                    },
                  })}
                />
                {errors[name] && <p className="text-xs text-destructive">{errors[name]?.message}</p>}
              </div>
            ))}
            <div className="space-y-1.5">
              <Label htmlFor="dp" title={`Dealer price: CP + ${DEALER_PRICE_PERCENT}%`}>
                DP <span className="text-xs text-muted-foreground">(dealer)</span>
              </Label>
              <Input
                id="dp"
                readOnly
                tabIndex={-1}
                aria-describedby="dp-note"
                className="cursor-default bg-muted/60 text-muted-foreground"
                value={Number.isFinite(cpValue) ? priceAmount(dealerPriceFromCp(cpValue)) : ''}
              />
              <p id="dp-note" className="text-xs text-muted-foreground">CP + {DEALER_PRICE_PERCENT}%, calculated</p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="minStockLevel">Min stock level</Label>
            <Input id="minStockLevel" type="number" integer placeholder="Optional" {...register('minStockLevel')} />
          </div>
        </div>
      </form>

      <ManufacturerDialog
        open={manufacturerDialogOpen}
        mode="create"
        defaultBranchId={branchId || undefined}
        onOpenChange={setManufacturerDialogOpen}
        onCreated={(created) => setValue('manufacturerId', created.id, { shouldValidate: true })}
      />
      <VendorDialog
        open={vendorDialogOpen}
        mode="create"
        defaultBranchId={branchId || undefined}
        onOpenChange={setVendorDialogOpen}
        onCreated={(created) => setValue('vendorId', created.id, { shouldValidate: true })}
      />
      <CategoryQuickCreateDialog
        open={categoryDialogOpen}
        onOpenChange={setCategoryDialogOpen}
        onCreated={(created) => setValue('categoryId', created.id, { shouldValidate: true })}
      />
    </>
  );
}
