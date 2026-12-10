'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@medicore/ui';
import { StatCards } from '@/components/layout/stat-cards';
import { usePermissions } from '@/hooks/use-permissions';
import { useDashboardSummary } from '@/hooks/use-dashboard-summary';
import { moneyAmount } from '@/lib/whole-amount';

const money = (n: number) => moneyAmount(n);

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

  const cards = [
    { title: 'Sales orders', value: t?.salesOrders, sub: `${t?.salesOrdersToday ?? 0} ${period} · ${money(t?.salesAmount ?? 0)}`, href: '/sales' },
    { title: isToday ? "Today's sales" : 'Sales in period', value: money(t?.salesAmountToday ?? 0), sub: `${t?.salesOrdersToday ?? 0} orders`, href: '/sales' },
    { title: 'Purchase orders', value: t?.purchaseOrders, sub: `${t?.purchaseOrdersToday ?? 0} ${period}`, href: '/purchases' },
    { title: 'Open invoices', value: t?.openInvoices, sub: 'Unpaid or partly paid', href: '/sales' },
    { title: 'Customers', value: c?.customers, href: '/customers' },
    { title: 'Vendors', value: c?.vendors, href: '/vendors' },
    { title: 'Products', value: c?.products, href: '/products' },
    { title: 'Manufacturers', value: c?.manufacturers, href: '/manufacturers' },
    { title: 'Branches', value: c?.branches, href: '/administration/branches' },
  ];
  const canOpen = (href: string) => has(`${href.split('/').filter(Boolean).pop()}:read`);

  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold">Overview</h2>
      <StatCards
        className="mb-0"
        items={cards.map((c) => ({ title: c.title, value: c.value ?? 0, count: true, hint: c.sub, href: canOpen(c.href) ? c.href : undefined }))}
      />

      {data && data.branches.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">By branch</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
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
                    <td className="py-2 pr-4">{b.branchName}</td>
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
