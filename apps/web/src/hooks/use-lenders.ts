'use client';

import { useMutation } from '@tanstack/react-query';
import type { CreateLenderPaymentRequest, CreateLenderRequest, Lender, UpdateLenderPaymentRequest } from '@medicore/shared-types';
import { apiFetch, ApiError } from '@/lib/api-client';
import { toast } from '@medicore/ui';
import { useTenantQuery, useTenantQueryClient } from '@/lib/tenant-query';

export const LENDERS_QUERY_KEY = ['accounting', 'lenders'];

export function useLenders(branchId: string | null) {
  const queryClient = useTenantQueryClient();
  const query = useTenantQuery({
    queryKey: [...LENDERS_QUERY_KEY, branchId],
    queryFn: () => apiFetch<Lender[]>(`/accounting/lenders${branchId ? `?branchId=${branchId}` : ''}`),
    staleTime: 30 * 1000,
  });
  // A payment moves cash, the balance sheet and the cash flow, so those are refreshed too.
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['accounting'] });
  const onError = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong');

  const createLender = useMutation({
    mutationFn: (dto: CreateLenderRequest) => apiFetch<{ name: string }>('/accounting/lenders', { method: 'POST', body: dto }),
    onSuccess: () => {
      invalidate();
      toast.success('Lender created');
    },
    onError,
  });
  const pay = useMutation({
    mutationFn: (dto: CreateLenderPaymentRequest) => apiFetch<{ ok: true }>('/accounting/lenders/payments', { method: 'POST', body: dto }),
    onSuccess: () => {
      invalidate();
      toast.success('Payment recorded');
    },
    onError,
  });

  const updatePayment = useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: UpdateLenderPaymentRequest }) =>
      apiFetch<{ ok: true }>(`/accounting/lenders/payments/${encodeURIComponent(id)}`, { method: 'PATCH', body: dto }),
    onSuccess: () => {
      invalidate();
      toast.success('Payment updated');
    },
    onError,
  });

  return { lenders: query.data ?? [], isLoading: query.isLoading, error: query.error, createLender, pay, updatePayment };
}
