'use client';

import type { LicenseStatus } from '@medicore/shared-types';
import { apiFetch } from '@/lib/api-client';
import { useTenantQuery } from '@/lib/tenant-query';

const WARN_DAYS = 7;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

/** The license notice: expiring soon, in the grace period, or blocked. Shown for every branch the user works in. */
export function LicenseBanner() {
  const { data } = useTenantQuery({
    queryKey: ['license', 'status'],
    queryFn: () => apiFetch<LicenseStatus[]>('/license/status'),
    staleTime: 5 * 60 * 1000,
  });
  const notices = (data ?? []).flatMap((s) => {
    const where = (data ?? []).length > 1 ? `${s.branchName}: ` : '';
    if (s.state === 'SUSPENDED') return [{ tone: 'bad', text: `${where}this branch is suspended. Contact support to restore access.` }];
    if (s.state === 'EXPIRED') return [{ tone: 'bad', text: `${where}the license expired on ${day(s.validUntil)} and the branch is blocked. Renew to continue.` }];
    if (s.state === 'GRACE') return [{ tone: 'warn', text: `${where}the license expired on ${day(s.validUntil)}. Renew before ${day(s.blockedAt)} or the branch will be blocked.` }];
    if (s.daysLeft <= WARN_DAYS) return [{ tone: 'warn', text: `${where}the license ends on ${day(s.validUntil)} (${Math.max(s.daysLeft, 0)} day${s.daysLeft === 1 ? '' : 's'} left). Please renew.` }];
    return [];
  });
  if (notices.length === 0) return null;
  return (
    <>
      {notices.map((n) => (
        <div key={n.text} role="alert" className={`px-4 py-1.5 text-sm font-medium ${n.tone === 'bad' ? 'bg-red-600 text-white' : 'bg-amber-500 text-black'}`}>
          {n.text}
        </div>
      ))}
    </>
  );
}
