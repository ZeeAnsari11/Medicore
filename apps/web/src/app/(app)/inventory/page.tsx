'use client';

import dynamic from 'next/dynamic';
import { useMemo, useState } from 'react';
import { AlertCircle, Boxes, Plus } from 'lucide-react';
import { DateRangeFilter } from '@/components/layout/stat-cards';
import { wholeAmount } from '@/lib/whole-amount';
import { useInventoryReport } from '@/hooks/use-reports';
import { ReportButton } from '@/components/layout/report-button';
import { useShownRows } from '@/hooks/use-shown-rows';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState } from '@/components/layout/empty-state';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import {
  Alert,
  Badge,
  Button,
  DataTable,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type ColumnDef,
} from '@medicore/ui';
import { useInventory } from '@/hooks/use-inventory';
import { useVendorSummary } from '@/hooks/use-vendor-products';
import { VendorPriceList } from '@/components/vendor-price-list';
import { useBranchFilter } from '@/hooks/use-branch-filter';
import { useBranches } from '@/hooks/use-branches';
import { usePermissions } from '@/hooks/use-permissions';
import { expiryBadge } from './components/batch-detail-dialog';
import type { InventoryRollup } from '@medicore/shared-types';
import { useHiddenColumns } from '@/hooks/use-hidden-columns';

const BatchDetailDialog = dynamic(() => import('./components/batch-detail-dialog').then((m) => m.BatchDetailDialog));
const AdjustmentDialog = dynamic(() => import('./components/adjustment-dialog').then((m) => m.AdjustmentDialog));


type StockFilter = 'all' | 'in-stock' | 'low' | 'out' | 'expired' | 'expiring';

/** The stock filter choices; "Expiring in X days" follows the branch's Configurations and is left out when switched off. */
const stockFilters = (expiryDays: number, expiryEnabled: boolean): Array<{ value: StockFilter; label: string }> => [
  { value: 'all', label: 'All stock' },
  { value: 'in-stock', label: 'In stock' },
  { value: 'low', label: 'Low stock' },
  { value: 'out', label: 'Out of stock' },
  { value: 'expired', label: 'Has expired stock' },
  ...(expiryEnabled ? [{ value: 'expiring' as const, label: `Expiring in ${expiryDays} days` }] : []),
];

const DAY_MS = 86_400_000;

const matchesStockFilter = (r: InventoryRollup, filter: StockFilter, expiryDays: number) => {
  switch (filter) {
    case 'in-stock':
      return r.totalQuantity > 0;
    case 'low':
      return r.isLowStock;
    case 'out':
      return r.totalQuantity <= 0;
    case 'expired':
      return !!r.expiredQuantity;
    case 'expiring': {
      if (!r.nearestExpiryDate) return false;
      const days = (new Date(r.nearestExpiryDate).getTime() - Date.now()) / DAY_MS;
      return days >= 0 && days <= expiryDays;
    }
    default:
      return true;
  }
};

const RUNWAY_COLORS = ['#F04438', '#F79009', '#FDB022', 'var(--brand-400)', 'var(--brand-500)', 'var(--brand-600)'];

