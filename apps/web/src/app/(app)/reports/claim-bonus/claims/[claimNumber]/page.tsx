'use client';

import { formatPacking } from '@medicore/shared-types';
import { useParams } from 'next/navigation';
import { Download } from 'lucide-react';
import { ColumnsMenu } from '@/components/layout/columns-menu';
import { PageHeader } from '@/components/layout/page-header';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import type { BonusClaimLine } from '@medicore/shared-types';
import { useState } from 'react';
import { Alert, Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@medicore/ui';
import { moneyAmount } from '@/lib/whole-amount';
import { useBranchFilter } from '@/hooks/use-branch-filter';
import { useUrlState } from '@/hooks/use-url-state';
import { usePermissions } from '@/hooks/use-permissions';
import { useBonusClaim, useClaimExport } from '@/hooks/use-claim-bonus';

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi' });
const amount = (n?: number) => (n === undefined ? '—' : moneyAmount(n));

interface Col {
  key: string;
  label: string;
  cost?: boolean;
  right?: boolean;
  cell: (i: BonusClaimLine) => React.ReactNode;
  cellClass?: string;
}

const COLS: Col[] = [
  { key: 'date', label: 'Date', cell: (i) => (i.saleDate ? fmtDate(i.saleDate) : '—'), cellClass: 'whitespace-nowrap' },
  { key: 'invoice', label: 'Invoice #', cell: (i) => i.invoiceNumber },
  { key: 'customer', label: 'Customer', cell: (i) => i.customerName ?? 'Walk-in' },
  { key: 'product', label: 'Product', cell: (i) => i.productName, cellClass: 'font-medium' },
  { key: 'packing', label: 'Packing', cell: (i) => formatPacking(i.packing) || '—' },
  { key: 'batch', label: 'Batch #', cell: (i) => i.batchNumber, cellClass: 'text-muted-foreground' },
  { key: 'expiry', label: 'Expiry', cell: (i) => (i.expiry ? fmtDate(i.expiry) : '—'), cellClass: 'whitespace-nowrap' },
  { key: 'qty', label: 'Bonus qty', right: true, cell: (i) => i.quantity, cellClass: 'font-medium' },
  { key: 'cp', label: 'CP', cost: true, right: true, cell: (i) => amount(i.cp) },
  { key: 'vcp', label: 'Value at CP', cost: true, right: true, cell: (i) => amount(i.valueCp) },
  { key: 'tp', label: 'TP', cost: true, right: true, cell: (i) => amount(i.tp) },
  { key: 'vtp', label: 'Value at TP', cost: true, right: true, cell: (i) => amount(i.valueTp) },
  { key: 'vendor', label: 'Vendor', cell: (i) => i.vendors.join(', ') || '—' },
];

export default function ClaimDetailPage() {
  return (
    <PageAccessGuard requires="claim_bonus:read">
      <ClaimDetailContent />
    </PageAccessGuard>
  );
}

function ClaimDetailContent() {
  const { claimNumber } = useParams<{ claimNumber: string }>();
  const url = useUrlState();
  const branchFilter = useBranchFilter(url.get('branch'));
  const { claim, isLoading, error } = useBonusClaim(Number(claimNumber), branchFilter.branchId);
  const { has } = usePermissions();
  const exportClaim = useClaimExport();
  const withValues = !!claim?.canViewCost;
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const cols = COLS.filter((c) => !c.cost || withValues);
  const shown = cols.filter((c) => !hidden.has(c.key));

  return (
    <div>
      <PageHeader
        title={`Bonus Claim #${claimNumber}`}
        description={claim ? `${claim.manufacturerName} · ${fmtDate(claim.createdAt)}` : undefined}
        back={{ href: '/reports/claim-bonus/claims', label: 'Back to Claims' }}
        actions={
          has('claim_bonus:export') && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" disabled={!claim}>
                  <Download className="size-4 sm:mr-2" /> <span className="max-sm:sr-only">Download Report</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => exportClaim(Number(claimNumber), branchFilter.branchId, 'pdf')}>PDF</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => exportClaim(Number(claimNumber), branchFilter.branchId, 'xlsx')}>Excel (.xlsx)</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )
        }
      />
      {error && <Alert variant="destructive" className="mb-4">{error.message}</Alert>}
      {isLoading && <p className="text-sm text-muted-foreground">Loading...</p>}
      {claim && (
        <div className="space-y-4">
          {claim.note && <p className="text-sm text-muted-foreground">Note: {claim.note}</p>}
          <div className="flex justify-end">
            <ColumnsMenu columns={cols} hidden={hidden} onChange={setHidden} />
          </div>
          <div className="overflow-x-auto rounded-md border">
            <Table className="[&_th]:h-9 [&_th]:px-2 [&_td]:px-2 [&_td]:py-1.5 [&_td]:text-xs [&_th]:text-xs">
              <TableHeader>
                <TableRow>
                  {shown.map((c) => (
                    <TableHead key={c.key} className={c.right ? 'text-right' : undefined}>
                      {c.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {claim.items.map((i, n) => (
                  <TableRow key={`${i.invoiceNumber}-${i.batchNumber}-${n}`}>
                    {shown.map((c) => (
                      <TableCell key={c.key} className={[c.right ? 'text-right' : '', c.cellClass ?? ''].join(' ').trim() || undefined}>
                        {c.cell(i)}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
                <TableRow className="font-semibold">
                  {shown.map((c, n) => {
                    const value = c.key === 'qty' ? claim.quantity : c.key === 'vcp' ? moneyAmount(claim.valueCp ?? 0) : c.key === 'vtp' ? moneyAmount(claim.valueTp ?? 0) : null;
                    return (
                      <TableCell key={c.key} className={c.right ? 'text-right' : undefined}>
                        {value ?? (n === 0 ? 'Total' : null)}
                      </TableCell>
                    );
                  })}
                </TableRow>
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </div>
  );
}
