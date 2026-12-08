'use client';

import React from 'react';
import { useForm } from 'react-hook-form';
import { AlertCircle } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, Button, Input, Label, Alert } from '@medicore/ui';
import { DraftNotice } from '@/components/layout/draft-notice';
import { useDialogDraft } from '@/hooks/use-dialog-draft';
import { useVendors } from '@/hooks/use-vendors';
import { BranchField } from '@/components/branch-field';
import { useBranchField } from '@/hooks/use-branch-field';
import { ApiError } from '@/lib/api-client';
import type { Vendor, UpdateVendorRequest } from '@medicore/shared-types';

interface VendorDialogProps {
  open: boolean;
  mode: 'create' | 'edit';
  vendor?: Vendor;
  onOpenChange: (open: boolean) => void;
  onCreated?: (vendor: Vendor) => void;
  /** Pre-selects the Branch field (quick-create from a branch-owned form); defaults to the locked branch. */
  defaultBranchId?: string;
}

interface VendorFormValues {
  company: string;
  distributorType?: string;
  contactName?: string;
  contactPhone?: string;
  address?: string;
  branchId: string;
}

export function VendorDialog({ open, mode, vendor, onOpenChange, onCreated, defaultBranchId }: VendorDialogProps) {
  const { create, update, isCreating, isUpdating, createError, updateError } = useVendors();
  const branchField = useBranchField();

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    setError,
    formState: { errors },
  } = useForm<VendorFormValues>({
    defaultValues: {
      company: vendor?.company ?? '',
      distributorType: vendor?.distributorType ?? '',
      contactName: vendor?.contactName ?? '',
      contactPhone: vendor?.contactPhone ?? '',
      address: vendor?.address ?? '',
      branchId: vendor?.branchId ?? defaultBranchId ?? branchField.defaultBranchId,
    },
  });

  React.useEffect(() => {
    if (open) {
      reset({
        company: vendor?.company ?? '',
        distributorType: vendor?.distributorType ?? '',
        contactName: vendor?.contactName ?? '',
        contactPhone: vendor?.contactPhone ?? '',
        address: vendor?.address ?? '',
        branchId: vendor?.branchId ?? defaultBranchId ?? branchField.defaultBranchId,
      });
    }
  }, [open, vendor, reset, branchField.defaultBranchId, defaultBranchId]);

  // A new vendor that was typed but not saved is kept when the dialog is closed, and comes back when it is opened again.
  const draft = useDialogDraft(
    'vendor',
    open && mode === 'create',
    watch(),
    (saved) => reset({ ...saved, branchId: watch('branchId') }),
    (v) => !(v.company ?? '').toString().trim() && !(v.contactName ?? '').toString().trim() && !(v.contactPhone ?? '').toString().trim() && !(v.address ?? '').toString().trim(),
  );

  const onSubmit = async (values: VendorFormValues) => {
    if (mode === 'create' && !values.branchId) {
      setError('branchId', { message: 'Branch is required' });
      return;
    }
    if (mode === 'create') {
      const created = await create(values);
      onCreated?.(created);
    } else if (mode === 'edit' && vendor) {
      const dto: UpdateVendorRequest = {};
      if (values.company !== vendor.company) dto.company = values.company;
      if (values.distributorType !== vendor.distributorType) dto.distributorType = values.distributorType;
      if (values.contactName !== vendor.contactName) dto.contactName = values.contactName;
      if (values.contactPhone !== vendor.contactPhone) dto.contactPhone = values.contactPhone;
      if (values.address !== vendor.address) dto.address = values.address;
      await update(vendor.id, dto);
    }
    if (mode === 'create') draft.clear();
    onOpenChange(false);
    reset();
  };

  const isLoading = isCreating || isUpdating;
  const error = createError || updateError;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{mode === 'create' ? 'Create Vendor' : 'Edit Vendor'}</DialogTitle>
        </DialogHeader>

        {draft.resumed && <DraftNotice what="vendor" onDiscard={() => { draft.clear(); reset(); }} />}

        {error && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <span>{error instanceof ApiError ? error.message : 'An error occurred'}</span>
          </Alert>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="company">Company</Label>
            <Input
              id="company"
              placeholder="e.g., City Pharma Distributors"
              aria-invalid={!!errors.company}
              {...register('company', { required: 'Company is required', minLength: { value: 2, message: 'Too short' } })}
            />
            {errors.company && <p className="text-xs text-destructive">{errors.company.message}</p>}
          </div>

          {mode === 'create' && (
            <BranchField
              field={branchField}
              value={watch('branchId')}
              onChange={(v) => setValue('branchId', v, { shouldValidate: true })}
              error={errors.branchId?.message}
            />
          )}

          <div className="space-y-1.5">
            <Label htmlFor="distributorType">Type</Label>
            <Input id="distributorType" placeholder="e.g., Distributor, Wholesaler" {...register('distributorType')} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="contactName">Contact name</Label>
            <Input id="contactName" placeholder="Optional" {...register('contactName')} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="contactPhone">Contact phone</Label>
            <Input id="contactPhone" placeholder="Optional" {...register('contactPhone')} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="address">Address</Label>
            <Input id="address" placeholder="Optional" {...register('address')} />
          </div>
        </form>

        <DialogFooter>
          <Button variant="outline" onClick={() => { if (mode === 'create') draft.clear(); onOpenChange(false); }}>
            Cancel
          </Button>
          <Button onClick={handleSubmit(onSubmit)} disabled={isLoading}>
            {isLoading ? 'Saving...' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