export default function InventoryPage() {
  const { has } = usePermissions();

  const branchFilter = useBranchFilter();
  const selectedBranchId = branchFilter.branchId;
  const [detailProductId, setDetailProductId] = useState<string | null>(null);
  const [detailProductName, setDetailProductName] = useState<string | undefined>();
  const [adjustDialogOpen, setAdjustDialogOpen] = useState(false);

  const [range, setRange] = useState({ from: '', to: '' });
  const dated = !!(range.from || range.to);
  const { rollup, isLoading, error } = useInventory(selectedBranchId, undefined, range.from || undefined, range.to || undefined);
  const vendorsByProduct = useVendorSummary();
  const { report } = useInventoryReport(selectedBranchId);
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');
  // Expiring in X days (Configurations): the branch being looked at, or the main branch when all branches are shown.
  const { branches } = useBranches();
  const configBranch = branches.find((b) => b.id === selectedBranchId) ?? branches.find((b) => b.isMain) ?? branches[0];
  const expiryEnabled = configBranch?.expiryAlertEnabled ?? true;
  const expiryDays = configBranch?.expiryAlertDays ?? 30;
  const filterChoices = useMemo(() => stockFilters(expiryDays, expiryEnabled), [expiryDays, expiryEnabled]);
  // A chosen "Expiring" filter falls back to all stock when the setting is switched off.
  const activeFilter: StockFilter = stockFilter === 'expiring' && !expiryEnabled ? 'all' : stockFilter;
  const overview = useMemo(
    () => ({
      products: rollup.length,
      units: rollup.reduce((n, r) => n + Math.max(r.totalQuantity, 0), 0),
      low: rollup.filter((r) => matchesStockFilter(r, 'low', expiryDays)).length,
      expiring: rollup.filter((r) => matchesStockFilter(r, 'expiring', expiryDays)).length,
      expiredUnits: rollup.reduce((n, r) => n + (r.expiredQuantity ?? 0), 0),
      opening: rollup.reduce((n, r) => n + (r.openingQuantity ?? 0), 0),
      received: rollup.reduce((n, r) => n + (r.receivedQuantity ?? 0), 0),
      sold: rollup.reduce((n, r) => n + (r.soldQuantity ?? 0), 0),
    }),
    [rollup, expiryDays],
  );
  const filteredRollup = useMemo(() => rollup.filter((r) => matchesStockFilter(r, activeFilter, expiryDays)), [rollup, activeFilter, expiryDays]);
  const shown = useShownRows(filteredRollup);
  const reportColumns = useHiddenColumns();


  const columns = useMemo<ColumnDef<InventoryRollup>[]>(
    () => [
      { accessorKey: 'productName', header: 'Product' },
      { id: 'barcode', header: 'Barcode', accessorFn: (r) => r.barcode ?? '', cell: ({ getValue }) => (getValue() as string) || '—' },
      { accessorKey: 'unit', header: 'Unit' },
      {
        id: 'vendors',
        header: 'Vendors',
        cell: ({ row }) => <VendorPriceList vendors={vendorsByProduct.get(row.original.productId) ?? []} />,
      },
      // For a period: the movement of each product, so the table is the inventory report of those dates.
      ...(range.from
        ? ([
            { accessorKey: 'openingQuantity', header: 'Opening', cell: ({ getValue }) => (getValue() as number | undefined) ?? 0 },
            { accessorKey: 'receivedQuantity', header: 'Received', cell: ({ getValue }) => (getValue() as number | undefined) ?? 0 },
            { accessorKey: 'soldQuantity', header: 'Sold', cell: ({ getValue }) => (getValue() as number | undefined) ?? 0 },
          ] as ColumnDef<InventoryRollup>[])
        : []),
      {
        accessorKey: 'totalQuantity',
        header: range.from ? 'Closing' : 'On hand',
        cell: ({ row }) => (
          <span className="flex items-center gap-2">
            {row.original.totalQuantity}
            {row.original.isLowStock && <Badge variant="warning">Low stock</Badge>}
            {!!row.original.expiredQuantity && (
              <Badge variant="destructive">{row.original.expiredQuantity} expired</Badge>
            )}
          </span>
        ),
      },
      { id: 'minStock', header: 'Min stock', accessorFn: (r) => r.minStockLevel ?? 0, cell: ({ getValue }) => (getValue() as number) || '—' },
      { id: 'lowStock', header: 'Low stock', accessorFn: (r) => (r.isLowStock ? 'Yes' : ''), cell: ({ getValue }) => (getValue() as string) || '—' },
      // Expiry only exists for today's batches.
      ...(dated
        ? []
        : ([
            { id: 'expiredUnits', header: 'Expired units', accessorFn: (r) => r.expiredQuantity ?? 0, cell: ({ getValue }) => (getValue() as number) || '—' },
            {
              accessorKey: 'nearestExpiryDate',
              header: 'Nearest expiry',
              cell: ({ getValue }) => {
                const value = getValue() as string | undefined;
                if (!value) return '—';
                return (
                  <span className="flex items-center gap-2">
                    {new Date(value).toLocaleDateString()}
                    {expiryBadge(value, expiryEnabled ? expiryDays : 30)}
                  </span>
                );
              },
            },
          ] as ColumnDef<InventoryRollup>[])),
    ],
    [vendorsByProduct, range.from, dated, expiryDays, expiryEnabled],
  );

  return (
    <PageAccessGuard requires="inventory:read">
      <PageHeader
        report={<ReportButton
            hiddenColumns={reportColumns.hiddenColumns}
          title="Inventory"
          summary={
            range.from
              ? [
                  ['Opening stock', overview.opening],
                  ['Received', overview.received],
                  ['Sold', overview.sold],
                  ['Closing stock', overview.units],
                  ['Low stock', overview.low],
                ]
              : [
                  ['Products', overview.products],
                  [dated ? `Units on hand at end of ${range.to}` : 'Units on hand', overview.units],
                  ['Low stock', overview.low],
                  ...(dated
                    ? []
                    : ([
                        ...(expiryEnabled ? [[`Expiring in ${expiryDays} days`, overview.expiring]] : []),
                        ['Expired units', overview.expiredUnits],
                      ] as Array<[string, number]>)),
                ]
          }
          info={[`Stock: ${filterChoices.find((f) => f.value === activeFilter)?.label ?? 'All stock'}`]}
          subtitle={dated ? `${range.from || 'start'} to ${range.to || 'today'}` : 'Current stock'}
          totalColumns={['On hand', 'Closing', 'Opening', 'Received', 'Sold']}
          rows={shown.rows.map((r) => ({
            Product: r.productName,
            Unit: r.unit,
            Barcode: r.barcode ?? '',
            [range.from ? 'Closing' : 'On hand']: r.totalQuantity,
            'Min stock': r.minStockLevel ?? '',
            'Low stock': r.isLowStock ? 'Yes' : '',
            ...(range.from && { Opening: r.openingQuantity ?? 0, Received: r.receivedQuantity ?? 0, Sold: r.soldQuantity ?? 0 }),
            ...(!dated && {
              'Expired units': r.expiredQuantity ?? 0,
              'Nearest expiry': r.nearestExpiryDate ? new Date(r.nearestExpiryDate).toLocaleDateString('en-CA') : '',
            }),
          }))}
        />}
        title="Inventory"
        description="Batch-level stock on hand, by branch"
        actions={
          <div className="flex items-center gap-3">
            <Button
              onClick={() => setAdjustDialogOpen(true)}
              disabled={!has('inventory:adjust')}
            >
              <Plus className="mr-2 h-4 w-4" />
              Adjust Stock
            </Button>
          </div>
        }
      />

      {error && (
        <Alert variant="destructive" className="mb-6">
          <AlertCircle className="h-4 w-4" />
          <span>Failed to load inventory</span>
        </Alert>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3 shadow-[var(--shadow-sm)]">
        <DateRangeFilter inline from={range.from} to={range.to} onChange={setRange} />
        <p className="text-sm text-muted-foreground">With a From date the table adds opening, received and sold units</p>
      </div>

      {!isLoading && rollup.length > 0 && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-7">
            {[
              ...(
            range.from
              ? [
                  { title: 'Opening stock', value: overview.opening, count: true, hint: `Start of ${range.from}` },
                  { title: 'Received', value: overview.received, count: true, hint: 'Purchases and added stock' },
                  { title: 'Sold', value: overview.sold, count: true },
                  { title: 'Closing stock', value: overview.units, count: true, hint: range.to ? `End of ${range.to}` : 'Today' },
                  { title: 'Low stock', value: overview.low, count: true, hint: 'Products at or below minimum' },
                ]
              : [
                  { title: 'Products in stock list', value: overview.products, count: true },
                  { title: dated ? `Units on hand at end of ${range.to}` : 'Units on hand', value: overview.units, count: true },
                  { title: 'Low stock', value: overview.low, count: true, hint: 'Products at or below minimum' },
                  ...(dated
                    ? []
                    : [
                        ...(expiryEnabled ? [{ title: `Expiring in ${expiryDays} days`, value: overview.expiring, count: true, hint: 'Products' }] : []),
                        { title: 'Expired units', value: overview.expiredUnits, count: true, hint: 'Still on hand' },
                      ]),
                ]
          ),
              ...(report ? [
                { title: 'Stock value (cost)', value: report.summary.totalCostValue, whole: true },
                { title: 'Stock value (trade)', value: report.summary.totalRetailValue, whole: true },
              ] : []),
            ].map((item) => (
              <div key={item.title} className="mc-stat">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">{item.title}</p>
                <p className="text-lg font-semibold">{'whole' in item ? wholeAmount(item.value) : item.value}</p>
                {'hint' in item && item.hint && <p className="text-xs text-muted-foreground">{item.hint}</p>}
              </div>
            ))}
          </div>
          {dated && <p className="mb-4 text-sm text-muted-foreground">Stock is rebuilt from the stock movements. Expiry details only exist for today. Stock values are as of now.</p>}
        </>
      )}

      {report?.expiryRunway && !dated && (
        <div className="mb-4 grid grid-cols-[minmax(0,1fr)] items-stretch gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="rounded-xl border bg-card p-5 shadow-[var(--shadow-sm)]">
          <h2 className="text-[15px] font-semibold">Expiry runway</h2>
          <p className="mb-4 text-[12.5px] text-muted-foreground">Units on hand by months to expiry</p>
          <div className="flex h-[130px] items-end gap-2.5">
            {report.expiryRunway.map((b, i) => {
              const max = Math.max(1, ...report.expiryRunway.map((x) => x.quantity));
              return (
                <div key={b.label} className="flex flex-1 flex-col items-center gap-1.5">
                  <span className="text-[11.5px] font-semibold tabular-nums text-muted-foreground">{b.quantity}</span>
                  <div
                    className="w-full rounded-t-md rounded-b-sm"
                    style={{ height: `${Math.max(b.quantity > 0 ? 4 : 0, (b.quantity / max) * 80)}px`, background: RUNWAY_COLORS[i] }}
                  />
                  <span className="text-[11.5px] text-muted-foreground">{b.label}</span>
                </div>
              );
            })}
          </div>
        </div>
        <div className="rounded-xl border bg-card p-5 shadow-[var(--shadow-sm)]">
          <h2 className="mb-3 text-[15px] font-semibold">Stock by category</h2>
          {(() => {
            const cats = [...report.categoryBreakdown].sort((x, y) => y.totalQuantity - x.totalQuantity).slice(0, 6);
            const max = Math.max(1, ...cats.map((c) => c.totalQuantity));
            if (cats.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">No stock yet</p>;
            return cats.map((c) => (
              <div key={c.categoryName} className="mb-2.5 last:mb-0">
                <div className="flex justify-between text-[12.5px]">
                  <span className="truncate pr-2">{c.categoryName}</span>
                  <b className="font-semibold tabular-nums">{c.totalQuantity}</b>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-blue-50 dark:bg-blue-500/15">
                  <div className="h-full rounded-full bg-blue-500" style={{ width: `${(c.totalQuantity / max) * 100}%` }} />
                </div>
              </div>
            ));
          })()}
        </div>
        </div>
      )}

      {isLoading ? (
        <div className="flex h-96 items-center justify-center">
          <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
        </div>
      ) : rollup.length === 0 ? (
        <EmptyState icon={Boxes} title="No stock yet" description="Receive a purchase or adjust stock to get started" />
      ) : (
        <DataTable
          onHiddenColumnsChange={reportColumns.onHiddenColumnsChange}
          defaultHiddenColumns={['barcode', 'minStock', 'lowStock', 'expiredUnits']}
          onFilteredRowsChange={shown.onFilteredRowsChange}
          columns={columns}
          data={filteredRollup}
          searchPlaceholder="Search inventory..."
          pageSizeOptions={[10, 25, 50, 100, 250, 500]}
          filtersActive={activeFilter !== 'all'}
          onClearFilters={() => setStockFilter('all')}
          toolbar={
            <Select value={activeFilter} onValueChange={(v) => setStockFilter(v as StockFilter)}>
              <SelectTrigger className="w-52" aria-label="Stock status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {filterChoices.map((f) => (
                  <SelectItem key={f.value} value={f.value}>
                    {f.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
          onRowClick={(row) => {
            setDetailProductId(row.productId);
            setDetailProductName(row.productName);
          }}
        />
      )}

      <BatchDetailDialog
        open={detailProductId !== null}
        onOpenChange={(open) => !open && setDetailProductId(null)}
        productId={detailProductId}
        productName={detailProductName}
        branchId={selectedBranchId}
        expiryWarnDays={expiryEnabled ? expiryDays : 30}
      />

      <AdjustmentDialog open={adjustDialogOpen} onOpenChange={setAdjustDialogOpen} branchId={selectedBranchId} />
    </PageAccessGuard>
  );
}
