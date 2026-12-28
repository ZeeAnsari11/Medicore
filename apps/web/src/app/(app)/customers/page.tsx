'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Plus, AlertCircle, Users, Search } from 'lucide-react';
import { ReportButton } from '@/components/layout/report-button';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState } from '@/components/layout/empty-state';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import { Alert, Button, Input, Switch } from '@medicore/ui';
import { matchesStatus, StatusFilterSelect, type StatusFilter } from '@/components/layout/status-filter';
import { DateRangeFilter, StatBox } from '@/components/layout/stat-cards';
import { LedgerTable } from '@/components/ledger/ledger-table';
import { defaultRange } from '@/components/ledger/ledger-filters';
import { MultiSelect } from '@/components/ssr/multi-select';
import { useCustomers } from '@/hooks/use-customers';
import { useLocations } from '@/hooks/use-locations';
import { usePartyBalances, usePartyLedger, useLedgerExport } from '@/hooks/use-ledgers';
import { useBranchFilter } from '@/hooks/use-branch-filter';
import { usePermissions } from '@/hooks/use-permissions';
import { avatarColor } from '@/lib/avatar-color';
import { wholeAmount } from '@/lib/whole-amount';
import type { Customer } from '@medicore/shared-types';

const CustomerDialog = dynamic(() => import('./components/customer-dialog').then((m) => m.CustomerDialog));

type DialogMode = 'create' | 'edit' | null;

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');

