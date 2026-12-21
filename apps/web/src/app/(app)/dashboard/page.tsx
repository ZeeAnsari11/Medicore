'use client';

import { useState } from 'react';
import Link from 'next/link';
import { wholeAmount } from '@/lib/whole-amount';
import { PageHeader } from '@/components/layout/page-header';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import { useBranchFilter } from '@/hooks/use-branch-filter';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { useAccountingOverview } from '@/hooks/use-ledger-reports';
import { useRealtimeInvalidation } from '@/hooks/use-realtime';
import { defaultRange, LedgerFilters } from '@/components/ledger/ledger-filters';
import { OverviewSection } from '@/components/dashboard/overview-section';
import { RevenueRhythm } from '@/components/dashboard/revenue-rhythm';
import { WhatSells } from '@/components/dashboard/what-sells';
import { NeedsAttention } from '@/components/dashboard/needs-attention';
import { Button } from '@medicore/ui';
import { Download, Printer } from 'lucide-react';
import { useDashboardSummary } from '@/hooks/use-dashboard-summary';
import { exportToCsv } from '@/lib/export-csv';
import { SalesReportSection } from '@/components/dashboard/sales-report-section';
import { InventoryReportSection } from '@/components/dashboard/inventory-report-section';
import { cn } from '@/lib/utils';

export default function DashboardPage() {
  return (
    <PageAccessGuard requires="dashboard:read">
      <DashboardContent />
    </PageAccessGuard>
  );
}

function DashboardContent() {
  const { user } = useAuth();
  const { has } = usePermissions();

  const [range, setRange] = useState(defaultRange);
  // Admins pick a branch (main by default, or all); everyone else is fixed to their own.
  const branchFilter = useBranchFilter();
  const branchId = branchFilter.branchId;

  const { connected, lastEventAt } = useRealtimeInvalidation(branchId);
  const branchName = branchId ? (branchFilter.branches.find((b) => b.id === branchId)?.name ?? 'Branch') : 'All branches';

  const canAccounting = has('acc_overview:read');
  const canSummary = has('dashboard:read');
  const canSales = has('sales:read') && has('reports:read');
  const canInventory = has('inventory:read') && has('reports:read');

  return (
    <>
      <PageHeader
        title={`${greeting()}${user?.username ? `, ${user.username}` : ''}`}
        description={`Distribution summary for ${range.from || 'the start'} to ${range.to || 'today'} · ${branchName}`}
        actions={
          <>
            <LiveIndicator connected={connected} lastEventAt={lastEventAt} />
            <Button variant="outline" className="h-11 rounded-xl" onClick={() => window.print()}>
              <Printer className="size-4" />
              Print
            </Button>
            {canSummary && <ExportOverviewButton branchId={branchId} from={range.from} to={range.to} />}
          </>
        }
      />

      {(canSales || canInventory || canAccounting) && (
        <div className="mb-6">
          <LedgerFilters
            from={range.from}
            to={range.to}
            branchFilter={branchFilter}
            onChange={(patch) => {
              if (patch.from !== undefined || patch.to !== undefined) {
                setRange((r) => ({ from: patch.from ?? r.from, to: patch.to ?? r.to }));
              }
            }}
          />
        </div>
      )}

      <div className="space-y-10">
        {canSummary && <OverviewSection branchId={branchId} from={range.from} to={range.to} />}
        {(canSales || canAccounting) && (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            {canSales && (
              <div className="xl:col-span-2">
                <RevenueRhythm branchId={branchId} startDate={range.from} endDate={range.to} />
              </div>
            )}
            {canAccounting && (
              <div className={canSales ? '' : 'xl:col-span-3'}>
                <FinanceKpis branchId={branchId} />
              </div>
            )}
          </div>
        )}
        {(canSales || canInventory) && (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
            {canSales && (
              <div className={canInventory ? 'xl:col-span-3' : 'xl:col-span-5'}>
                <WhatSells branchId={branchId} startDate={range.from} endDate={range.to} />
              </div>
            )}
            {canInventory && (
              <div className={canSales ? 'xl:col-span-2' : 'xl:col-span-5'}>
                <NeedsAttention branchId={branchId} startDate={range.from} endDate={range.to} />
              </div>
            )}
          </div>
        )}
        {canSales && <SalesReportSection branchId={branchId} startDate={range.from} endDate={range.to} />}
        {canInventory && <InventoryReportSection branchId={branchId} startDate={range.from} endDate={range.to} />}
        {!canAccounting && !canSummary && !canSales && !canInventory && (
          <p className="py-16 text-center text-sm text-muted-foreground">
            You don&apos;t have access to any dashboard reports yet. Ask an administrator for report access.
          </p>
        )}
      </div>
    </>
  );
}

