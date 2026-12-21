'use client';

import { keepPreviousData } from '@tanstack/react-query';
import type { DashboardSummary } from '@medicore/shared-types';
import { apiFetch } from '@/lib/api-client';
import { useTenantQuery } from '@/lib/tenant-query';

/**
 * `from` / `to` (yyyy-mm-dd, the viewer's local days) are the period behind the "today" figures; without them it is today.
 * The viewer's local day is used, not the server's.
 */
export function useDashboardSummary(branchId: string | null, from?: string, to?: string, enabled = true) {
  return useTenantQuery({
    queryKey: ['dashboard', 'summary', branchId, from, to],
    queryFn: () => {
      const start = from ? new Date(`${from}T00:00:00`) : new Date();
      start.setHours(0, 0, 0, 0);
      const end = to ? new Date(`${to}T00:00:00`) : new Date();
      end.setHours(23, 59, 59, 999);
      const params = new URLSearchParams({ todayStart: start.toISOString(), todayEnd: end.toISOString() });
      if (branchId) params.set('branchId', branchId);
      return apiFetch<DashboardSummary>(`/reports/dashboard-summary?${params.toString()}`);
    },
    placeholderData: keepPreviousData,
    enabled,
  });
}
