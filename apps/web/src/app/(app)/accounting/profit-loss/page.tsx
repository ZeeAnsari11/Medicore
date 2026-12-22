'use client';

import { karachiToday } from '@/lib/karachi-day';
import { toAfterFrom } from '@/lib/date-range';
import { useMemo, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { StatCards } from '@/components/layout/stat-cards';
import { PageHeader } from '@/components/layout/page-header';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import {
  Alert,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  Button,
  DataTable,
  type ColumnDef,
} from '@medicore/ui';
import { useBranchFilter } from '@/hooks/use-branch-filter';
import type { ProfitBreakdownRow, ProfitGroupBy } from '@medicore/shared-types';
import { useProfitBreakdown, useProfitLoss } from '@/hooks/use-ledger-reports';
import { ProfitStatementView } from './profit-statement-view';
import { wholeAmount } from '@/lib/whole-amount';
import { ReportButton } from '@/components/layout/report-button';
import { useShownRows } from '@/hooks/use-shown-rows';
import { useHiddenColumns } from '@/hooks/use-hidden-columns';

const GROUPS: Array<{ value: ProfitGroupBy; label: string; column: string }> = [
  { value: 'customer', label: 'Customer', column: 'Customer' },
  { value: 'vendor', label: 'Vendor', column: 'Vendor' },
  { value: 'manufacturer', label: 'Manufacturer', column: 'Manufacturer' },
  { value: 'orderBooker', label: 'Order booker', column: 'Order booker' },
  { value: 'city', label: 'City', column: 'City' },
  { value: 'territory', label: 'Territory', column: 'Territory' },
  { value: 'product', label: 'Product', column: 'Product' },
];

/** Gross profit as a share of net sales, one decimal: "19.4%"; a dash when there were no sales to measure against. */
function profitPercent(grossProfit: number, netSales: number) {
  return netSales > 0 ? `${((grossProfit / netSales) * 100).toFixed(1)}%` : '—';
}

const NO_ROWS: ProfitBreakdownRow[] = [];

function todayISO() {
  return karachiToday();
}
function daysAgoISO(days: number) {
  return karachiToday(-days);
}

export default function ProfitLossPage() {

  const branchFilter = useBranchFilter();
  const selectedBranchId = branchFilter.branchId;
  const [startDate, setStartDate] = useState(daysAgoISO(30));
  const [endDate, setEndDate] = useState(todayISO());

  // null = the normal statement; otherwise gross profit grouped by that one dimension.
  const [groupBy, setGroupBy] = useState<ProfitGroupBy | null>(null);
  // The stock-based, margin-wise statement laid out like the printed P&L.
  const [marginView, setMarginView] = useState(false);

  const { profitLoss, isLoading, error } = useProfitLoss(selectedBranchId, startDate, endDate);
  const {
    breakdown,
    isLoading: breakdownLoading,
    error: breakdownError,
  } = useProfitBreakdown(selectedBranchId, groupBy, startDate, endDate);
  const group = GROUPS.find((g) => g.value === groupBy);

  // The rows the table is showing after its search, so the report and the totals match what was searched for.
  const shown = useShownRows(breakdown?.rows ?? NO_ROWS);
  const reportColumns = useHiddenColumns();
  const breakdownColumns = useMemo<ColumnDef<ProfitBreakdownRow>[]>(() => {
    const num = (header: string, value: (r: ProfitBreakdownRow) => number, format: (n: number) => string = wholeAmount): ColumnDef<ProfitBreakdownRow> => ({
      id: header,
      header,
      accessorFn: value,
      cell: ({ getValue }) => <div className="text-right tabular-nums">{format(getValue() as number)}</div>,
    });
    return [
      { id: 'rank', header: '#', enableSorting: false, enableGlobalFilter: false, cell: ({ row }) => <span className="text-muted-foreground">{row.index + 1}</span> },
      { id: 'label', header: group?.column ?? 'Name', accessorFn: (r) => r.label },
      num('Invoices', (r) => r.invoices, String),
      num('Units', (r) => r.netUnits, String),
      num('Net sales', (r) => r.netSales),
      num('Cost', (r) => r.cogs),
      num('Gross profit', (r) => r.grossProfit),
      {
        id: 'Profit',
        header: 'Profit',
        accessorFn: (r) => (r.netSales > 0 ? (r.grossProfit / r.netSales) * 100 : -Infinity),
        cell: ({ row }) => <div className="text-right tabular-nums">{profitPercent(row.original.grossProfit, row.original.netSales)}</div>,
      },
    ];
  }, [group?.column]);
  // Every row shown: the totals the server worked out (its invoice count is distinct). After a search: the sum of the rows shown.
  const allShown = !!breakdown && shown.rows.length === breakdown.rows.length;
  const sum = (pick: (r: ProfitBreakdownRow) => number) => shown.rows.reduce((n, r) => n + pick(r), 0);
  const breakdownTotals = breakdown
    ? allShown
      ? { invoices: String(breakdown.totals.invoices), netUnits: breakdown.totals.netUnits, netSales: breakdown.totals.netSales, cogs: breakdown.totals.cogs, grossProfit: breakdown.totals.grossProfit }
      : { invoices: '—', netUnits: sum((r) => r.netUnits), netSales: sum((r) => r.netSales), cogs: sum((r) => r.cogs), grossProfit: sum((r) => r.grossProfit) }
    : null;


  return (
    <PageAccessGuard requires="acc_profit_loss:read">

      <PageHeader
        report={
          group && breakdown && breakdownTotals ? (
            <ReportButton
            hiddenColumns={reportColumns.hiddenColumns}
          split
              title={`Gross profit by ${group.label.toLowerCase()}`}
              subtitle={`${startDate} to ${endDate}`}
              totalColumns={['Units', 'Net sales', 'Cost', 'Gross profit']}
              summary={[['Profit', profitPercent(breakdownTotals.grossProfit, breakdownTotals.netSales)]]}
              rows={shown.rows.map((r) => ({
                [group.column]: r.label,
                Invoices: r.invoices,
                Units: r.netUnits,
                'Net sales': Math.round(r.netSales),
                Cost: Math.round(r.cogs),
                'Gross profit': Math.round(r.grossProfit),
                Profit: profitPercent(r.grossProfit, r.netSales),
              }))}
            />
          ) : groupBy === null && !marginView && profitLoss ? (
            <ReportButton
              split
              title="Profit & Loss"
              subtitle={`${startDate} to ${endDate}`}
              summary={[
                ['Total revenue', wholeAmount(profitLoss.totalRevenue)],
                ['Total expenses', wholeAmount(profitLoss.totalExpenses)],
                ['Net income', wholeAmount(profitLoss.netIncome)],
              ]}
              rows={[
                ...profitLoss.revenue.map((r) => ({ Section: 'Revenue', Account: r.accountName, Amount: Math.round(r.amount) })),
                { Section: 'Revenue', Account: 'Total Revenue', Amount: Math.round(profitLoss.totalRevenue) },
                ...profitLoss.expenses.map((r) => ({ Section: 'Expenses', Account: r.accountName, Amount: Math.round(r.amount) })),
                { Section: 'Expenses', Account: 'Total Expenses', Amount: Math.round(profitLoss.totalExpenses) },
                { Section: 'Result', Account: 'Net Income', Amount: Math.round(profitLoss.netIncome) },
              ]}
            />
          ) : undefined
        }
        back={{ href: '/accounting', label: 'Back to Accounting' }}
        title="Profit & Loss"
        description="Revenue vs expenses, or gross profit by customer, vendor, manufacturer, order booker, city, territory or product, for a date range."
        activeFilterCount={startDate !== daysAgoISO(30) || endDate !== todayISO() ? 1 : 0}
        tabsExtra={
          <div className="flex flex-wrap items-center gap-3">
            <Input type="date" value={startDate} onChange={(e) => { setStartDate(e.target.value); setEndDate(toAfterFrom(e.target.value, endDate)); }} className="w-40" aria-label="From date" />
            <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-40" aria-label="To date" />
            <Button
              disabled={!((startDate !== daysAgoISO(30) || endDate !== todayISO()))}
              variant="outline"
              size="sm"
              onClick={() => {
                setStartDate(daysAgoISO(30));
                setEndDate(todayISO());
              }}
            >
              Clear filters
            </Button>
          </div>
        }
      />

      <div className="mb-6 flex flex-wrap gap-2 max-md:flex-nowrap max-md:overflow-x-auto max-md:pb-1 max-md:[&>*]:shrink-0">
        <Button
          size="sm"
          variant={groupBy === null && !marginView ? 'default' : 'outline'}
          onClick={() => {
            setGroupBy(null);
            setMarginView(false);
          }}
        >
          Statement
        </Button>
        <Button
          size="sm"
          variant={marginView ? 'default' : 'outline'}
          onClick={() => {
            setGroupBy(null);
            setMarginView(true);
          }}
        >
          Margin statement
        </Button>
        {GROUPS.map((g) => (
          <Button key={g.value} size="sm" variant={groupBy === g.value ? 'default' : 'outline'} onClick={() => {
              setGroupBy(g.value);
              setMarginView(false);
            }}
          >
            By {g.label.toLowerCase()}
          </Button>
        ))}
      </div>

      {marginView ? (
        <ProfitStatementView branchId={selectedBranchId} from={startDate} to={endDate} />
      ) : groupBy !== null && group ? (
        <>
          {breakdownError && (
            <Alert variant="destructive" className="mb-6">
              <AlertCircle className="h-4 w-4" />
              <span>Failed to load the profit breakdown</span>
            </Alert>
          )}
          {breakdownLoading || !breakdown ? (
            <div className="flex h-96 items-center justify-center">
              <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
            </div>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Gross profit by {group.label.toLowerCase()}</CardTitle>
                <p className="text-sm text-muted-foreground">
                  Gross profit = net sales after returns, excluding tax, less the purchase cost of what was sold. Profit = gross profit as a percentage of net sales. Highest profit first.
                </p>
              </CardHeader>
              <CardContent>
                <DataTable
          onHiddenColumnsChange={reportColumns.onHiddenColumnsChange}
                  columns={breakdownColumns}
                  data={breakdown.rows}
                  onFilteredRowsChange={shown.onFilteredRowsChange}
                  searchPlaceholder={`Search ${group.label.toLowerCase()}...`}
                  emptyMessage="No sales in this period."
                  pageSize={50}
                />
                {breakdownTotals && breakdown.rows.length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 rounded-md bg-muted/50 px-4 py-3 text-sm tabular-nums">
                    <span className="font-medium">Total{allShown ? '' : ' (rows shown)'}</span>
                    <span>Invoices <b>{breakdownTotals.invoices}</b></span>
                    <span>Units <b>{breakdownTotals.netUnits}</b></span>
                    <span>Net sales <b>{wholeAmount(breakdownTotals.netSales)}</b></span>
                    <span>Cost <b>{wholeAmount(breakdownTotals.cogs)}</b></span>
                    <span>Gross profit <b>{wholeAmount(breakdownTotals.grossProfit)}</b></span>
                    <span>Profit <b>{profitPercent(breakdownTotals.grossProfit, breakdownTotals.netSales)}</b></span>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </>
      ) : (
        <>
      {error && (
        <Alert variant="destructive" className="mb-6">
          <AlertCircle className="h-4 w-4" />
          <span>Failed to load profit & loss</span>
        </Alert>
      )}

      {isLoading || !profitLoss ? (
        <div className="flex h-96 items-center justify-center">
          <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Revenue</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Account</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {profitLoss.revenue.map((row) => (
                    <TableRow key={row.accountId}>
                      <TableCell>{row.accountName}</TableCell>
                      <TableCell className="text-right tabular-nums">{wholeAmount(row.amount)}</TableCell>
                    </TableRow>
                  ))}
                  <TableRow>
                    <TableCell className="font-medium">Total Revenue</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{wholeAmount(profitLoss.totalRevenue)}</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Expenses</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Account</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {profitLoss.expenses.map((row) => (
                    <TableRow key={row.accountId}>
                      <TableCell>{row.accountName}</TableCell>
                      <TableCell className="text-right tabular-nums">{wholeAmount(row.amount)}</TableCell>
                    </TableRow>
                  ))}
                  <TableRow>
                    <TableCell className="font-medium">Total Expenses</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{wholeAmount(profitLoss.totalExpenses)}</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <StatCards className="mb-0 lg:col-span-2" items={[{ title: 'Net Income', value: profitLoss.netIncome }]} />
        </div>
      )}
        </>
      )}
    </PageAccessGuard>
  );
}
