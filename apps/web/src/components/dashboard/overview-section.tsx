'use client';

import Link from 'next/link';
import { Card } from '@medicore/ui';
import { Sparkline } from './overview-panels';
import { useSalesReport } from '@/hooks/use-reports';
import { usePermissions } from '@/hooks/use-permissions';
import { useDashboardSummary } from '@/hooks/use-dashboard-summary';
import { wholeAmount } from '@/lib/whole-amount';

const money = (n: number) => wholeAmount(n);

/** Local calendar day, yyyy-mm-dd. */
const localDay = (d = new Date()) => d.toLocaleDateString('en-CA');

/** The "today" figures follow the period picked above; they read "today" only while that period is today. */
export function OverviewSection({ branchId, from, to }: { branchId: string | null; from?: string; to?: string }) {
  const { has } = usePermissions();
  const { data } = useDashboardSummary(branchId, from, to);
  const isToday = !from || !to || (from === to && from === localDay());
  const period = isToday ? 'today' : 'in period';
  const t = data?.totals;
  const c = data?.catalog;

  const { report } = useSalesReport(branchId, from ?? '', to ?? '', has('sales:read') && has('reports:read'));
  const daily = (report?.revenueTrend ?? []).map((d) => d.revenue);
  const trendColor = '#12B76A';

  const kpis = [
    { title: 'Sales orders', value: t?.salesOrders ?? 0, chip: `${t?.salesOrdersToday ?? 0} ${period}`, tone: 'indigo', sub: `${money(t?.salesAmount ?? 0)} total value`, href: '/sales', spark: daily, color: 'var(--brand-600)' },
    { title: isToday ? "Today's sales" : 'Sales in period', value: money(t?.salesAmountToday ?? 0), chip: `${t?.salesOrdersToday ?? 0} orders`, tone: 'green', sub: 'Sales amount for the period', href: '/sales', spark: daily, color: trendColor },
    { title: 'Purchase orders', value: t?.purchaseOrders ?? 0, chip: `${t?.purchaseOrdersToday ?? 0} ${period}`, tone: 'blue', sub: 'Orders placed with vendors', href: '/purchases', spark: [], color: '#175CD3' },
    { title: 'Open invoices', value: t?.openInvoices ?? 0, chip: 'Unpaid', tone: 'red', sub: 'Unpaid or part paid', href: '/sales', spark: [], color: '#F04438' },
  ];
  const TONE: Record<string, string> = {
    indigo: 'bg-blue-50 text-blue-800 dark:bg-blue-500/25 dark:text-blue-200',
    green: 'bg-[#ECFDF3] text-[#067647] dark:bg-[#12B76A]/20 dark:text-[#6CE9A6]',
    blue: 'bg-[#EFF8FF] text-[#175CD3] dark:bg-[#2E90FA]/20 dark:text-[#84CAFF]',
    red: 'bg-[#FEF3F2] text-[#B42318] dark:bg-[#F04438]/20 dark:text-[#FDA29B]',
  };
  const catalog = [
    { title: 'Customers', value: c?.customers, href: '/customers' },
    { title: 'Vendors', value: c?.vendors, href: '/vendors' },
    { title: 'Products', value: c?.products, href: '/products' },
    { title: 'Manufacturers', value: c?.manufacturers, href: '/manufacturers' },
    { title: 'Branches', value: c?.branches, href: '/administration/branches' },
  ];
  const canOpen = (href: string) => has(`${href.split('/').filter(Boolean).pop()}:read`);

  return (
    <section className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k) => {
          const inner = (
            <>
              <div className="flex items-start justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">{k.title}</p>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONE[k.tone]}`}>{k.chip}</span>
              </div>
              <p className="mt-1.5 text-[1.75rem] font-bold leading-tight tabular-nums">{k.value}</p>
              <div className="mt-1 flex items-end justify-between gap-2">
                <p className="text-xs text-muted-foreground">{k.sub}</p>
                <Sparkline values={k.spark} color={k.color} />
              </div>
            </>
          );
          const cls = 'block rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-sm)]';
          return canOpen(k.href) ? (
            <Link key={k.title} href={k.href} className={`${cls} transition-colors hover:bg-muted/30`}>{inner}</Link>
          ) : (
            <div key={k.title} className={cls}>{inner}</div>
          );
        })}
      </div>

      {/* The catalogue counts: label on the left, figure on the right */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {catalog.map((k) => {
          const cls = 'flex items-center justify-between rounded-xl border border-border bg-card px-4 py-2.5 shadow-[var(--shadow-sm)]';
          const inner = (
            <>
              <span className="text-[13px] text-muted-foreground">{k.title}</span>
              <b className="text-base font-bold tabular-nums">{k.value ?? 0}</b>
            </>
          );
          return canOpen(k.href) ? (
            <Link key={k.title} href={k.href} className={`${cls} transition-colors hover:bg-muted/40`}>{inner}</Link>
          ) : (
            <div key={k.title} className={cls}>{inner}</div>
          );
        })}
      </div>
    </section>
  );
}

/** Every branch's figures for the period, with its share of all sales as a bar. */
export function ByBranchCard({ branchId, from, to }: { branchId: string | null; from?: string; to?: string }) {
  const { data } = useDashboardSummary(branchId, from, to);
  const isToday = !from || !to || (from === to && from === localDay());
  const t = data?.totals;
  const totalSales = data?.branches.reduce((n, b) => n + b.salesAmount, 0) ?? 0;
  if (!data || data.branches.length === 0) return null;
  const share = (n: number) => (totalSales > 0 ? Math.round((n / totalSales) * 100) : 0);
  const th = 'px-3 py-2.5 text-right';
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between px-5 pt-4 pb-3">
        <h2 className="text-[15px] font-semibold">By branch</h2>
        <span className="text-xs text-muted-foreground">{data.branches.length} {data.branches.length === 1 ? 'branch' : 'branches'}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-[13px] tabular-nums">
          <thead className="bg-muted/50 text-[11px] uppercase tracking-[0.06em] text-muted-foreground">
            <tr>
              <th className="px-5 py-2.5 text-left font-semibold">Branch</th>
              <th className={`${th} font-semibold`}>Sales orders</th>
              <th className={`${th} font-semibold`}>{isToday ? 'Today' : 'In period'}</th>
              <th className={`${th} font-semibold`}>Sales amount</th>
              <th className={`${th} font-semibold`}>{isToday ? 'Today amount' : 'Period amount'}</th>
              <th className={`${th} font-semibold`}>Purchase orders</th>
              <th className={`${th} font-semibold`}>{isToday ? 'Today' : 'In period'}</th>
              <th className="px-5 py-2.5 text-left font-semibold">Share of sales</th>
            </tr>
          </thead>
          <tbody>
            {data.branches.map((b) => (
              <tr key={b.branchId} className="border-t">
                <td className="px-5 py-2.5 font-medium">{b.branchName}</td>
                <td className="px-3 text-right">{b.salesOrders}</td>
                <td className="px-3 text-right">{b.salesOrdersToday}</td>
                <td className="px-3 text-right">{money(b.salesAmount)}</td>
                <td className="px-3 text-right">{money(b.salesAmountToday)}</td>
                <td className="px-3 text-right">{b.purchaseOrders}</td>
                <td className="px-3 text-right">{b.purchaseOrdersToday}</td>
                <td className="px-5">
                  <span className="block h-1.5 w-32 overflow-hidden rounded-full bg-accent" aria-hidden>
                    <span className="block h-full rounded-full bg-primary" style={{ width: `${share(b.salesAmount)}%` }} />
                  </span>
                </td>
              </tr>
            ))}
            {data.branches.length > 1 && (
              <tr className="border-t font-semibold">
                <td className="px-5 py-2.5">All branches</td>
                <td className="px-3 text-right">{t?.salesOrders}</td>
                <td className="px-3 text-right">{t?.salesOrdersToday}</td>
                <td className="px-3 text-right">{money(t?.salesAmount ?? 0)}</td>
                <td className="px-3 text-right">{money(t?.salesAmountToday ?? 0)}</td>
                <td className="px-3 text-right">{t?.purchaseOrders}</td>
                <td className="px-3 text-right">{t?.purchaseOrdersToday}</td>
                <td className="px-5">
                  <span className="block h-1.5 w-32 overflow-hidden rounded-full bg-accent" aria-hidden>
                    <span className="block h-full w-full rounded-full bg-primary" />
                  </span>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
