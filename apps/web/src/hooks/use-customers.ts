'use client';

import { useMutation } from '@tanstack/react-query';
import type { Customer, CreateCustomerRequest, UpdateCustomerRequest, UpdateCustomerStatusRequest } from '@medicore/shared-types';
import { apiFetch, ApiError } from '@/lib/api-client';
import { toast } from '@medicore/ui';
import { useTenantQuery, useTenantQueryClient } from '@/lib/tenant-query';

export const CUSTOMERS_QUERY_KEY = ['customers'];

async function fetchCustomers(search?: string, branchId?: string | null, asOf?: string): Promise<Customer[]> {
  const q = new URLSearchParams();
  if (search) q.set('search', search);
  if (asOf) q.set('asOf', asOf);
  const qs = q.toString();
  const query = qs ? `?${qs}` : '';
  return apiFetch<Customer[]>(`/customers${query}`, {
    headers: branchId ? { 'X-Branch-Id': branchId } : undefined,
  });
}

async function createCustomer(dto: CreateCustomerRequest): Promise<Customer> {
  return apiFetch<Customer>('/customers', { method: 'POST', body: dto });
}

async function updateCustomer(id: string, dto: UpdateCustomerRequest): Promise<Customer> {
  return apiFetch<Customer>(`/customers/${id}`, { method: 'PATCH', body: dto });
}

async function setCustomerStatus(id: string, dto: UpdateCustomerStatusRequest): Promise<Customer> {
  return apiFetch<Customer>(`/customers/${id}/status`, { method: 'PATCH', body: dto });
}

/** `branchId` lists that branch's customers (create forms with their own Branch field); default follows the top bar. */
export function useCustomers(search?: string, branchId?: string | null, asOf?: string) {
  const queryClient = useTenantQueryClient();

  const listQuery = useTenantQuery({
    queryKey: [...CUSTOMERS_QUERY_KEY, search, branchId ?? null, asOf ?? null],
    queryFn: () => fetchCustomers(search, branchId, asOf),
    staleTime: 60 * 1000,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: CUSTOMERS_QUERY_KEY });

  const createMutation = useMutation({
    mutationFn: createCustomer,
    onSuccess: () => {
      invalidate();
      toast.success('Customer created successfully');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Failed to create customer'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: UpdateCustomerRequest }) => updateCustomer(id, dto),
    onSuccess: () => {
      invalidate();
      // Invoices carry customer details (e.g. the previous-balance setting), so refresh the cached sales too.
      queryClient.invalidateQueries({ queryKey: ['sales'] });
      toast.success('Customer updated successfully');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Failed to update customer'),
  });

  const setStatusMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => setCustomerStatus(id, { isActive }),
    onSuccess: (data) => {
      invalidate();
      toast.success(`Customer ${data.isActive === false ? 'deactivated' : 'activated'}`);
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Failed to update customer status'),
  });

  return {
    customers: listQuery.data ?? [],
    isLoading: listQuery.isLoading,
    error: listQuery.error,
    create: createMutation.mutateAsync,
    isCreating: createMutation.isPending,
    createError: createMutation.error,
    update: (id: string, dto: UpdateCustomerRequest) => updateMutation.mutateAsync({ id, dto }),
    isUpdating: updateMutation.isPending,
    setStatus: (id: string, isActive: boolean) => setStatusMutation.mutateAsync({ id, isActive }),
    isSettingStatus: setStatusMutation.isPending,
  };
}
