'use client';

import { apiFetch } from '@/lib/api-client';
import { useTenantQuery } from '@/lib/tenant-query';

/** Query key of the company logo (invalidate it after an upload or removal). */
export const COMPANY_LOGO_QUERY_KEY = ['company-logo'];

/** The company logo (one for the whole company) as a data URL; null while loading or when none is uploaded (the Medicore logo shows then). */
export function useCompanyLogo(): string | null {
  const { data } = useTenantQuery({
    queryKey: COMPANY_LOGO_QUERY_KEY,
    queryFn: () => apiFetch<{ dataUrl: string | null }>('/company-logo'),
    staleTime: 5 * 60 * 1000,
  });
  return data?.dataUrl ?? null;
}
