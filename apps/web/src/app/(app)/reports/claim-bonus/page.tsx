'use client';

import { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { Download } from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import { BranchFilter } from '@/components/branch-filter';
import { StatCards } from '@/components/layout/stat-cards';
import { ColumnsMenu } from '@/components/layout/columns-menu';
import {
  Alert,
  Button,
  Checkbox,
  ComboboxWithCreate,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  FilterPanel,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@medicore/ui';
import { toAfterFrom } from '@/lib/date-range';
import { moneyAmount } from '@/lib/whole-amount';
import { useUrlState } from '@/hooks/use-url-state';
import { usePermissions } from '@/hooks/use-permissions';
import { useBranchFilter } from '@/hooks/use-branch-filter';
import { useClaimBonus, useClaimBonusExport, useClaimBonusFilters, useMarkClaimed } from '@/hooks/use-claim-bonus';
import type { ClaimBonusQuery, ClaimBonusRow, ClaimBonusStatus } from '@medicore/shared-types';

const ALL = '__all__';

/** Calendar day in Pakistan time (UTC+5, no DST), matching the server's day boundaries. */
const karachiDay = (offsetDays = 0) => new Date(Date.now() + 5 * 3600_000 + offsetDays * 86400_000).toISOString().slice(0, 10);
const monthStart = (day: string) => `${day.slice(0, 8)}01`;

const PRESETS: Array<{ key: string; label: string; range: () => { from: string; to: string } }> = [
  { key: 'today', label: 'Today', range: () => ({ from: karachiDay(), to: karachiDay() }) },
  { key: '7d', label: 'Last 7 days', range: () => ({ from: karachiDay(-6), to: karachiDay() }) },
  { key: '30d', label: 'Last 30 days', range: () => ({ from: karachiDay(-29), to: karachiDay() }) },
  { key: 'month', label: 'This month', range: () => ({ from: monthStart(karachiDay()), to: karachiDay() }) },
  { key: 'year', label: 'This year', range: () => ({ from: `${karachiDay().slice(0, 4)}-01-01`, to: karachiDay() }) },
];

const spinner = (
  <div className="flex h-96 items-center justify-center">
    <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
  </div>
);

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi' });

const amount = (n?: number) => (n === undefined ? '—' : moneyAmount(n));

interface Col {
  key: string;
  label: string;
  /** CP/TP columns: only with the view-cost permission. */
  cost?: boolean;
  right?: boolean;
  cell: (r: ClaimBonusRow) => React.ReactNode;
  cellClass?: string;
}

const COLS: Col[] = [
  {
    key: 'claim',
    label: 'Claim #',
    cell: (r) =>
      r.claimNumber === undefined ? (
        r.quantity <= 0 && r.covered > 0 ? 'Covered by vendor' : '—'
      ) : (
        <Link href={`/reports/claim-bonus/claims/${r.claimNumber}`} className="font-medium text-primary hover:underline">
          {r.claimNumber}
        </Link>
      ),
  },
  { key: 'date', label: 'Date', cell: (r) => fmtDate(r.saleDate), cellClass: 'whitespace-nowrap' },
  { key: 'invoice', label: 'Invoice #', cell: (r) => r.invoiceNumber },
  { key: 'customer', label: 'Customer', cell: (r) => r.customerName ?? 'Walk-in' },
  { key: 'product', label: 'Product', cell: (r) => r.productName, cellClass: 'font-medium' },
  { key: 'packing', label: 'Packing', cell: (r) => r.packing ?? '—' },
  { key: 'batch', label: 'Batch #', cell: (r) => r.batchNumber, cellClass: 'text-muted-foreground' },
  { key: 'expiry', label: 'Expiry', cell: (r) => (r.expiry ? fmtDate(r.expiry) : '—'), cellClass: 'whitespace-nowrap' },
  { key: 'given', label: 'Bonus given', right: true, cell: (r) => r.given },
  { key: 'covered', label: 'Covered by vendor', right: true, cell: (r) => r.covered || '—' },
  { key: 'qty', label: 'Claimable qty', right: true, cell: (r) => r.quantity, cellClass: 'font-medium' },
  { key: 'cp', label: 'CP', cost: true, right: true, cell: (r) => amount(r.cp) },
  { key: 'vcp', label: 'Value at CP', cost: true, right: true, cell: (r) => amount(r.valueCp) },
  { key: 'tp', label: 'TP', cost: true, right: true, cell: (r) => amount(r.tp) },
  { key: 'vtp', label: 'Value at TP', cost: true, right: true, cell: (r) => amount(r.valueTp) },
  { key: 'vendor', label: 'Vendor', cell: (r) => r.vendors.join(', ') || '—' },
];

export default function ClaimBonusPage() {
  return (
    <PageAccessGuard requires="claim_bonus:read">
      <Suspense fallback={spinner}>
        <ClaimBonusContent />
      </Suspense>
    </PageAccessGuard>
  );
}

function ClaimBonusContent() {
  const url = useUrlState();
  const { has } = usePermissions();
  const branchFilter = useBranchFilter(url.get('branch'));
  const exportReport = useClaimBonusExport();
  const markClaimed = useMarkClaimed(branchFilter.branchId);
  const { manufacturers, products } = useClaimBonusFilters(branchFilter.branchId);

  const def = PRESETS[3].range();
  const from = url.get('from') || def.from;
  const to = url.get('to') || def.to;
  const manufacturerId = url.get('manufacturer') || '';
  const productId = url.get('product') || '';
  const status = (url.get('status') || 'unclaimed') as ClaimBonusStatus;
  const rangeInvalid = from > to;

  const query: ClaimBonusQuery = {
    from,
    to,
    branchId: branchFilter.branchId || undefined,
    manufacturerId: manufacturerId || undefined,
    productId: productId || undefined,
    status,
  };
  const { report, isLoading, isFetching, error } = useClaimBonus(query, !rangeInvalid);
  const canMark = has('claim_bonus:update');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  // Only unclaimed rows can be picked; anything no longer on the report drops out of the selection.
  const pickable = useMemo(() => (report?.rows ?? []).filter((r) => !r.claimed && r.quantity > 0), [report]);
  const selected = pickable.filter((r) => picked.has(r.key));
  const toggle = (key: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const activePreset = PRESETS.find((p) => p.range().from === from && p.range().to === to)?.key;
  const withValues = !!report?.canViewCost;
  const cols = COLS.filter((c) => !c.cost || withValues);
  const shown = cols.filter((c) => !hidden.has(c.key));
  const columnCount = shown.length + (canMark ? 1 : 0);
  // Group and grand totals: the label sits in the first shown column unless that column carries a total itself.
  const labelKey = shown.find((c) => c.key !== 'claim')?.key;
  const totalCell = (c: Col, _i: number, label: string, t: { quantity: number; valueCp?: number; valueTp?: number }) => {
    const value = c.key === 'qty' ? t.quantity : c.key === 'vcp' && withValues ? moneyAmount(t.valueCp ?? 0) : c.key === 'vtp' && withValues ? moneyAmount(t.valueTp ?? 0) : null;
    return (
      <TableCell key={c.key} className={c.right ? 'text-right' : undefined}>
        {value ?? (c.key === labelKey ? label : null)}
      </TableCell>
    );
  };

  return (
    <div>
      <PageHeader
        title="Bonus Claim"
        description="Bonus units given to customers on sales, to claim back from the manufacturer."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" asChild>
              <Link href="/reports/claim-bonus/claims">Claims</Link>
            </Button>
            {has('claim_bonus:export') && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" disabled={!report || rangeInvalid}>
                  <Download className="size-4 sm:mr-2" /> <span className="max-sm:sr-only">Download Report</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => exportReport(query, 'pdf', `claim-bonus-${from}-to-${to}`)}>PDF</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => exportReport(query, 'xlsx', `claim-bonus-${from}-to-${to}`)}>Excel (.xlsx)</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            )}
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <FilterPanel activeCount={[from !== def.from || to !== def.to, !!manufacturerId, !!productId, status !== 'unclaimed'].filter(Boolean).length}>
          <div className="col-span-2 flex flex-wrap items-center gap-1.5 md:col-span-1 md:mr-1" role="group" aria-label="Period">
            {PRESETS.map((p) => (
              <Button key={p.key} size="sm" variant={activePreset === p.key ? 'default' : 'outline'} onClick={() => url.set({ ...p.range() })}>
                {p.label}
              </Button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            From
            <Input type="date" value={from} max={to} onChange={(e) => url.set({ from: e.target.value, to: toAfterFrom(e.target.value, to) })} className="w-40" />
          </label>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            To
            <Input type="date" value={to} min={from} onChange={(e) => url.set({ from, to: e.target.value })} className="w-40" />
          </label>
          <BranchFilter filter={branchFilter} />
          <Select value={manufacturerId || ALL} onValueChange={(v) => url.set({ manufacturer: v === ALL ? null : v, product: null })}>
            <SelectTrigger className="w-52" aria-label="Manufacturer">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All manufacturers</SelectItem>
              {manufacturers.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="w-64">
            <ComboboxWithCreate
              options={[
                { value: ALL, label: 'All products' },
                ...products
                  .filter((p) => !manufacturerId || p.manufacturerId === manufacturerId)
                  .map((p) => ({ value: p.id, label: p.name, detail: p.packing })),
              ]}
              value={productId || ALL}
              onChange={(v) => url.set({ product: v === ALL ? null : v })}
              placeholder="All products"
              searchPlaceholder="Search products..."
              emptyMessage="No products."
            />
          </div>
          <Select value={status} onValueChange={(v) => url.set({ status: v === 'unclaimed' ? null : v })}>
            <SelectTrigger className="w-44" aria-label="Status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="unclaimed">Unclaimed</SelectItem>
              <SelectItem value="claimed">Claimed</SelectItem>
              <SelectItem value="all">All</SelectItem>
            </SelectContent>
          </Select>
          <Button variant="outline" size="sm" onClick={() => url.set({ from: null, to: null, manufacturer: null, product: null, status: null })}>
            Clear filters
          </Button>
        </FilterPanel>
      </div>

      {rangeInvalid && <Alert variant="destructive" className="mb-4">The From date must be on or before the To date.</Alert>}
      {error && !rangeInvalid && <Alert variant="destructive" className="mb-4">{error.message}</Alert>}

      {isLoading && !rangeInvalid ? (
        spinner
      ) : report ? (
        <div className={`space-y-4 ${isFetching ? 'opacity-70' : ''}`}>
          <StatCards
            items={[
              { title: 'Bonus units', value: report.totals.quantity, count: true },
              ...(withValues
                ? [
                    { title: 'Value at CP', value: report.totals.valueCp ?? 0, hint: 'What the free units cost' },
                    { title: 'Value at TP', value: report.totals.valueTp ?? 0 },
                  ]
                : []),
              { title: 'Manufacturers', value: report.groups.length, count: true },
            ]}
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              {canMark
                ? selected.length > 0
                  ? `${selected.length} line${selected.length === 1 ? '' : 's'} selected`
                  : 'Tick the lines you are claiming, then mark them as claimed.'
                : ''}
            </p>
            <div className="flex items-center gap-2">
              <ColumnsMenu columns={cols} hidden={hidden} onChange={setHidden} />
              {canMark && (
                <Button
                  disabled={selected.length === 0 || markClaimed.isPending}
                  onClick={() => markClaimed.mutate({ keys: selected.map((r) => r.key) }, { onSuccess: () => setPicked(new Set()) })}
                >
                  {markClaimed.isPending ? 'Saving...' : 'Mark as claimed'}
                </Button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto rounded-md border">
            <Table className="[&_th]:h-9 [&_th]:px-2 [&_td]:px-2 [&_td]:py-1.5 [&_td]:text-xs [&_th]:text-xs">
              <TableHeader>
                <TableRow>
                  {canMark && <TableHead className="w-8" />}
                  {shown.map((c) => (
                    <TableHead key={c.key} className={c.right ? 'text-right' : undefined}>
                      {c.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={columnCount} className="py-8 text-center text-muted-foreground">
                      No bonus matches these filters.
                    </TableCell>
                  </TableRow>
                )}
                {report.groups.map((group) => (
                  <GroupRows key={group.manufacturerId ?? 'none'} group={group} />
                ))}
                {report.groups.length > 1 && (
                  <TableRow className="bg-muted/50 font-semibold">
                    {canMark && <TableCell />}
                    {shown.map((c, i) => totalCell(c, i, 'Grand Total', report.totals))}
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      ) : null}
    </div>
  );

  function GroupRows({ group }: { group: NonNullable<typeof report>['groups'][number] }) {
    const rows = report!.rows.filter((r) => (r.manufacturerId ?? '') === (group.manufacturerId ?? ''));
    return (
      <>
        <TableRow className="bg-muted/40">
          <TableCell colSpan={columnCount} className="text-sm font-semibold">
            {group.manufacturerName}
          </TableCell>
        </TableRow>
        {rows.map((r) => (
          <TableRow key={r.key}>
            {canMark && (
              <TableCell>
                {!r.claimed && r.quantity > 0 && <Checkbox checked={picked.has(r.key)} onCheckedChange={() => toggle(r.key)} aria-label={`Select invoice ${r.invoiceNumber}`} />}
              </TableCell>
            )}
            {shown.map((c) => (
              <TableCell key={c.key} className={[c.right ? 'text-right' : '', c.cellClass ?? ''].join(' ').trim() || undefined}>
                {c.cell(r)}
              </TableCell>
            ))}
          </TableRow>
        ))}
        <TableRow className="font-semibold">
          {canMark && <TableCell />}
          {shown.map((c, i) => totalCell(c, i, `Total: ${group.manufacturerName}`, group))}
        </TableRow>
      </>
    );
  }
}
