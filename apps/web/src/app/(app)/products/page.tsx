'use client';

import dynamic from 'next/dynamic';
import { useMemo, useState } from 'react';
import { Plus, AlertCircle, Pill, MoreHorizontal, Barcode } from 'lucide-react';
import { ReportButton } from '@/components/layout/report-button';
import { useShownRows } from '@/hooks/use-shown-rows';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState } from '@/components/layout/empty-state';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import {
  Button,
  Alert,
  Badge,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DataTable,
  Checkbox,
  type ColumnDef,
} from '@medicore/ui';
import { useProducts } from '@/hooks/use-products';
import { useInventory } from '@/hooks/use-inventory';
import { useManufacturers } from '@/hooks/use-manufacturers';
import { useBranchFilter } from '@/hooks/use-branch-filter';
import { useBranches } from '@/hooks/use-branches';
import { useVendorSummary } from '@/hooks/use-vendor-products';
import { VendorPriceList } from '@/components/vendor-price-list';
import { usePermissions } from '@/hooks/use-permissions';
import { matchesStatus, StatusFilterSelect, type StatusFilter } from '@/components/layout/status-filter';
import { ProductStatus, dealerPriceFromCp } from '@medicore/shared-types';
import type { Product } from '@medicore/shared-types';
import { moneyAmount, priceAmount, roundPrice } from '@/lib/whole-amount';
import { useHiddenColumns } from '@/hooks/use-hidden-columns';

const ProductDialog = dynamic(() => import('./components/product-dialog').then((m) => m.ProductDialog));
const BarcodeLabelDialog = dynamic(() => import('./components/barcode-label-dialog').then((m) => m.BarcodeLabelDialog));

type DialogMode = 'create' | 'edit' | null;

