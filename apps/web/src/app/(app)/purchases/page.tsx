'use client';

import dynamic from 'next/dynamic';
import { toAfterFrom } from '@/lib/date-range';
import { wholeAmount } from '@/lib/whole-amount';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, Plus, Receipt } from 'lucide-react';
import { ReportButton } from '@/components/layout/report-button';
import { apiFetch } from '@/lib/api-client';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState } from '@/components/layout/empty-state';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import {
  Alert,
  Badge,
  Button,
  ComboboxWithCreate,
  DataTable,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type ColumnDef,
  FilterPanel,
} from '@medicore/ui';
import { OUTSTANDING, PaymentTabs } from '@/components/payment-tabs';
import { usePurchase, usePurchasesPage } from '@/hooks/use-purchases';
import { OpenFromUrl } from '@/components/open-from-url';
import { useBranchFilter } from '@/hooks/use-branch-filter';
import { useVendors } from '@/hooks/use-vendors';
import { useBranches } from '@/hooks/use-branches';
import { usePermissions } from '@/hooks/use-permissions';
import { PaymentStatus, PurchaseStatus, ReturnStatus } from '@medicore/shared-types';
import type { Purchase } from '@medicore/shared-types';
import { useHiddenColumns } from '@/hooks/use-hidden-columns';

const PurchaseDetailDialog = dynamic(() => import('./components/purchase-detail-dialog').then((m) => m.PurchaseDetailDialog));

const ALL = '__all__';
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100, 250, 500];

const PILL = 'inline-flex items-center rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold';
const paymentPill: Record<PaymentStatus, string> = {
  PAID: 'bg-[#ECFDF3] text-[#067647] dark:bg-emerald-500/15 dark:text-emerald-300',
  PARTIAL: 'bg-[#FFFAEB] text-[#B54708] dark:bg-amber-500/15 dark:text-amber-300',
  UNPAID: 'bg-[#FEF3F2] text-[#B42318] dark:bg-red-500/15 dark:text-red-300',
};
const NEUTRAL_PILL = 'bg-[#F2F4F7] text-[#475467] dark:bg-muted dark:text-muted-foreground';
const statusLabel = (v: string) => v.charAt(0) + v.slice(1).toLowerCase();