export default function CustomersPage() {
  const { has } = usePermissions();
  const branchId = useBranchFilter().branchId;
  const [search, setSearch] = useState('');
  const [range, setRange] = useState({ from: '', to: '' });
  const [hasBalance, setHasBalance] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [cities, setCities] = useState<string[]>([]);
  const [territories, setTerritories] = useState<string[]>([]);
  const { customers, isLoading, error, setStatus, isSettingStatus } = useCustomers(undefined, undefined, range.to || undefined);
  const locations = useLocations();
  const { balances } = usePartyBalances(
    'customers',
    { branchId: branchId || undefined, from: range.from || undefined, to: range.to || undefined, sortBy: 'name', sortDir: 'asc', page: 1, limit: 200 },
    true,
  );
  const balanceById = useMemo(() => new Map((balances?.items ?? []).map((b) => [b.partyId, b])), [balances]);
  const balanceOf = useCallback((c: Customer) => balanceById.get(c.id)?.balance ?? c.outstandingBalance ?? 0, [balanceById]);

  const distinct = (pick: (c: Customer) => string | undefined) =>
    [...new Set(customers.map((c) => pick(c)?.trim()).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));
  // The shared lists (active ones), plus any spelling a customer still has that is not in them.
  const merged = (listed: string[], used: string[]) =>
    [...new Set([...listed, ...used])].sort((a, b) => a.localeCompare(b)).map((v) => ({ value: v, label: v }));
  const cityOptions = useMemo(
    () => merged(locations.cities.filter((c) => c.isActive).map((c) => c.name), distinct((c) => c.city)),
    [customers, locations.cities], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const territoryOptions = useMemo(
    () => merged(locations.territories.filter((t) => t.isActive).map((t) => t.name), distinct((c) => c.territory)),
    [customers, locations.territories], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers
      .filter(
        (c) =>
          (cities.length === 0 || cities.includes(c.city?.trim() ?? '')) &&
          (territories.length === 0 || territories.includes(c.territory?.trim() ?? '')) &&
          matchesStatus(statusFilter, c.isActive !== false) &&
          (!q ||
            [c.name, c.code, c.phone, c.address, c.city, c.territory, c.customerNumber].some(
              (v) => v !== undefined && v !== null && String(v).toLowerCase().includes(q),
            )),
      )
      .filter((c) => !hasBalance || Math.abs(balanceOf(c)) >= 0.5)
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  }, [customers, cities, territories, statusFilter, search, hasBalance, balanceOf]);

  const [pickedId, setPickedId] = useState<string | null>(null);
  const selected = visible.find((c) => c.id === pickedId) ?? visible[0];

  const [dialogMode, setDialogMode] = useState<DialogMode>(null);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerLimit, setLedgerLimit] = useState(50);
  useEffect(() => setLedgerPage(1), [selected?.id, range.from, range.to]);
  const def = defaultRange();
  const from = range.from || def.from;
  const to = range.to || def.to;
  const { ledger, isFetching } = usePartyLedger('customers', selected?.id ?? null, {
    branchId: branchId || undefined,
    from,
    to,
    page: ledgerPage,
    limit: ledgerLimit,
  });
  const { exportLedger, exportQuery } = useLedgerExport();
  const exportPath = selected
    ? `/accounting/customers/${selected.id}/ledger/export?${exportQuery({ branchId: branchId || undefined, from, to })}`
    : '';
  const canExport = has('acc_customer_ledger:export');

  const handleStatus = async (c: Customer) => {
    const deactivate = c.isActive !== false;
    if (deactivate && !confirm('Deactivate this customer? Their ledger stays, but no new sales can be made to them.')) return;
    try {
      await setStatus(c.id, !deactivate);
    } catch {
      // Error is already handled by the hook
    }
  };

  const s = balances?.summary;
  const closing = ledger?.closingBalance ?? 0;
  const place = (c: Customer) => [c.city, c.territory].filter(Boolean).join(' · ');

  return (
    <PageAccessGuard requires="customers:read">
      <PageHeader
        report={
          <ReportButton
            title="Customer Balances"
            subtitle={range.to ? `As of ${range.to.split('-').reverse().join('/')}` : undefined}
            info={[`City: ${cities.length ? cities.join(', ') : 'All'}`, `Territory: ${territories.length ? territories.join(', ') : 'All'}`]}
            totalColumns={['Balance']}
            groupBy={['City', 'Territory']}
            rows={visible.map((c) => ({
              'A/C Code': c.code ?? c.customerNumber ?? '',
              Description: c.name,
              Address: c.address ?? '',
              Phone: c.phone ?? '',
              'Last Sale': c.lastSaleNumber ?? '',
              Balance: wholeAmount(balanceOf(c)),
              City: c.city ?? '',
              Territory: c.territory ?? '',
            }))}
          />
        }
        title="Customers"
        description={`${customers.length} customers. Select one to read the ledger.`}
        actions={
          <Button onClick={() => setDialogMode('create')} disabled={!has('customers:create')}>
            <Plus className="mr-2 h-4 w-4" />
            New Customer
          </Button>
        }
      />

      {error && (
        <Alert variant="destructive" className="mb-6">
          <AlertCircle className="h-4 w-4" />
          <span>Failed to load customers</span>
        </Alert>
      )}

      {isLoading ? (
        <div className="flex h-96 items-center justify-center">
          <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
        </div>
      ) : customers.length === 0 ? (
        <EmptyState icon={Users} title="No customers yet" description="Add a customer to start recording sales" />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3 shadow-[var(--shadow-sm)]">
            <div className="relative w-full sm:w-60">
              <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input placeholder="Search by name" value={search} onChange={(e) => setSearch(e.target.value)} className="h-10 pl-9" />
            </div>
            <MultiSelect label="City" allLabel="All cities" options={cityOptions} value={cities} onChange={setCities} />
            <MultiSelect label="Territory" allLabel="All territories" options={territoryOptions} value={territories} onChange={setTerritories} />
            <StatusFilterSelect value={statusFilter} onChange={setStatusFilter} allLabel="All customers" />
            <DateRangeFilter inline from={range.from} to={range.to} onChange={setRange} />
            <label className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
              <Switch checked={hasBalance} onCheckedChange={setHasBalance} />
              Has balance only
            </label>
          </div>

          {s && (
            <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 xl:grid-cols-6">
              <StatBox dark item={{ title: 'Opening balance', value: s.openingBalance, whole: true }} />
              <StatBox item={{ title: 'Total invoiced', value: s.billed, whole: true }} />
              <StatBox item={{ title: 'Total received', value: s.settled, whole: true }} />
              <StatBox item={{ title: 'Total returns', value: s.returns, whole: true }} />
              <StatBox item={{ title: 'Advance', value: balances?.totals?.advanceTotal ?? 0, whole: true }} />
              <StatBox item={{ title: 'Closing receivable', value: s.closingBalance, whole: true, hint: 'Customers owe you' }} />
            </div>
          )}

          <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
            <div className="space-y-2">
              {visible.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">No customers match.</p>}
              {visible.map((c) => {
                const bal = balanceOf(c);
                const on = c.id === selected?.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setPickedId(c.id);
                      // On phones the details sit below the list, so bring them into view.
                      if (window.matchMedia('(max-width: 1023px)').matches) setTimeout(() => document.getElementById('party-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left shadow-[var(--shadow-sm)] transition-colors ${on ? 'border-blue-400 bg-blue-50 dark:bg-blue-500/10' : 'bg-card hover:bg-muted/40'}`}
                  >
                    <span
                      className="flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-bold text-blue-900"
                      style={{ background: avatarColor(c.name) }}
                    >
                      {initials(c.name)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{c.name}</span>
                      <span className="block truncate text-sm text-muted-foreground">{place(c) || c.address || '—'}</span>
                    </span>
                    <span className="text-right">
                      <b className="block font-bold tabular-nums">{wholeAmount(bal)}</b>
                      <span className={`text-xs font-semibold ${bal > 0.5 ? 'text-[#B54708]' : bal < -0.5 ? 'text-[#175CD3]' : 'text-[#067647]'}`}>
                        {bal > 0.5 ? 'Open' : bal < -0.5 ? 'Advance' : 'Settled'}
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
                      <h2 className="truncate text-[1.75rem] font-bold leading-tight tracking-tight">{selected.name}
                        {selected.isActive === false && <span className="ml-3 align-middle text-xs font-semibold uppercase tracking-wide text-muted-foreground">Inactive</span>}
                      </h2>
                      <p className="text-sm text-muted-foreground">
                        {[place(selected), selected.phone, selected.address].filter(Boolean).join(' · ') || 'No contact details'}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">{closing < 0 ? 'Advance' : 'Receivable'}</p>
                      <p className="text-[2rem] font-bold leading-none tabular-nums">{wholeAmount(Math.abs(closing))}</p>
                    </div>
                  </div>
                  <div className="mt-5 flex flex-wrap gap-2">
                    <Button variant="outline" disabled={!has('customers:update') || selected.isWalkIn} onClick={() => setDialogMode('edit')}>
                      Edit details
                    </Button>
                    {canExport && (
                      <>
                        <Button variant="outline" onClick={() => exportLedger(exportPath, 'statement', `${selected.name}-statement.pdf`)}>
                          Print statement
                        </Button>
                        <Button variant="outline" onClick={() => exportLedger(exportPath, 'csv', `${selected.name}-ledger.csv`)}>
                          Export CSV
                        </Button>
                      </>
                    )}
                    <Button
                      variant="outline"
                      className={selected.isActive === false ? undefined : 'text-[#B42318]'}
                      disabled={!has('customers:update') || isSettingStatus || selected.isWalkIn}
                      onClick={() => handleStatus(selected)}
                    >
                      {selected.isActive === false ? 'Activate' : 'Deactivate'}
                    </Button>
                  </div>
                </section>

                <section className="overflow-hidden rounded-xl border bg-card shadow-[var(--shadow-sm)]">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-4">
                    <h2 className="text-[15px] font-semibold">Ledger</h2>
                    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                      <p className="text-[12.5px] text-muted-foreground">Invoices, payments, advances, returns and voids from posted entries</p>
                      {has('acc_customer_ledger:read') && (
                        <Link
                          href={`/accounting/customer-ledger?view=ledger&party=${selected.id}&from=${range.from || '2000-01-01'}&to=${range.to || new Date().toLocaleDateString('en-CA')}`}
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
                      partyKind="customers"
                      ledger={ledger}
                      closingLabel={`Closing balance — ${closing >= 0 ? 'customer owes you' : 'credit / advance with you'}`}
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

      {dialogMode && (
        <CustomerDialog
          key={dialogMode === 'edit' ? (selected?.id ?? 'new') : 'new'}
          open={dialogMode !== null}
          mode={dialogMode}
          customer={dialogMode === 'edit' ? selected : undefined}
          onOpenChange={(open) => !open && setDialogMode(null)}
        />
      )}
    </PageAccessGuard>
  );
}
