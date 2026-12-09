'use client';

import { useMutation } from '@tanstack/react-query';
import type {
  DiscountClaimCreated,
  DiscountClaimDetail,
  DiscountClaimSummary,
  ClaimDiscountFilters,
  ClaimDiscountQuery,
  ClaimDiscountReport,
  CreateDiscountClaimRequest,
} from '@medicore/shared-types';
import { apiFetch, apiFetchBlob, ApiError } from '@/lib/api-client';
import { toast } from '@medicore/ui';
import { wholeAmount } from '@/lib/whole-amount';
import { useTenantQuery, useTenantQueryClient } from '@/lib/tenant-query';

const KEY = ['reports', 'claim-discount'];

const query = (q: Record<string, string | undefined>) => {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v) params.set(k, v);
  return params.toString();
};

export function useClaimDiscountFilters(branchId: string | null) {
  const result = useTenantQuery({
    queryKey: [...KEY, 'filters', branchId],
    queryFn: () => apiFetch<ClaimDiscountFilters>(`/reports/claim-discount/filters${branchId ? `?branchId=${branchId}` : ''}`),
    staleTime: 60_000,
  });
  return { manufacturers: result.data?.manufacturers ?? [], products: result.data?.products ?? [] };
}

export function useClaimDiscount(q: ClaimDiscountQuery, enabled: boolean) {
  const result = useTenantQuery({
    queryKey: [...KEY, 'report', q],
    queryFn: () => apiFetch<ClaimDiscountReport>(`/reports/claim-discount?${query({ ...q })}`),
    enabled,
  });
  return { report: result.data, isLoading: result.isLoading, isFetching: result.isFetching, error: result.error as Error | null };
}

export function useDiscountClaims(branchId: string | null) {
  const result = useTenantQuery({
    queryKey: [...KEY, 'claims', branchId],
    queryFn: () => apiFetch<DiscountClaimSummary[]>(`/reports/claim-discount/claims${branchId ? `?branchId=${branchId}` : ''}`),
  });
  return { claims: result.data ?? [], isLoading: result.isLoading, error: result.error as Error | null };
}

export function useDiscountClaim(claimNumber: number, branchId: string | null) {
  const result = useTenantQuery({
    queryKey: [...KEY, 'claim', claimNumber, branchId],
    queryFn: () => apiFetch<DiscountClaimDetail>(`/reports/claim-discount/claims/${claimNumber}${branchId ? `?branchId=${branchId}` : ''}`),
    enabled: Number.isInteger(claimNumber),
  });
  return { claim: result.data, isLoading: result.isLoading, error: result.error as Error | null };
}

export function useMarkClaimed(branchId: string | null) {
  const queryClient = useTenantQueryClient();
  return useMutation({
    mutationFn: (dto: CreateDiscountClaimRequest) =>
      apiFetch<DiscountClaimCreated>(`/reports/claim-discount/claims${branchId ? `?branchId=${branchId}` : ''}`, { method: 'POST', body: dto }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: KEY });
      // The claim posts a cash entry: refresh General Receipts, the ledgers, Cash + Bank and Cash Flow.
      queryClient.invalidateQueries({ queryKey: ['accounting'] });
      toast.success(result.claims.map((c) => `Claim #${c.claimNumber} (${c.manufacturerName}, ${wholeAmount(c.amount)})`).join(' · '));
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not mark the discount as claimed'),
  });
}

export function useClaimExport() {
  return async (claimNumber: number, branchId: string | null, format: 'pdf' | 'xlsx') => {
    const tab = format === 'pdf' ? window.open('', '_blank') : null;
    try {
      const blob = await apiFetchBlob(`/reports/claim-discount/claims/${claimNumber}/export?${query({ format, branchId: branchId ?? undefined })}`);
      const url = URL.createObjectURL(blob);
      if (tab) {
        tab.location.href = url;
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } else {
        const link = document.createElement('a');
        link.href = url;
        link.download = `claim-${claimNumber}.${format}`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      tab?.close();
      toast.error(err instanceof ApiError ? err.message : 'Export failed');
    }
  };
}

export function useClaimDiscountExport() {
  return async (q: ClaimDiscountQuery, format: 'pdf' | 'xlsx', filename: string) => {
    const tab = format === 'pdf' ? window.open('', '_blank') : null;
    try {
      const blob = await apiFetchBlob(`/reports/claim-discount/export?${query({ ...q, format })}`);
      const url = URL.createObjectURL(blob);
      if (tab) {
        tab.location.href = url;
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } else {
        const link = document.createElement('a');
        link.href = url;
        link.download = `${filename}.${format}`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      tab?.close();
      toast.error(err instanceof ApiError ? err.message : 'Export failed');
    }
  };
}
