'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@medicore/ui';
import { StatCards, type StatCardItem } from '@/components/layout/stat-cards';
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
  const totalSales = data?.branches.reduce((n, b) => n + b.salesAmount, 0) ?? 0;
  const c = data?.catalog;

  const cards: Array<{ title: string; value: number | string | undefined; chip?: StatCardItem['chip']; sub?: string; href: string }> = [
    { title: 'Sales orders', value: t?.salesOrders, chip: { text: `${t?.salesOrdersToday ?? 0} ${period}`, tone: 'teal' as const }, sub: money(t?.salesAmount ?? 0), href: '/sales' },
    { title: isToday ? "Today's sales" : 'Sales in period', value: money(t?.salesAmountToday ?? 0), chip: { text: `${t?.salesOrdersToday ?? 0} orders`, tone: 'teal' as const }, href: '/sales' },
    { title: 'Purchase orders', value: t?.purchaseOrders, chip: { text: `${t?.purchaseOrdersToday ?? 0} ${period}`, tone: 'blue' as const }, href: '/purchases' },
    { title: 'Open invoices', value: t?.openInvoices, chip: { text: 'Unpaid', tone: 'amber' as const }, sub: 'or partly paid', href: '/sales' },
    { title: 'Customers', value: c?.customers, href: '/customers' },
    { title: 'Vendors', value: c?.vendors, href: '/vendors' },
    { title: 'Products', value: c?.products, href: '/products' },
    { title: 'Manufacturers', value: c?.manufacturers, href: '/manufacturers' },
    { title: 'Branches', value: c?.branches, href: '/administration/branches' },
  ];
  const canOpen = (href: string) => has(`${href.split('/').filter(Boolean).pop()}:read`);

  return (
    <section className="space-y-4">
      <h2 className="font-display text-xl font-bold">Overview</h2>
      {/* The four headline figures, then the catalogue counts smaller beneath */}
      {[cards.slice(0, 4), cards.slice(4)].map((group, i) => (
        <StatCards
          key={i}
          plain={i > 0}
          className="mb-4"
          items={group.map((c) => ({ title: c.title, value: c.value ?? 0, count: true, hint: c.sub, chip: c.chip, href: canOpen(c.href) ? c.href : undefined }))}
        />
      ))}

      {data && data.branches.length > 0 && (
        <Card className="mt-4">
          <CardHeader className="pb-2">
            <CardTitle className="font-display text-lg font-bold">By branch</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead>
                <tr className="border-b text-left text-xs uppercase tracking-[0.06em] text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">Branch</th>
                  <th className="px-2 text-right font-medium">Sales orders</th>
                  <th className="px-2 text-right font-medium">{isToday ? 'Today' : 'In period'}</th>
                  <th className="px-2 text-right font-medium">Sales amount</th>
                  <th className="px-2 text-right font-medium">{isToday ? 'Today amount' : 'Period amount'}</th>
                  <th className="px-2 text-right font-medium">Purchase orders</th>
                  <th className="pl-2 text-right font-medium">{isToday ? 'Today' : 'In period'}</th>
                </tr>
              </thead>
              <tbody>
                {data.branches.map((b) => (
                  <tr key={b.branchId} className="border-b last:border-0">
                    <td className="py-2 pr-4">
                      {b.branchName}
                      {/* This branch's share of all sales in the period, as a capsule */}
                      <span className="mt-1 block h-1.5 w-28 overflow-hidden rounded-full bg-accent" aria-hidden>
                        <span className="mc-grow block h-full rounded-full bg-primary" style={{ width: `${totalSales > 0 ? Math.round((b.salesAmount / totalSales) * 100) : 0}%` }} />
                      </span>
                    </td>
                    <td className="px-2 text-right">{b.salesOrders}</td>
                    <td className="px-2 text-right">{b.salesOrdersToday}</td>
                    <td className="px-2 text-right">{money(b.salesAmount)}</td>
                    <td className="px-2 text-right">{money(b.salesAmountToday)}</td>
                    <td className="px-2 text-right">{b.purchaseOrders}</td>
                    <td className="pl-2 text-right">{b.purchaseOrdersToday}</td>
                  </tr>
                ))}
              </tbody>
              {data.branches.length > 1 && (
                <tfoot>
                  <tr className="font-semibold">
                    <td className="py-2 pr-4">All branches</td>
                    <td className="px-2 text-right">{t?.salesOrders}</td>
                    <td className="px-2 text-right">{t?.salesOrdersToday}</td>
                    <td className="px-2 text-right">{money(t?.salesAmount ?? 0)}</td>
                    <td className="px-2 text-right">{money(t?.salesAmountToday ?? 0)}</td>
                    <td className="px-2 text-right">{t?.purchaseOrders}</td>
                    <td className="pl-2 text-right">{t?.purchaseOrdersToday}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </CardContent>
        </Card>
      )}
    </section>
  );
}
