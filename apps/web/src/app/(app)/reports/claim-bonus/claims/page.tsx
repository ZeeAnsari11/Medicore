'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/layout/page-header';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import { Alert, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@medicore/ui';
import { wholeAmount } from '@/lib/whole-amount';
import { useBranchFilter } from '@/hooks/use-branch-filter';
import { useUrlState } from '@/hooks/use-url-state';
import { useBonusClaims } from '@/hooks/use-claim-bonus';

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
  const { claims, isLoading, error } = useBonusClaims(branchFilter.branchId);
  const withValues = claims.some((c) => c.valueCp !== undefined);

  return (
    <div>
      <PageHeader
        title="Bonus Claims"
        description="Every claim made against a manufacturer. Open one to see its lines."
        back={{ href: '/reports/claim-bonus', label: 'Back to Claim Bonus' }}
      />
      {error && <Alert variant="destructive" className="mb-4">{error.message}</Alert>}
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
                    <TableCell className="text-right">{wholeAmount(c.valueCp ?? 0)}</TableCell>
                    <TableCell className="text-right">{wholeAmount(c.valueTp ?? 0)}</TableCell>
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
