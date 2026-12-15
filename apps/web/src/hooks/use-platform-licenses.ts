'use client';

import { useMutation } from '@tanstack/react-query';
import type {
  BranchLicense,
  BranchLicenseWithDetails,
  RenewBranchLicenseRequest,
  UpdateBranchLicenseRequest,
} from '@medicore/shared-types';
import { apiFetch, ApiError } from '@/lib/api-client';
import { toast } from '@medicore/ui';
import { useTenantQuery, useTenantQueryClient } from '@/lib/tenant-query';

export const PLATFORM_LICENSES_QUERY_KEY = ['platform', 'licenses'];

export function usePlatformLicenses() {
  const queryClient = useTenantQueryClient();
  const query = useTenantQuery({
    queryKey: PLATFORM_LICENSES_QUERY_KEY,
    queryFn: () => apiFetch<BranchLicenseWithDetails[]>('/platform/licenses'),
    staleTime: 30 * 1000,
  });
  const done = (message: string) => {
    queryClient.invalidateQueries({ queryKey: PLATFORM_LICENSES_QUERY_KEY });
    toast.success(message);
  };
  const failed = (fallback: string) => (error: unknown) => toast.error(error instanceof ApiError ? error.message : fallback);

  const update = useMutation({
    mutationFn: ({ branchId, dto }: { branchId: string; dto: UpdateBranchLicenseRequest }) =>
      apiFetch<BranchLicense>(`/platform/licenses/${branchId}`, { method: 'PATCH', body: dto }),
    onSuccess: () => done('License updated'),
    onError: failed('Failed to update the license'),
  });
  const renew = useMutation({
    mutationFn: ({ branchId, dto }: { branchId: string; dto: RenewBranchLicenseRequest }) =>
      apiFetch<BranchLicense>(`/platform/licenses/${branchId}/renew`, { method: 'POST', body: dto }),
    onSuccess: () => done('License renewed'),
    onError: failed('Failed to renew the license'),
  });

  return {
    licenses: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error,
    update: (branchId: string, dto: UpdateBranchLicenseRequest) => update.mutateAsync({ branchId, dto }),
    isUpdating: update.isPending,
    renew: (branchId: string, dto: RenewBranchLicenseRequest) => renew.mutateAsync({ branchId, dto }),
    isRenewing: renew.isPending,
  };
}
