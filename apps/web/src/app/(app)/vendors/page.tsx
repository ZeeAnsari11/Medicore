'use client';

import dynamic from 'next/dynamic';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Plus, AlertCircle, Truck, Search } from 'lucide-react';
import type { VendorRateType } from '@medicore/shared-types';
import { ReportButton } from '@/components/layout/report-button';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState } from '@/components/layout/empty-state';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import { Alert, Button, DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger, Input, Switch } from '@medicore/ui';
import { matchesStatus, StatusFilterSelect, type StatusFilter } from '@/components/layout/status-filter';
import { DateRangeFilter, StatBox } from '@/components/layout/stat-cards';
import { LedgerTable } from '@/components/ledger/ledger-table';
import { defaultRange } from '@/components/ledger/ledger-filters';
import { useVendors } from '@/hooks/use-vendors';
import { usePartyBalances, usePartyLedger, useLedgerExport } from '@/hooks/use-ledgers';
import { useBranchFilter } from '@/hooks/use-branch-filter';
import { usePermissions } from '@/hooks/use-permissions';
import { avatarColor } from '@/lib/avatar-color';
import { wholeAmount } from '@/lib/whole-amount';

const VendorDialog = dynamic(() => import('./components/vendor-dialog').then((m) => m.VendorDialog));

type DialogMode = 'create' | 'edit' | null;

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');

const RATE_TYPE_OPTIONS: Array<{ value: VendorRateType; label: string; short: string }> = [
  { value: 'TP', label: 'Bought at Rate (TP)', short: 'TP' },
  { value: 'CP', label: 'Bought at Rate (CP)', short: 'CP' },
  { value: 'BOTH', label: 'Bought at CP/TP', short: 'CP/TP' },
];