export default function PurchasesPage() {
  const router = useRouter();
  const { has } = usePermissions();
  const { vendors } = useVendors();
  const { branches } = useBranches();

  const branchFilter = useBranchFilter();
  const selectedBranchId = branchFilter.branchId;
  const [detailPurchase, setDetailPurchase] = useState<Purchase | null>(null);
  const reportColumns = useHiddenColumns();
  // Opened from a link elsewhere (?open=<id>), e.g. a ledger row.
  const [openId, setOpenId] = useState<string | null>(null);
  const { purchase: linkedPurchase } = usePurchase(openId, selectedBranchId);
  useEffect(() => {
    if (linkedPurchase) {
      setDetailPurchase(linkedPurchase);
      setOpenId(null);
    }
  }, [linkedPurchase]);

  const [vendorId, setVendorId] = useState(ALL);
  const [paymentStatus, setPaymentStatus] = useState(ALL);
  const [returnStatus, setReturnStatus] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [productInput, setProductInput] = useState('');
  const [product, setProduct] = useState('');
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE_SIZE_OPTIONS[0]);

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    const t = setTimeout(() => setProduct(productInput.trim()), 300);
    return () => clearTimeout(t);
  }, [productInput]);

  // Any filter change goes back to the first page.
  useEffect(() => {
    setPageIndex(0);
  }, [selectedBranchId, vendorId, paymentStatus, returnStatus, status, dateFrom, dateTo, search, product, pageSize]);

  const { purchases, total, summary, isLoading, error } = usePurchasesPage({
    branchId: selectedBranchId,
    vendorId: vendorId === ALL ? undefined : vendorId,
    paymentStatus: paymentStatus === ALL ? undefined : paymentStatus,
    returnStatus: returnStatus === ALL ? undefined : returnStatus,
    status: status === ALL ? undefined : status,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    search: search || undefined,
    product: product || undefined,
    page: pageIndex + 1,
    limit: pageSize,
  });
  const countBase = {
    branchId: selectedBranchId,
    vendorId: vendorId === ALL ? undefined : vendorId,
    returnStatus: returnStatus === ALL ? undefined : returnStatus,
    status: status === ALL ? undefined : status,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    search: search || undefined,
    product: product || undefined,
    countOnly: true,
    page: 1,
    limit: 1,
  };
  const outstandingCount = usePurchasesPage({ ...countBase, paymentStatus: OUTSTANDING }).total;
  const paidCount = usePurchasesPage({ ...countBase, paymentStatus: PaymentStatus.PAID }).total;
  const statusCounts = { __all__: outstandingCount + paidCount, [OUTSTANDING]: outstandingCount, PAID: paidCount };

  const vendorOptions = useMemo(
    () => [{ value: ALL, label: 'All vendors' }, ...vendors.map((v) => ({ value: v.id, label: v.company }))],
    [vendors],
  );

  const hasFilters = vendorId !== ALL || paymentStatus !== ALL || returnStatus !== ALL || status !== ALL || !!dateFrom || !!dateTo || !!search || !!product;
  const clearFilters = () => {
    setVendorId(ALL);
    setPaymentStatus(ALL);
    setReturnStatus(ALL);
    setStatus(ALL);
    setDateFrom('');
    setDateTo('');
    setSearchInput('');
    setProductInput('');
  };


  const columns = useMemo<ColumnDef<Purchase>[]>(
    () => [
      { accessorKey: 'purchaseNumber', header: 'PO #' },
      {
        id: 'vendor',
        header: 'Vendor',
        cell: ({ row }) => row.original.vendorName ?? '—',
      },
      {
        id: 'branch',
        header: 'Branch',
        cell: ({ row }) => branches.find((b) => b.id === row.original.branchId)?.name ?? '—',
      },
      {
        accessorKey: 'purchaseDate',
        header: 'Date',
        cell: ({ getValue }) => new Date(getValue() as string).toLocaleDateString(),
      },
      {
        id: 'items',
        header: 'Items',
        cell: ({ row }) => row.original.items.length,
      },
      {
        accessorKey: 'grandTotal',
        header: 'Total',
        cell: ({ getValue }) => wholeAmount(getValue() as number),
      },
      {
        id: 'purchaseReturn',
        header: 'Purchase Return',
        accessorFn: (p) => p.returnedTotal ?? 0,
        cell: ({ getValue }) => wholeAmount(getValue() as number),
      },
      {
        accessorKey: 'amountPaid',
        header: 'Paid',
        cell: ({ getValue }) => wholeAmount(getValue() as number),
      },
      {
        id: 'balance',
        header: 'Balance',
        // What is still owed on this purchase after its returns.
        accessorFn: (p) => p.grandTotal - (p.returnedTotal ?? 0) - p.amountPaid,
        cell: ({ getValue }) => wholeAmount(getValue() as number),
      },
      {
        accessorKey: 'paymentStatus',
        header: 'Payment Status',
        cell: ({ getValue }) => {
          const status = getValue() as PaymentStatus;
          return <span className={`${PILL} ${paymentPill[status]}`}>{statusLabel(status)}</span>;
        },
      },
      {
        id: 'advance',
        header: 'Advance',
        accessorFn: (p) => ((p.advanceApplied ?? 0) > 0 ? 'Advance' : ''),
        cell: ({ getValue }) => ((getValue() as string) ? <span className={`${PILL} ${NEUTRAL_PILL}`}>Advance</span> : '—'),
      },
      {
        accessorKey: 'returnStatus',
        header: 'Return Status',
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5">
            {row.original.returnStatus === ReturnStatus.PARTIAL ? (
              <span className={`${PILL} ${paymentPill.PARTIAL}`}>Partial</span>
            ) : row.original.returnStatus === ReturnStatus.FULL ? (
              <span className={`${PILL} ${NEUTRAL_PILL}`}>Full</span>
            ) : (
              <span className={`${PILL} ${NEUTRAL_PILL}`}>None</span>
            )}
          </div>
        ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ getValue }) => {
          const status = getValue() as PurchaseStatus;
          return <span className={`${PILL} ${status === PurchaseStatus.CANCELLED ? paymentPill.UNPAID : paymentPill.PAID}`}>{statusLabel(status)}</span>;
        },
      },
    ],
    [branches],
  );

  return (
    <PageAccessGuard requires="purchases:read">
      <PageHeader
        report={<ReportButton
            hiddenColumns={reportColumns.hiddenColumns}
          title="Purchases"
          // Worked out from the printed rows, so the boxes always agree with the table (Outstanding = Total - Returns - Paid).
          summary={(printed) => {
            const sum = (column: string) => printed.reduce((n, r) => n + (Number(String(r[column] ?? '').replace(/,/g, '')) || 0), 0);
            const billed = sum('Total');
            const returned = sum('Purchase Return');
            const paid = sum('Paid');
            return [
              ['Purchases', printed.length],
              ['Total purchased', wholeAmount(billed)],
              ['Total paid', wholeAmount(paid)],
              ['Purchase returns', wholeAmount(returned)],
              ['Outstanding', wholeAmount(billed - returned - paid)],
            ];
          }}
          subtitle={dateFrom || dateTo ? `${dateFrom || 'start'} to ${dateTo || 'today'}` : 'All dates'}
          info={[
            `Vendor: ${vendorId === ALL ? 'All' : (vendors.find((v) => v.id === vendorId)?.company ?? '')}`,
            `Payment: ${paymentStatus === ALL ? 'All' : paymentStatus}`,
            `Status: ${status === ALL ? 'All' : status}`,
            ...(search ? [`Search: ${search}`] : []),
            ...(product ? [`Product: ${product}`] : []),
          ]}
          totalColumns={['Total', 'Purchase Return', 'Paid', 'Balance']}
          rows={[]}
          getRows={async () => {
            const q = new URLSearchParams();
            if (selectedBranchId) q.set('branchId', selectedBranchId);
            if (vendorId !== ALL) q.set('vendorId', vendorId);
            if (paymentStatus !== ALL) q.set('paymentStatus', paymentStatus);
            if (returnStatus !== ALL) q.set('returnStatus', returnStatus);
            if (status !== ALL) q.set('status', status);
            if (dateFrom) q.set('dateFrom', dateFrom);
            if (dateTo) q.set('dateTo', dateTo);
            if (search) q.set('search', search);
            if (product) q.set('product', product);
            const all = await apiFetch<Purchase[]>(`/purchases?${q}`);
            return all.map((p) => ({
              'PO #': p.purchaseNumber,
              Vendor: p.vendorName ?? '',
              Branch: branches.find((b) => b.id === p.branchId)?.name ?? '',
              Date: new Date(p.purchaseDate).toLocaleDateString('en-CA'),
              Items: p.items.length,
              Total: wholeAmount(p.grandTotal),
              'Purchase Return': wholeAmount(p.returnedTotal ?? 0),
              Paid: wholeAmount(p.amountPaid),
              // What is still owed on this purchase after its returns.
              Balance: wholeAmount(p.grandTotal - (p.returnedTotal ?? 0) - p.amountPaid),
              'Payment Status': p.paymentStatus,
              'Return Status': p.returnStatus === ReturnStatus.PARTIAL ? 'Partial' : p.returnStatus === ReturnStatus.FULL ? 'Full' : 'None',
              Status: p.status,
            }));
          }}
        />}
        title="Purchases"
        description="Stock received from vendors"
        actions={
          <div className="flex items-center gap-3">
            <Button
              onClick={() =>
                router.push('/purchases/new')
              }
              disabled={!has('purchases:create')}
            >
              <Plus className="mr-2 h-4 w-4" />
              New Purchase
            </Button>
          </div>
        }
      />

      {error && (
        <Alert variant="destructive" className="mb-6">
          <AlertCircle className="h-4 w-4" />
          <span>Failed to load purchases</span>
        </Alert>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3 md:flex-nowrap md:gap-2 rounded-xl border bg-card p-3 shadow-[var(--shadow-sm)]">
        <FilterPanel activeCount={[vendorId !== ALL, paymentStatus !== ALL, returnStatus !== ALL, status !== ALL, !!dateFrom, !!dateTo].filter(Boolean).length}>
          <ComboboxWithCreate
            options={vendorOptions}
            value={vendorId}
            onChange={setVendorId}
            placeholder="All vendors"
            searchPlaceholder="Search vendors..."
            emptyMessage="No vendors found."
            className="w-48 md:w-36 md:flex-none"
          />
          <Select value={paymentStatus} onValueChange={setPaymentStatus}>
            <SelectTrigger className="w-36 md:w-[8.5rem] md:flex-none" aria-label="Payment status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All payments</SelectItem>
              {Object.values(PaymentStatus).map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={returnStatus} onValueChange={setReturnStatus}>
            <SelectTrigger className="w-44 md:w-[8rem] md:flex-none" aria-label="Return status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All returns</SelectItem>
              <SelectItem value="ANY">Any return (partial or full)</SelectItem>
              <SelectItem value={ReturnStatus.PARTIAL}>Partially returned</SelectItem>
              <SelectItem value={ReturnStatus.FULL}>Fully returned</SelectItem>
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-36 md:w-[8.25rem] md:flex-none" aria-label="Status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All statuses</SelectItem>
              {Object.values(PurchaseStatus).map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {/* From and To stay together: they wrap onto a new line as a pair, never one above the other. */}
          <div className="flex shrink-0 items-center gap-2 md:gap-3">
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              From
              <Input type="date" value={dateFrom} max={dateTo || undefined} onChange={(e) => { setDateFrom(e.target.value); setDateTo(toAfterFrom(e.target.value, dateTo)); }} className="w-40 md:w-[7.5rem] md:shrink-0 md:px-2.5" />
            </label>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              To
              <Input type="date" value={dateTo} min={dateFrom || undefined} onChange={(e) => setDateTo(e.target.value)} className="w-40 md:w-[7.5rem] md:shrink-0 md:px-2.5" />
            </label>
          </div>
          <label className="ml-auto flex shrink-0 items-center gap-2 whitespace-nowrap text-sm text-muted-foreground">
            Rows per page
            <Select value={String(pageSize)} onValueChange={(value) => setPageSize(Number(value))}>
              <SelectTrigger className="w-20 disabled:opacity-100" aria-label="Rows per page">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAGE_SIZE_OPTIONS.map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <Button
            disabled={!(hasFilters)} variant="outline" className="h-10 shrink-0 font-semibold text-muted-foreground disabled:opacity-100" onClick={clearFilters}>
            Clear filters
          </Button>
        </FilterPanel>
      </div>

      {summary && (
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-5">
          {[
            ['Purchases', String(total)],
            ['Total purchased', wholeAmount(summary.billed)],
            ['Total paid', wholeAmount(summary.paid)],
            ['Purchase returns', wholeAmount(summary.returned ?? 0)],
            ['Outstanding', wholeAmount(summary.outstanding)],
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
      ) : total === 0 && !hasFilters ? (
        <EmptyState icon={Receipt} title="No purchases yet" description="Receive your first purchase from a vendor" />
      ) : (
        <DataTable
          onHiddenColumnsChange={reportColumns.onHiddenColumnsChange}
          columns={columns}
          data={purchases}
          searchPlaceholder="Search by PO #"
          searchClassName="max-md:!basis-full md:w-60 md:max-w-60"
          leading={
            <>
              <PaymentTabs value={paymentStatus} onChange={setPaymentStatus} counts={statusCounts} />
              <Input
                placeholder="Search by product"
                value={productInput}
                onChange={(e) => setProductInput(e.target.value)}
                className="max-md:!basis-full md:w-60 md:max-w-60"
              />
            </>
          }
          emptyMessage="No purchases match the current filters."
          search={{ value: searchInput, onChange: setSearchInput }}
          hideClearFilters
          pagination={{
            pageIndex,
            pageSize,
            total,
            onPageChange: setPageIndex,
            onPageSizeChange: setPageSize,
          }}
          onRowClick={(row) => setDetailPurchase(row)}
        />
      )}

      <Suspense fallback={null}>
        <OpenFromUrl onOpen={setOpenId} />
      </Suspense>

      {detailPurchase && (
        <PurchaseDetailDialog
          key={detailPurchase.id}
          open={detailPurchase !== null}
          onOpenChange={(open) => !open && setDetailPurchase(null)}
          purchase={detailPurchase}
          branchId={selectedBranchId}
        />
      )}
    </PageAccessGuard>
  );
}
