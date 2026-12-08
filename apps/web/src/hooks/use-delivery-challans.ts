'use client';

import { useMutation } from '@tanstack/react-query';
import type { CreateDeliveryChallanRequest, DeliveryChallan, DeliveryChallanStatus } from '@medicore/shared-types';
import { apiFetch, ApiError } from '@/lib/api-client';
import { toast } from '@medicore/ui';
import { useTenantQuery, useTenantQueryClient } from '@/lib/tenant-query';

export const CHALLANS_KEY = ['delivery-challans'];

const query = (q: Record<string, string | undefined>) => {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v) params.set(k, v);
  const text = params.toString();
  return text ? `?${text}` : '';
};

export function useDeliveryChallans(branchId: string | null, status: DeliveryChallanStatus | 'ALL', search: string) {
  const result = useTenantQuery({
    queryKey: [...CHALLANS_KEY, 'list', branchId, status, search],
    queryFn: () => apiFetch<DeliveryChallan[]>(`/delivery-challans${query({ branchId: branchId ?? undefined, status, search: search || undefined })}`),
  });
  return { challans: result.data ?? [], isLoading: result.isLoading, error: result.error as Error | null };
}

/** The customer's OPEN challans: the new sale form puts them into the sale. */
export function useOpenChallans(branchId: string | null, customerId: string | undefined, enabled = true) {
  const result = useTenantQuery({
    queryKey: [...CHALLANS_KEY, 'open', branchId, customerId],
    queryFn: () => apiFetch<DeliveryChallan[]>(`/delivery-challans/open${query({ branchId: branchId ?? undefined, customerId })}`),
    enabled: enabled && !!customerId && !!branchId,
    staleTime: 0,
  });
  return { openChallans: result.data ?? [] };
}

export function useCreateChallan() {
  const queryClient = useTenantQueryClient();
  return useMutation({
    mutationFn: (dto: CreateDeliveryChallanRequest) => apiFetch<DeliveryChallan>('/delivery-challans', { method: 'POST', body: dto }),
    onSuccess: (challan) => {
      queryClient.invalidateQueries({ queryKey: CHALLANS_KEY });
      // The stock came out, so product and batch lists are stale.
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      toast.success(`Delivery challan ${challan.challanNumber} created`);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not create the delivery challan'),
  });
}

export function useCancelChallan() {
  const queryClient = useTenantQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch<DeliveryChallan>(`/delivery-challans/${id}/cancel`, { method: 'POST' }),
    onSuccess: (challan) => {
      queryClient.invalidateQueries({ queryKey: CHALLANS_KEY });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      toast.success(`Delivery challan ${challan.challanNumber} cancelled, stock put back`);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not cancel the delivery challan'),
  });
}
