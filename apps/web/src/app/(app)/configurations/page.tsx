'use client';

import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import { PageHeader } from '@/components/layout/page-header';
import {
  Button,
  Card,
  CardContent,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  toast,
} from '@medicore/ui';
import { apiFetch, ApiError } from '@/lib/api-client';
import { useAuth } from '@/hooks/use-auth';
import { BRANCHES_QUERY_KEY, useBranches } from '@/hooks/use-branches';
import { usePermissions } from '@/hooks/use-permissions';
import { CUSTOMERS_QUERY_KEY } from '@/hooks/use-customers';
import { useTenantQuery, useTenantQueryClient } from '@/lib/tenant-query';
import { CompanyLogoCard } from './components/company-logo-card';
import { InvoiceRemarksCard } from './components/invoice-remarks-card';

interface InvoiceBalanceConfig {
  total: number;
  enabled: number;
  allEnabled: boolean;
  /** The branch's own switch: on stays on while single customers are turned off. */
  branchEnabled: boolean;
}

export default function ConfigurationsPage() {
  const { user } = useAuth();
  const { isAdmin, has } = usePermissions();
  const { branches } = useBranches();
  const queryClient = useTenantQueryClient();
  const [picked, setPicked] = useState<string | null>(null);
  // Branch users are locked to their own branch; admins pick one (the main branch by default).
  const branchId = isAdmin ? (picked ?? (branches.find((b) => b.isMain) ?? branches[0])?.id ?? null) : (user?.branchId ?? null);
  const canEdit = has('configurations:update');

  const key = ['configurations', 'invoice-balance', branchId];
  const { data, isLoading } = useTenantQuery({
    queryKey: key,
    queryFn: () => apiFetch<InvoiceBalanceConfig>(`/customers/invoice-balance-config?branchId=${branchId}`),
    enabled: !!branchId,
  });

  const { mutate, isPending } = useMutation({
    mutationFn: (enabled: boolean) =>
      apiFetch<InvoiceBalanceConfig>('/customers/invoice-balance-config', {
        method: 'PATCH',
        body: { branchId, enabled },
      }),
    onSuccess: (result, enabled) => {
      queryClient.setQueryData(key, result);
      queryClient.invalidateQueries({ queryKey: CUSTOMERS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ['sales'] }); // open invoices carry the setting too
      toast.success(enabled ? 'Turned on for every customer of this branch' : 'Turned off for every customer of this branch');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Failed to save'),
  });

  // Calculate CP / TP on %: on by default with 15%, per branch.
  const branch = branches.find((b) => b.id === branchId);
  const cpEnabled = branch?.cpPercentEnabled ?? true;
  const savedPercent = branch?.cpPercent ?? 15;
  const [percentText, setPercentText] = useState(String(savedPercent));
  useEffect(() => setPercentText(String(savedPercent)), [savedPercent, branchId]);
  const percentValue = Number(percentText);
  const percentValid = percentText.trim() !== '' && percentValue >= 0 && percentValue <= 100;

  const cp = useMutation({
    mutationFn: (dto: { enabled: boolean; percent: number }) =>
      apiFetch(`/branches/${branchId}/cp-config`, { method: 'PATCH', body: dto }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BRANCHES_QUERY_KEY });
      toast.success('Saved');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Failed to save'),
  });

  // Sale rate: Highest TP Sale by default; Batch Wise sells each batch at its own TP, CP and DP.
  const saleRateMode = branch?.saleRateMode ?? 'HIGHEST_TP';
  const saleRate = useMutation({
    mutationFn: (mode: 'HIGHEST_TP' | 'BATCH_WISE') =>
      apiFetch(`/branches/${branchId}/sale-rate`, { method: 'PATCH', body: { mode } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BRANCHES_QUERY_KEY });
      toast.success('Saved');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Failed to save'),
  });

  // Vendor payment mode: invoice-wise by default; lump sum pays a vendor's open bills oldest first.
  const paymentMode = branch?.vendorPaymentMode ?? 'INVOICE_WISE';
  const payMode = useMutation({
    mutationFn: (mode: 'INVOICE_WISE' | 'LUMP_SUM') =>
      apiFetch(`/branches/${branchId}/payment-mode`, { method: 'PATCH', body: { mode } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BRANCHES_QUERY_KEY });
      toast.success('Saved');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Failed to save'),
  });

  // Make paid PO editable: off by default; lets an admin edit a purchase in place after payments were recorded.
  const paidEditEnabled = branch?.allowPaidPurchaseEdit ?? false;
  const paidEdit = useMutation({
    mutationFn: (enabled: boolean) =>
      apiFetch(`/branches/${branchId}/paid-purchase-edit`, { method: 'PATCH', body: { enabled } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BRANCHES_QUERY_KEY });
      toast.success('Saved');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Failed to save'),
  });

  // Expiring in X days: on by default with 30 days, per branch.
  const expiryEnabled = branch?.expiryAlertEnabled ?? true;
  const savedDays = branch?.expiryAlertDays ?? 30;
  const [daysText, setDaysText] = useState(String(savedDays));
  useEffect(() => setDaysText(String(savedDays)), [savedDays, branchId]);
  const daysValue = Number(daysText);
  const daysValid = daysText.trim() !== '' && Number.isInteger(daysValue) && daysValue >= 1 && daysValue <= 365;

  const expiry = useMutation({
    mutationFn: (dto: { enabled: boolean; days: number }) =>
      apiFetch(`/branches/${branchId}/expiry-config`, { method: 'PATCH', body: dto }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BRANCHES_QUERY_KEY });
      toast.success('Saved');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Failed to save'),
  });

  return (
    <PageAccessGuard requires="configurations:read">
      <PageHeader title="Configurations" description="Business-wide settings." />

      {isAdmin && branches.length > 1 && (
        <div className="mb-4 max-w-xs">
          <Select value={branchId ?? undefined} onValueChange={setPicked}>
            <SelectTrigger aria-label="Branch">
              <SelectValue placeholder="Select a branch" />
            </SelectTrigger>
            <SelectContent>
              {branches.map((b) => (
                <SelectItem key={b.id} value={b.id}>
                  {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <CompanyLogoCard canEdit={canEdit} />

      <Card className="lg:max-w-2xl">
        <CardContent className="flex items-center justify-between gap-6 pt-4 sm:pt-6">
          <div className="space-y-1">
            <p className="text-sm font-medium">Show previous balance on customer invoice</p>
            <p className="text-sm text-muted-foreground">
              Turns &ldquo;Show outstanding balance on invoice&rdquo; on or off for every customer of the selected branch.
              Each invoice then shows the customer&apos;s Previous Balance and the Accumulative Balance next to its totals.
              {data && data.total > 0 && data.branchEnabled && !data.allEnabled && (
                <> On for {data.enabled} of {data.total} customers; the others were turned off one by one.</>
              )}
            </p>
          </div>
          <Switch
            aria-label="Show previous balance on customer invoice"
            checked={!!data?.branchEnabled}
            disabled={!canEdit || isLoading || isPending || !branchId}
            onCheckedChange={(v) => mutate(v)}
          />
        </CardContent>
      </Card>

      <InvoiceRemarksCard branchId={branchId} branch={branch} canEdit={canEdit} />

      <Card className="mt-4 lg:max-w-2xl">
        <CardContent className="flex items-center justify-between gap-6 pt-4 sm:pt-6">
          <div className="space-y-1">
            <p className="text-sm font-medium">Sale rate</p>
            <p className="text-sm text-muted-foreground">
              Highest TP Sale: every unit of a product sells at the highest TP among its batches still in stock. Batch Wise TP Sale: each batch sells
              at its own TP, with its own CP and DP, one sale line per batch. Applies to the selected branch.
            </p>
          </div>
          <Select value={saleRateMode} onValueChange={(v) => saleRate.mutate(v as 'HIGHEST_TP' | 'BATCH_WISE')} disabled={!canEdit || !branchId || saleRate.isPending}>
            <SelectTrigger className="w-48" aria-label="Sale rate">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="HIGHEST_TP">Highest TP Sale</SelectItem>
              <SelectItem value="BATCH_WISE">Batch Wise TP Sale</SelectItem>
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      <Card className="mt-4 lg:max-w-2xl">
        <CardContent className="flex items-center justify-between gap-6 pt-4 sm:pt-6">
          <div className="space-y-1">
            <p className="text-sm font-medium">Vendor payment mode</p>
            <p className="text-sm text-muted-foreground">
              Invoice-wise: a vendor payment is applied only to the bills you choose. Lump sum: a payment with no bills chosen is applied to
              the vendor&apos;s open bills, oldest first (e.g. 3,000 settles bills of 500, 1,000 and 1,500); anything over stays as an advance.
              The vendor ledger shows it as one payment naming each bill it settled. You can switch at any time; payments already made are not changed.
            </p>
          </div>
          <Select value={paymentMode} onValueChange={(v) => payMode.mutate(v as 'INVOICE_WISE' | 'LUMP_SUM')} disabled={!canEdit || !branchId || payMode.isPending}>
            <SelectTrigger className="w-44" aria-label="Vendor payment mode">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="INVOICE_WISE">Invoice-wise</SelectItem>
              <SelectItem value="LUMP_SUM">Lump sum</SelectItem>
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      <Card className="mt-4 lg:max-w-2xl">
        <CardContent className="flex items-center justify-between gap-6 pt-4 sm:pt-6">
          <div className="space-y-1">
            <p className="text-sm font-medium">Make paid PO editable</p>
            <p className="text-sm text-muted-foreground">
              When on, an admin can edit a purchase order in place even after it is marked paid or partly paid. Payments already
              recorded stay as they are and the payment status follows the new total (which cannot go below what is already paid).
              The vendor cannot be changed, and a purchase with returns or a cancelled one stays locked. Other users still cannot edit
              it. Applies to the selected branch.
            </p>
          </div>
          <Switch
            aria-label="Make paid PO editable"
            checked={paidEditEnabled}
            disabled={!canEdit || !branchId || paidEdit.isPending}
            onCheckedChange={(on) => paidEdit.mutate(on)}
          />
        </CardContent>
      </Card>

      <Card className="mt-4 lg:max-w-2xl">
        <CardContent className="space-y-4 pt-4 sm:pt-6">
          <div className="flex items-center justify-between gap-6">
            <div className="space-y-1">
              <p className="text-sm font-medium">Calculate CP / TP on %</p>
              <p className="text-sm text-muted-foreground">
                Used on purchases to work out the product&apos;s CP and TP. Rate (TP) selected: if the line has a Disc %, CP = TP
                less that Disc %; if it has none, CP = TP less this percentage. Rate (CP) selected: TP is worked out from this
                percentage, with or without a Disc %. Applies to the selected branch.
              </p>
            </div>
            <Switch
              aria-label="Calculate CP / TP on %"
              checked={cpEnabled}
              disabled={!canEdit || !branchId || cp.isPending}
              onCheckedChange={(on) => cp.mutate({ enabled: on, percent: percentValid ? percentValue : savedPercent })}
            />
          </div>
          {cpEnabled && (
            <div className="flex items-end gap-2">
              <div className="space-y-1.5">
                <label htmlFor="cpPercent" className="text-sm font-medium">
                  Percentage
                </label>
                <Input
                  id="cpPercent"
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  className="w-32"
                  disabled={!canEdit}
                  value={percentText}
                  onChange={(e) => setPercentText(e.target.value)}
                />
              </div>
              <Button
                disabled={!canEdit || !percentValid || percentValue === savedPercent || cp.isPending}
                onClick={() => cp.mutate({ enabled: true, percent: percentValue })}
              >
                Save
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="mt-4 lg:max-w-2xl">
        <CardContent className="space-y-4 pt-4 sm:pt-6">
          <div className="flex items-center justify-between gap-6">
            <div className="space-y-1">
              <p className="text-sm font-medium">Expiring in X days</p>
              <p className="text-sm text-muted-foreground">
                Adds an &ldquo;Expiring in X days&rdquo; choice to the stock filter on Inventory, with its count and the warning
                on batches close to expiry. Applies to the selected branch.
              </p>
            </div>
            <Switch
              aria-label="Expiring in X days"
              checked={expiryEnabled}
              disabled={!canEdit || !branchId || expiry.isPending}
              onCheckedChange={(on) => expiry.mutate({ enabled: on, days: daysValid ? daysValue : savedDays })}
            />
          </div>
          {expiryEnabled && (
            <div className="flex items-end gap-2">
              <div className="space-y-1.5">
                <label htmlFor="expiryDays" className="text-sm font-medium">
                  Days
                </label>
                <Input
                  id="expiryDays"
                  type="number"
                  min={1}
                  max={365}
                  step="1"
                  className="w-32"
                  disabled={!canEdit}
                  value={daysText}
                  onChange={(e) => setDaysText(e.target.value)}
                />
              </div>
              <Button
                disabled={!canEdit || !daysValid || daysValue === savedDays || expiry.isPending}
                onClick={() => expiry.mutate({ enabled: true, days: daysValue })}
              >
                Save
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </PageAccessGuard>
  );
}
