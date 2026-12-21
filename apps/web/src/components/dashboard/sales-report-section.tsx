'use client';

import { StatCards } from '@/components/layout/stat-cards';
import { usePermissions } from '@/hooks/use-permissions';
import { useMemo } from 'react';
import { AlertCircle, Download } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DataTable,
  type ColumnDef,
} from '@medicore/ui';
import { useSalesReport } from '@/hooks/use-reports';
import { exportToCsv } from '@/lib/export-csv';
import type { SalesReportTopProduct } from '@medicore/shared-types';
import { roundMoney, wholeAmount } from '@/lib/whole-amount';

const PIE_COLORS = ['#0A8F7E', '#12B5A0', '#4FE3C8', '#F2B84B', '#FF8A6B', '#0A4F46', '#A7F3D0', '#F8B9A3'];
const TOOLTIP_STYLE = { borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 8px 24px -12px rgb(10 60 52 / 0.35)' };

interface SalesReportSectionProps {
  branchId: string | null;
  startDate: string;
  endDate: string;
}

/** Revenue, top products and category breakdown; refetched whenever the dashboard's live stream reports a sale. */
export function SalesReportSection({ branchId, startDate, endDate }: SalesReportSectionProps) {
  const { has } = usePermissions();
  const { report, isLoading, error } = useSalesReport(branchId, startDate, endDate);

  const columns = useMemo<ColumnDef<SalesReportTopProduct>[]>(
    () => [
      { accessorKey: 'productName', header: 'Product' },
      { accessorKey: 'quantity', header: 'Units sold' },
      {
        accessorKey: 'revenue',
        header: 'Revenue',
        cell: ({ getValue }) => wholeAmount(getValue() as number),
      },
    ],
    [],
  );

  const handleExport = () => {
    if (!report) return;
    exportToCsv(
      `sales-report-${startDate}-to-${endDate}.csv`,
      report.topProducts.map((p) => ({
        Product: p.productName,
        'Units sold': p.quantity,
        Revenue: roundMoney(p.revenue),
      })),
    );
  };

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-xl font-bold">Sales</h2>
        {has('reports:export') && (
          <Button variant="outline" size="sm" onClick={handleExport} disabled={!report}>
          <Download className="mr-2 h-4 w-4" />
          Export CSV
        </Button>
        )}
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <span>Failed to load sales report</span>
        </Alert>
      )}

      {isLoading || !report ? (
        <div className="flex h-96 items-center justify-center">
          <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
        </div>
      ) : (
        <div className="space-y-6">
          <StatCards
            className="mb-6"
            items={[
              { title: 'Total Revenue', value: report.summary.totalRevenue, whole: true },
              { title: 'Total Transactions', value: report.summary.totalTransactions, count: true },
              { title: 'Avg Order Value', value: report.summary.averageOrderValue, whole: true },
              { title: 'Tax Collected', value: report.summary.totalTaxCollected, whole: true },
            ]}
          />

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="font-display text-lg font-bold">Revenue Trend</CardTitle>
              </CardHeader>
              <CardContent className="h-72">
                {report.revenueTrend.length === 0 ? (
                  <p className="flex h-full items-center justify-center text-sm text-muted-foreground">No sales in this range</p>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={report.revenueTrend}>
                      <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip contentStyle={TOOLTIP_STYLE} />
                      <Area type="monotone" dataKey="revenue" stroke="#0A8F7E" strokeWidth={2.5} fill="#12B5A0" fillOpacity={0.2} />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="font-display text-lg font-bold">Sales by Category</CardTitle>
              </CardHeader>
              <CardContent className="h-72">
                {report.categoryBreakdown.length === 0 ? (
                  <p className="flex h-full items-center justify-center text-sm text-muted-foreground">No sales in this range</p>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={report.categoryBreakdown} dataKey="revenue" nameKey="categoryName" outerRadius={90} label>
                        {report.categoryBreakdown.map((entry, index) => (
                          <Cell key={entry.categoryName} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={TOOLTIP_STYLE} />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-medium">Top Products</h3>
            {report.topProducts.length === 0 ? (
              <p className="text-sm text-muted-foreground">No sales in this range</p>
            ) : (
              <DataTable columns={columns} data={report.topProducts} searchPlaceholder="Search products..." />
            )}
          </div>
        </div>
      )}
    </section>
  );
}
