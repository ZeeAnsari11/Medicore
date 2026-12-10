'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/layout/page-header';
import { ReportButton } from '@/components/layout/report-button';
import { DateRangeFilter } from '@/components/layout/stat-cards';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import { Alert, FilterPanel, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@medicore/ui';
import { moneyAmount, roundMoney } from '@/lib/whole-amount';
import { useBranchFilter } from '@/hooks/use-branch-filter';
import { useUrlState } from '@/hooks/use-url-state';
import { useBonusClaims } from '@/hooks/use-claim-bonus';

const day = (c: { createdAt: string }) => new Date(c.createdAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi' });

export default function ClaimsPage() {
  return (
    <PageAccessGuard requires="claim_bonus:read">
      <ClaimsContent />
    </PageAccessGuard>
  );
}

function ClaimsContent() {
  const router = useRouter();
  const url = useUrlState();
  const branchFilter = useBranchFilter(url.get('branch'));
  const { claims: all, isLoading, error } = useBonusClaims(branchFilter.branchId);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const claims = useMemo(() => all.filter((c) => (!from || day(c) >= from) && (!to || day(c) <= to)), [all, from, to]);
  const withValues = claims.some((c) => c.valueCp !== undefined);

  return (
    <div>
      <PageHeader
        title="Bonus Claims"
        report={<ReportButton
          title="Bonus Claims"
          subtitle={from || to ? `${from || 'start'} to ${to || 'today'}` : 'All dates'}
          rows={claims.map((c) => ({
            'Claim #': c.claimNumber,
            Date: day(c),
            Manufacturer: c.manufacturerName,
            Lines: c.lines,
            'Bonus qty': c.quantity,
            ...(withValues ? { 'Value at CP': roundMoney(c.valueCp ?? 0), 'Value at TP': roundMoney(c.valueTp ?? 0) } : {}),
            Note: c.note ?? '',
          }))}
        />}
        description="Every claim made against a manufacturer. Open one to see its lines."
        back={{ href: '/reports/claim-bonus', label: 'Back to Bonus Claim' }}
      />
      {error && <Alert variant="destructive" className="mb-4">{error.message}</Alert>}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <FilterPanel activeCount={from || to ? 1 : 0}>
          <div className="col-span-2 md:col-span-1">
            <DateRangeFilter inline from={from} to={to} onChange={(r) => { setFrom(r.from); setTo(r.to); }} />
          </div>
        </FilterPanel>
      </div>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Claim #</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Manufacturer</TableHead>
              <TableHead className="text-right">Lines</TableHead>
              <TableHead className="text-right">Bonus qty</TableHead>
              {withValues && (
                <>
                  <TableHead className="text-right">Value at CP</TableHead>
                  <TableHead className="text-right">Value at TP</TableHead>
                </>
              )}
              <TableHead>Note</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {!isLoading && !error && claims.length === 0 && (
              <TableRow>
                <TableCell colSpan={withValues ? 8 : 6} className="py-8 text-center text-muted-foreground">
                  No claims yet.
                </TableCell>
              </TableRow>
            )}
            {claims.map((c) => (
              <TableRow
                key={c.claimNumber}
                className="cursor-pointer"
                onClick={() => router.push(`/reports/claim-bonus/claims/${c.claimNumber}`)}
              >
                <TableCell>
                  <Link href={`/reports/claim-bonus/claims/${c.claimNumber}`} className="font-medium text-primary hover:underline">
                    {c.claimNumber}
                  </Link>
                </TableCell>
                <TableCell className="whitespace-nowrap">{fmtDate(c.createdAt)}</TableCell>
                <TableCell>{c.manufacturerName}</TableCell>
                <TableCell className="text-right">{c.lines}</TableCell>
                <TableCell className="text-right font-medium">{c.quantity}</TableCell>
                {withValues && (
                  <>
                    <TableCell className="text-right">{moneyAmount(c.valueCp ?? 0)}</TableCell>
                    <TableCell className="text-right">{moneyAmount(c.valueTp ?? 0)}</TableCell>
                  </>
                )}
                <TableCell className="text-muted-foreground">{c.note ?? ''}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