export default function ProductsPage() {
  const { products, isLoading, error, setStatus } = useProducts();
  const { has } = usePermissions();
  const { rollup } = useInventory(useBranchFilter().branchId);
  const { manufacturers } = useManufacturers();
  const { branches } = useBranches();
  const vendorsByProduct = useVendorSummary();
  const [dialogMode, setDialogMode] = useState<DialogMode>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [labelProductId, setLabelProductId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [byGeneric, setByGeneric] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const visibleProducts = useMemo(() => {
    // The search box matches the product name, or the generic name when "Generic name" is ticked.
    const q = search.trim().toLowerCase();
    return products.filter(
      (p) =>
        matchesStatus(statusFilter, p.status === ProductStatus.ACTIVE) &&
        (!q || (byGeneric ? p.genericName : p.name)?.toLowerCase().includes(q)),
    );
  }, [products, search, byGeneric, statusFilter]);
  const shown = useShownRows(visibleProducts);
  const reportColumns = useHiddenColumns();

  const selected = selectedId ? products.find((p) => p.id === selectedId) : undefined;
  const labelProduct = labelProductId ? (products.find((p) => p.id === labelProductId) ?? null) : null;

  const handleOpenCreate = () => {
    setSelectedId(null);
    setDialogMode('create');
  };

  const handleOpenEdit = (id: string) => {
    setSelectedId(id);
    setDialogMode('edit');
  };

  const handleCloseDialog = () => {
    setDialogMode(null);
    setSelectedId(null);
  };

  const columns = useMemo<ColumnDef<Product>[]>(
    () => [
      { accessorKey: 'name', header: 'Name' },
      {
        accessorKey: 'genericName',
        header: 'Generic name',
        cell: ({ getValue }) => (getValue() as string) || '—',
      },
      {
        id: 'manufacturer',
        header: 'Manufacturer',
        cell: ({ row }) => row.original.manufacturer?.name || '—',
      },
      {
        id: 'branch',
        header: 'Branch',
        cell: ({ row }) => branches.find((b) => b.id === row.original.branchId)?.name ?? '—',
      },
      { id: 'category', header: 'Category', accessorFn: (p) => p.category?.name ?? '', cell: ({ getValue }) => (getValue() as string) || '—' },
      { id: 'barcode', header: 'Barcode', accessorFn: (p) => p.barcode ?? '', cell: ({ getValue }) => (getValue() as string) || '—' },
      { accessorKey: 'unit', header: 'Unit' },
      { id: 'minStock', header: 'Min stock', accessorFn: (p) => p.minStockLevel ?? 0, cell: ({ getValue }) => (getValue() as number) || '—' },
      {
        id: 'vendors',
        header: 'Vendors',
        cell: ({ row }) => <VendorPriceList vendors={vendorsByProduct.get(row.original.id) ?? []} />,
      },
      {
        accessorKey: 'tp',
        header: 'TP',
        cell: ({ getValue }) => {
          const v = getValue() as number | undefined;
          return v != null ? priceAmount(v) : '—';
        },
      },
      {
        accessorKey: 'cp',
        header: 'CP',
        cell: ({ getValue }) => {
          const v = getValue() as number | undefined;
          return v != null ? priceAmount(v) : '—';
        },
      },
      {
        id: 'dp',
        header: 'DP',
        accessorFn: (p) => dealerPriceFromCp(p.cp),
        cell: ({ getValue }) => priceAmount(getValue() as number),
      },
      {
        accessorKey: 'rp',
        header: 'RP',
        cell: ({ getValue }) => {
          const v = getValue() as number | undefined;
          return v != null ? moneyAmount(v) : '—';
        },
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ getValue }) => {
          const status = getValue() as ProductStatus;
          return <Badge variant={status === ProductStatus.ACTIVE ? 'default' : 'secondary'}>{status}</Badge>;
        },
      },
      {
        id: 'actions',
        header: '',
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="p-1 hover:bg-muted rounded">
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => handleOpenEdit(row.original.id)} disabled={!has('products:update')}>
                Edit
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setLabelProductId(row.original.id)}>
                <Barcode className="mr-2 h-4 w-4" />
                Print barcode
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() =>
                  setStatus(
                    row.original.id,
                    row.original.status === ProductStatus.ACTIVE ? ProductStatus.DISCONTINUED : ProductStatus.ACTIVE,
                  )
                }
                disabled={!has('products:update')}
              >
                {row.original.status === ProductStatus.ACTIVE ? 'Discontinue' : 'Reactivate'}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [has, setStatus, vendorsByProduct, branches],
  );

  return (
    <PageAccessGuard requires="products:read">
      <PageHeader
        report={<ReportButton
            hiddenColumns={reportColumns.hiddenColumns}
          title="Products"
          rows={shown.rows.map((p) => ({
            Name: p.name,
            'Generic name': p.genericName ?? '',
            Manufacturer: p.manufacturer?.name ?? '',
            Category: p.category?.name ?? '',
            Barcode: p.barcode ?? '',
            Unit: p.unit,
            TP: roundPrice(p.tp),
            CP: roundPrice(p.cp),
            DP: dealerPriceFromCp(p.cp),
            RP: Math.round(p.rp ?? 0),
            'Min stock': p.minStockLevel ?? '',
            Status: p.status,
          }))}
        />}
        title="Products"
        description="Your pharmaceutical product catalog"
        actions={
          <Button onClick={handleOpenCreate} disabled={!has('products:create')}>
            <Plus className="mr-2 h-4 w-4" />
            New Product
          </Button>
        }
      />

      {error && (
        <Alert variant="destructive" className="mb-6">
          <AlertCircle className="h-4 w-4" />
          <span>Failed to load products</span>
        </Alert>
      )}

      {!isLoading && products.length > 0 && (
        <div className="mb-4 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          {[
            ['Products', products.length],
            ['Active', products.filter((p) => p.status === ProductStatus.ACTIVE).length],
            ['No stock', rollup.filter((r) => r.totalQuantity === 0).length],
            ['Manufacturers', manufacturers.length],
          ].map(([label, value]) => (
            <div key={label} className="mc-stat">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
              <p className="text-lg font-semibold">{value}</p>
            </div>
          ))}
        </div>
      )}

      {isLoading ? (
        <div className="flex h-96 items-center justify-center">
          <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
        </div>
      ) : products.length === 0 ? (
        <EmptyState icon={Pill} title="No products yet" description="Add your first product to the catalog" />
      ) : (
        <DataTable
          onHiddenColumnsChange={reportColumns.onHiddenColumnsChange}
          defaultHiddenColumns={['category', 'barcode', 'minStock']}
          onFilteredRowsChange={shown.onFilteredRowsChange}
          columns={columns}
          data={visibleProducts}
          search={{ value: search, onChange: setSearch }}
          searchPlaceholder={byGeneric ? 'Search by generic name...' : 'Search products...'}
          rowsPerPageInline
          toolbar={
            <>
              <label className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm">
                <Checkbox checked={byGeneric} onCheckedChange={(v) => setByGeneric(v === true)} />
                Generic name
              </label>
              <StatusFilterSelect value={statusFilter} onChange={setStatusFilter} allLabel="All products" />
            </>
          }
          filtersActive={search !== '' || byGeneric || statusFilter !== 'all'}
          onClearFilters={() => {
            setSearch('');
            setByGeneric(false);
            setStatusFilter('all');
          }}
          onRowClick={(row) => has('products:update') && handleOpenEdit(row.id)}
        />
      )}

      <ProductDialog
        open={dialogMode !== null}
        mode={dialogMode as Exclude<DialogMode, null>}
        product={selected}
        onOpenChange={(open) => !open && handleCloseDialog()}
      />

      <BarcodeLabelDialog
        key={labelProductId ?? 'none'}
        open={labelProductId !== null}
        product={labelProduct}
        onOpenChange={(open) => !open && setLabelProductId(null)}
      />
    </PageAccessGuard>
  );
}