/** "Good morning" / "Good afternoon" / "Good evening" by the viewer's own clock. */
function greeting(now = new Date()) {
  const h = now.getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** Receivable and payable owed in and out, cash on hand and this month's result: one dark card, each row a bar against the largest. */
function FinanceKpis({ branchId }: { branchId: string | null }) {
  const { overview } = useAccountingOverview(branchId);
  const rows = [
    { title: 'Accounts Receivable', value: overview?.totalReceivable ?? 0, href: '/accounting/customer-ledger?view=list&bal=1', bar: '#4FE3C8', text: '#ffffff' },
    { title: 'Accounts Payable', value: overview?.totalPayable ?? 0, href: '/accounting/vendor-ledger?view=list&bal=1', bar: '#F2B84B', text: '#FCD98A' },
    { title: 'Cash + Bank', value: overview?.cashAndBankBalance ?? 0, bar: '#4FE3C8', text: '#ffffff' },
    { title: 'Net Income (this month)', value: overview?.netIncomeThisMonth ?? 0, bar: '#4FE3C8', text: '#ffffff' },
  ].map((r) => (r.value < 0 ? { ...r, bar: '#FF8A6B', text: '#FFB4A0' } : r));
  const biggest = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  return (
    <section className="h-full">
      <div className="mc-up flex h-full flex-col rounded-2xl border border-[#0A1F1C] bg-[#0A1F1C] p-6 text-white shadow-[var(--shadow-sm)] dark:border-[#16423b]">
        <div className="mb-5">
          <h3 className="font-display text-lg font-bold">Money position</h3>
          <p className="text-sm text-[#8FBBB2]">Owed in against owed out</p>
        </div>
        <div className="grid grid-cols-1 gap-y-5">
          {rows.map((r) => {
            const inner = (
              <>
                <span className="flex items-baseline justify-between gap-3">
                  <span className="text-xs font-semibold uppercase tracking-[0.08em] text-[#8FBBB2]">{r.title}</span>
                  <b className="font-display text-xl font-bold tabular-nums" style={{ color: r.text }}>
                    {wholeAmount(r.value)}
                  </b>
                </span>
                <span className="mt-2 block h-3.5 overflow-hidden rounded-full bg-[#16423B]" aria-hidden>
                  <span className="mc-grow block h-full rounded-full" style={{ width: `${Math.max(2, Math.round((Math.abs(r.value) / biggest) * 100))}%`, background: r.bar }} />
                </span>
              </>
            );
            return r.href ? (
              <Link key={r.title} href={r.href} className="block rounded-lg transition-opacity hover:opacity-85">
                {inner}
              </Link>
            ) : (
              <div key={r.title}>{inner}</div>
            );
          })}
        </div>
        <Link href="/accounting/profit-loss" className="mt-auto pt-5 text-sm font-semibold text-[#4FE3C8] hover:underline">
          Open profit and loss &gt;
        </Link>
      </div>
    </section>
  );
}

/** The overview's figures and the by-branch rows in one CSV. */
function ExportOverviewButton({ branchId, from, to }: { branchId: string | null; from: string; to: string }) {
  const { data } = useDashboardSummary(branchId, from, to);
  return (
    <Button
      className="h-11 rounded-xl"
      disabled={!data}
      onClick={() => {
        if (!data) return;
        exportToCsv(
          `overview-${from}-to-${to}.csv`,
          data.branches.map((b) => ({
            Branch: b.branchName,
            'Sales orders': b.salesOrders,
            'Sales orders in period': b.salesOrdersToday,
            'Sales amount': b.salesAmount,
            'Period amount': b.salesAmountToday,
            'Purchase orders': b.purchaseOrders,
            'Purchase orders in period': b.purchaseOrdersToday,
          })),
        );
      }}
    >
      <Download className="size-4" />
      Export CSV
    </Button>
  );
}

function LiveIndicator({ connected, lastEventAt }: { connected: boolean; lastEventAt: Date | null }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium',
        connected ? 'bg-success/10 text-success' : 'bg-muted text-muted-foreground',
      )}
      role="status"
      title={lastEventAt ? `Last change received ${lastEventAt.toLocaleTimeString()}` : undefined}
    >
      <span className={cn('size-1.5 rounded-full', connected ? 'animate-pulse bg-success' : 'bg-muted-foreground')} />
      {connected ? 'Live' : 'Reconnecting…'}
      {connected && lastEventAt && <span className="font-normal opacity-80">· updated {lastEventAt.toLocaleTimeString()}</span>}
    </span>
  );
}