export default function VendorsPage() {
  const { has } = usePermissions();
  const branchId = useBranchFilter().branchId;
  const [search, setSearch] = useState('');
  const [range, setRange] = useState({ from: '', to: '' });
  const [hasBalance, setHasBalance] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  // Vendors we buy from at these rates (TP, CP, CP/TP); none ticked means all.
  const [rateTypes, setRateTypes] = useState<VendorRateType[]>([]);
  const { vendors, isLoading, error, setStatus } = useVendors(undefined, undefined, range.to || undefined);
  const { balances } = usePartyBalances(
    'vendors',
    { branchId: branchId || undefined, from: range.from || undefined, to: range.to || undefined, sortBy: 'name', sortDir: 'asc', page: 1, limit: 200 },
    true,
  );
  const balanceById = useMemo(() => new Map((balances?.items ?? []).map((b) => [b.partyId, b])), [balances]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vendors
      .filter((v) => matchesStatus(statusFilter, v.isActive))
      .filter((v) => !q || [v.company, v.distributorType, v.contactName, v.contactPhone, v.address].some((x) => x && String(x).toLowerCase().includes(q)))
      .filter((v) => rateTypes.length === 0 || rateTypes.some((t) => v.rateTypes?.includes(t)))
      .filter((v) => !hasBalance || Math.abs(balanceById.get(v.id)?.balance ?? v.outstandingBalance ?? 0) >= 0.5)
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  }, [vendors, search, statusFilter, rateTypes, hasBalance, balanceById]);

  const [pickedId, setPickedId] = useState<string | null>(null);
  const selected = visible.find((v) => v.id === pickedId) ?? visible[0];

  const [dialogMode, setDialogMode] = useState<DialogMode>(null);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerLimit, setLedgerLimit] = useState(50);
  useEffect(() => setLedgerPage(1), [selected?.id, range.from, range.to]);
  const def = defaultRange();
  const from = range.from || def.from;
  const to = range.to || def.to;
  const { ledger, isFetching } = usePartyLedger('vendors', selected?.id ?? null, {
    branchId: branchId || undefined,
    from,
    to,
    page: ledgerPage,
    limit: ledgerLimit,
  });
  const { exportLedger, exportQuery } = useLedgerExport();
  const exportPath = selected
    ? `/accounting/vendors/${selected.id}/ledger/export?${exportQuery({ branchId: branchId || undefined, from, to })}`
    : '';
  const canExport = has('acc_vendor_ledger:export');

  const s = balances?.summary;
  const closing = ledger?.closingBalance ?? 0;

  return (
    <PageAccessGuard requires="vendors:read">
      <PageHeader
        report={
          <ReportButton
            title="Vendor Balances"
            totalColumns={['Payable']}
            rows={visible.map((v) => ({
              Company: v.company,
              Type: v.distributorType ?? '',
              Contact: [v.contactName, v.contactPhone].filter(Boolean).join(' · '),
              Address: v.address ?? '',
              Payable: wholeAmount(balanceById.get(v.id)?.balance ?? v.outstandingBalance ?? 0),
              Status: v.isActive ? 'Active' : 'Inactive',
            }))}
          />
        }
        title="Vendors"
        description={`${vendors.length} vendors. Select one to read the ledger.`}
        actions={
          <Button onClick={() => setDialogMode('create')} disabled={!has('vendors:create')}>
            <Plus className="mr-2 h-4 w-4" />
            New Vendor
          </Button>
        }
      />

      {error && (
        <Alert variant="destructive" className="mb-6">
          <AlertCircle className="h-4 w-4" />
          <span>Failed to load vendors</span>
        </Alert>
      )}

      {isLoading ? (
        <div className="flex h-96 items-center justify-center">
          <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
        </div>
      ) : vendors.length === 0 ? (
        <EmptyState icon={Truck} title="No vendors yet" description="Add a vendor to start recording purchases" />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3 shadow-[var(--shadow-sm)]">
            <div className="relative w-full sm:w-60">
              <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input placeholder="Search by name" value={search} onChange={(e) => setSearch(e.target.value)} className="h-10 pl-9" />
            </div>
            <StatusFilterSelect value={statusFilter} onChange={setStatusFilter} allLabel="All vendors" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="h-10 shrink-0 font-normal" aria-label="Rate type">
                  {rateTypes.length === 0 ? 'All rate types' : RATE_TYPE_OPTIONS.filter((o) => rateTypes.includes(o.value)).map((o) => o.short).join(', ')}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {RATE_TYPE_OPTIONS.map((o) => (
                  <DropdownMenuCheckboxItem
                    key={o.value}
                    checked={rateTypes.includes(o.value)}
                    // Stays open so several can be ticked in one go.
                    onSelect={(e) => e.preventDefault()}
                    onCheckedChange={(on) => setRateTypes((cur) => (on ? [...cur, o.value] : cur.filter((v) => v !== o.value)))}
                  >
                    {o.label}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <DateRangeFilter inline from={range.from} to={range.to} onChange={setRange} />
            <label className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
              <Switch checked={hasBalance} onCheckedChange={setHasBalance} />
              Has balance only
            </label>
          </div>

          {s && (
            <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 xl:grid-cols-6">
              <StatBox dark item={{ title: 'Opening balance', value: s.openingBalance, whole: true }} />
              <StatBox item={{ title: 'Total purchased', value: s.billed, whole: true }} />
              <StatBox item={{ title: 'Total paid', value: s.settled, whole: true }} />
              <StatBox item={{ title: 'Purchase returns', value: s.returns, whole: true }} />
              <StatBox item={{ title: 'Advance paid', value: balances?.totals?.advanceTotal ?? 0, whole: true }} />
              <StatBox item={{ title: 'Closing payable', value: s.closingBalance, whole: true, hint: 'You owe vendors' }} />
            </div>
          )}

          <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
            <div className="space-y-2">
              {visible.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">No vendors match.</p>}
              {visible.map((v) => {
                const bal = balanceById.get(v.id)?.balance ?? v.outstandingBalance ?? 0;
                const on = v.id === selected?.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      setPickedId(v.id);
                      // On phones the details sit below the list, so bring them into view.
                      if (window.matchMedia('(max-width: 1023px)').matches) setTimeout(() => document.getElementById('party-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left shadow-[var(--shadow-sm)] transition-colors ${on ? 'border-blue-400 bg-blue-50 dark:bg-blue-500/10' : 'bg-card hover:bg-muted/40'}`}
                  >
                    <span
                      className="flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-bold text-blue-900"
                      style={{ background: avatarColor(v.company) }}
                    >
                      {initials(v.company)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{v.company}</span>
                      <span className="block truncate text-sm text-muted-foreground">{v.address || v.distributorType || '—'}</span>
                    </span>
                    <span className="text-right">
                      <b className="block font-bold tabular-nums">{wholeAmount(bal)}</b>
                      <span className={`text-xs font-semibold ${!v.isActive ? 'text-muted-foreground' : bal > 0.5 ? 'text-[#B54708]' : bal < -0.5 ? 'text-[#175CD3]' : 'text-[#067647]'}`}>
                        {!v.isActive ? 'Inactive' : bal > 0.5 ? 'Open' : bal < -0.5 ? 'Advance' : 'Settled'}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            {selected && (
              <div className="space-y-4">
                <section id="party-detail" className="scroll-mt-16 rounded-xl border bg-card p-5 shadow-[var(--shadow-sm)]">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h2 className="truncate text-[1.75rem] font-bold leading-tight tracking-tight">{selected.company}</h2>
                      <p className="text-sm text-muted-foreground">
                        {[selected.address, selected.distributorType, selected.contactPhone].filter(Boolean).join(' · ') || 'No contact details'}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">{closing < 0 ? 'Advance' : 'Payable'}</p>
                      <p className="text-[2rem] font-bold leading-none tabular-nums">{wholeAmount(Math.abs(closing))}</p>
                    </div>
                  </div>
                  <div className="mt-5 flex flex-wrap gap-2">
                    <Button variant="outline" disabled={!has('vendors:update')} onClick={() => setDialogMode('edit')}>
                      Edit details
                    </Button>
                    {canExport && (
                      <>
                        <Button variant="outline" onClick={() => exportLedger(exportPath, 'statement', `${selected.company}-statement.pdf`)}>
                          Print statement
                        </Button>
                        <Button variant="outline" onClick={() => exportLedger(exportPath, 'csv', `${selected.company}-ledger.csv`)}>
                          Export CSV
                        </Button>
                      </>
                    )}
                    <Button
                      variant="outline"
                      className={selected.isActive ? 'text-[#B42318]' : undefined}
                      disabled={!has('vendors:update')}
                      onClick={() => setStatus(selected.id, !selected.isActive)}
                    >
                      {selected.isActive ? 'Deactivate' : 'Activate'}
                    </Button>
                  </div>
                </section>

                <section className="overflow-hidden rounded-xl border bg-card shadow-[var(--shadow-sm)]">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-4">
                    <h2 className="text-[15px] font-semibold">Ledger</h2>
                    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                      <p className="text-[12.5px] text-muted-foreground">Invoices, payments, advances, returns and voids from posted entries</p>
                      {has('acc_vendor_ledger:read') && (
                        <Link
                          href={`/accounting/vendor-ledger?view=ledger&party=${selected.id}&from=${range.from || '2000-01-01'}&to=${range.to || new Date().toLocaleDateString('en-CA')}`}
                          className="whitespace-nowrap text-[13px] font-semibold text-primary hover:underline"
                        >
                          View full ledger
                        </Link>
                      )}
                    </div>
                  </div>
                  {ledger ? (
                    <LedgerTable
                      variant="party"
                      partyKind="vendors"
                      ledger={ledger}
                      closingLabel={`Closing balance — ${closing >= 0 ? 'you owe the vendor' : 'advance with the vendor'}`}
                      isFetching={isFetching}
                      onPageChange={setLedgerPage}
                      onLimitChange={(l) => {
                        setLedgerLimit(l);
                        setLedgerPage(1);
                      }}
                    />
                  ) : (
                    <div className="flex h-40 items-center justify-center">
                      <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
                    </div>
                  )}
                </section>
              </div>
            )}
          </div>
        </>
      )}

      <VendorDialog
        open={dialogMode !== null}
        mode={dialogMode as Exclude<DialogMode, null>}
        vendor={dialogMode === 'edit' ? selected : undefined}
        onOpenChange={(open) => !open && setDialogMode(null)}
      />
    </PageAccessGuard>
  );
}
