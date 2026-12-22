'use client';

import dynamic from 'next/dynamic';
import { toAfterFrom } from '@/lib/date-range';
import { wholeAmount } from '@/lib/whole-amount';
import { customerOption } from '@/lib/party-label';
import { avatarColor } from '@/lib/avatar-color';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, Download, FileText, Plus, Receipt } from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { InvoicePreview } from '@/components/sales/invoice-preview';
import { EmptyState } from '@/components/layout/empty-state';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import {
  Alert,
  Badge,
  Button,
  ComboboxWithCreate,
  DataTable,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  type ColumnDef,
  FilterPanel,
  CollapsibleSection,
} from '@medicore/ui';
import { salesReportPath, useOrderBookers, useSale, useSalesPage } from '@/hooks/use-sales';
import { useDocumentPdf } from '@/hooks/use-document-pdf';
import { OpenFromUrl } from '@/components/open-from-url';
import { useBranchFilter } from '@/hooks/use-branch-filter';
import { PaymentTabs } from '@/components/payment-tabs';
import { useCustomers } from '@/hooks/use-customers';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { PaymentStatus, ReturnStatus, WALK_IN_CUSTOMER_ID } from '@medicore/shared-types';
import type { Sale } from '@medicore/shared-types';

const SaleDetailDialog = dynamic(() => import('./components/sale-detail-dialog').then((m) => m.SaleDetailDialog));
const SupplyReportsDialog = dynamic(() => import('./components/supply-reports-dialog').then((m) => m.SupplyReportsDialog));

const ALL = '__all__';
// Marks a filter that is currently narrowing the list.
const ACTIVE = 'border-primary ring-1 ring-primary';
const active = (on: boolean) => (on ? ACTIVE : '');
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100, 250, 500];

const PILL = 'inline-flex items-center rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold';
const paymentPill: Record<PaymentStatus, string> = {
  PAID: 'bg-[#ECFDF3] text-[#067647] dark:bg-emerald-500/15 dark:text-emerald-300',
  PARTIAL: 'bg-[#FFFAEB] text-[#B54708] dark:bg-amber-500/15 dark:text-amber-300',
  UNPAID: 'bg-[#FEF3F2] text-[#B42318] dark:bg-red-500/15 dark:text-red-300',
};
const NEUTRAL_PILL = 'bg-[#F2F4F7] text-[#475467] dark:bg-muted dark:text-muted-foreground';
const statusLabel = (v: string) => v.charAt(0) + v.slice(1).toLowerCase();

const round2 = (n: number) => Math.round(n * 100) / 100;
const netOf = (s: Sale) => round2(s.grandTotal - (s.returnedTotal ?? 0));
// Same formula as the sale detail dialog's outstanding amount.
const remainingOf = (s: Sale) => Math.max(round2(netOf(s) - (s.amountPaid - (s.refundedTotal ?? 0))), 0);

export default function SalesPage() {
  const router = useRouter();
  const { has, isAdmin } = usePermissions();
  const { user } = useAuth();
  const ownName = user?.fullName ?? user?.username ?? '';
  const { customers } = useCustomers();

  const branchFilter = useBranchFilter();
  const selectedBranchId = branchFilter.branchId;
  const [detailSale, setDetailSale] = useState<Sale | null>(null);
  // Columns switched off in the Columns menu; the report PDF leaves them out too.
  const [hiddenCols, setHiddenCols] = useState<string[]>(['remarks']);
  const [previewId, setPreviewId] = useState<string | null>(null);
  // Opened from a link elsewhere (?open=<id>), e.g. a ledger row.
  const [openId, setOpenId] = useState<string | null>(null);
  // From a ledger payment row (`readonly=1&payment=<id>`): the invoice opens view-only with that payment marked.
  const [linkMode, setLinkMode] = useState<{ paymentId: string | null } | null>(null);
  const openFromUrl = useCallback((id: string, params: URLSearchParams) => {
    setLinkMode(params.get('readonly') === '1' ? { paymentId: params.get('payment') } : null);
    setOpenId(id);
  }, []);
  const { sale: linkedSale } = useSale(openId, selectedBranchId);
  useEffect(() => {
    if (linkedSale) {
      setDetailSale(linkedSale);
      setOpenId(null);
    }
  }, [linkedSale]);
  const [supplyOpen, setSupplyOpen] = useState(false);
  const [customerId, setCustomerId] = useState(ALL);
  const [orderBookerId, setOrderBookerId] = useState(ALL);
  const [paymentStatus, setPaymentStatus] = useState(ALL);
  const [returnStatus, setReturnStatus] = useState(ALL);
  const [remarksFilter, setRemarksFilter] = useState(ALL);
  const [advanceFilter, setAdvanceFilter] = useState(ALL);
  const [challanFilter, setChallanFilter] = useState(ALL);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE_SIZE_OPTIONS[0]);

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Any filter change goes back to the first page.
  useEffect(() => {
    setPageIndex(0);
  }, [selectedBranchId, customerId, orderBookerId, paymentStatus, returnStatus, remarksFilter, advanceFilter, challanFilter, startDate, endDate, search, pageSize]);

  const filterParams = {
    branchId: selectedBranchId,
    customerId: customerId === ALL ? undefined : customerId,
    orderBookerId: orderBookerId === ALL ? undefined : orderBookerId,
    paymentStatus: paymentStatus === ALL ? undefined : paymentStatus,
    returnStatus: returnStatus === ALL ? undefined : returnStatus,
    hasRemarks: remarksFilter === ALL ? undefined : remarksFilter,
    hasAdvance: advanceFilter === ALL ? undefined : advanceFilter,
    hasChallan: challanFilter === ALL ? undefined : challanFilter,
    startDate: startDate || undefined,
    endDate: endDate || undefined,
    search: search || undefined,
  };
  const { sales, total, summary, isLoading, error } = useSalesPage({ ...filterParams, page: pageIndex + 1, limit: pageSize });
  // The count beside each payment tab, under the other filters; one invoice is fetched just to read the total.
  const countBase = { ...filterParams, paymentStatus: undefined, page: 1, limit: 1 };
  const unpaidCount = useSalesPage({ ...countBase, paymentStatus: PaymentStatus.UNPAID }).total;
  const partialCount = useSalesPage({ ...countBase, paymentStatus: PaymentStatus.PARTIAL }).total;
  const paidCount = useSalesPage({ ...countBase, paymentStatus: PaymentStatus.PAID }).total;
  const statusCounts = { [ALL]: unpaidCount + partialCount + paidCount, UNPAID: unpaidCount, PARTIAL: partialCount, PAID: paidCount };
  const { openPdf, isOpening } = useDocumentPdf();

  const customerOptions = useMemo(
    () => [{ value: ALL, label: 'All customers' }, { value: WALK_IN_CUSTOMER_ID, label: 'Walk-in customers' }, ...customers.map(customerOption)],
    [customers],
  );

  // Only admins see every sale (filter and column); everyone else is their own Order Booker and sees only their own.
  const canSeeAll = isAdmin;
  const { orderBookers } = useOrderBookers(selectedBranchId, canSeeAll);
  const hasFilters = customerId !== ALL || orderBookerId !== ALL || paymentStatus !== ALL || returnStatus !== ALL || remarksFilter !== ALL || advanceFilter !== ALL || challanFilter !== ALL || !!startDate || !!endDate || !!search;
  const activeFilterCount = [customerId !== ALL, orderBookerId !== ALL, paymentStatus !== ALL, returnStatus !== ALL, remarksFilter !== ALL, advanceFilter !== ALL, challanFilter !== ALL, !!startDate, !!endDate].filter(Boolean).length;
  const clearFilters = () => {
    setCustomerId(ALL);
    setOrderBookerId(ALL);
    setPaymentStatus(ALL);
    setReturnStatus(ALL);
    setRemarksFilter(ALL);
    setAdvanceFilter(ALL);
    setChallanFilter(ALL);
    setStartDate('');
    setEndDate('');
    setSearchInput('');
  };


  const columns = useMemo<ColumnDef<Sale>[]>(
    () => [
      {
        accessorKey: 'invoiceNumber',
        header: 'Inv #',
        cell: ({ row }) => (
          <span className="inline-flex items-center gap-2">
            {row.original.invoiceNumber}
            {row.original.items.some((i) => i.fromChallan) && <Badge variant="secondary" title="Has delivery challan items">DC</Badge>}
          </span>
        ),
      },
      {
        accessorKey: 'saleDate',
        header: 'Date',
        cell: ({ getValue }) => new Date(getValue() as string).toLocaleDateString(),
      },
      {
        id: 'customer',
        header: 'Customer',
        cell: ({ row }) => {
          const name = row.original.customerName ?? 'Walk-in';
          return (
            <span className="inline-flex items-center gap-2.5">
              <span style={{ background: avatarColor(name) }} className="flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-[#1E1B4B]">
                {name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()}
              </span>
              {name}
            </span>
          );
        },
      },
      ...(canSeeAll
        ? [
            {
              id: 'orderBooker',
              header: 'Order Booker',
              cell: ({ row }: { row: { original: Sale } }) => row.original.orderBookerName ?? '—',
            } satisfies ColumnDef<Sale>,
          ]
        : []),
      {
        accessorKey: 'grandTotal',
        header: 'Gross Sale',
        cell: ({ getValue }) => wholeAmount(getValue() as number),
      },
      {
        id: 'saleReturn',
        header: 'Sale Return',
        cell: ({ row }) => wholeAmount(row.original.returnedTotal ?? 0),
      },
      {
        id: 'netSale',
        header: 'Net Sale / Payable',
        cell: ({ row }) => wholeAmount(netOf(row.original)),
      },
      {
        id: 'paid',
        header: 'Paid',
        cell: ({ row }) => wholeAmount(row.original.amountPaid),
      },
      {
        id: 'remaining',
        header: 'Remaining Bal',
        cell: ({ row }) => wholeAmount(remainingOf(row.original)),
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
        accessorFn: (s) => ((s.advanceApplied ?? 0) > 0 ? 'Advance' : ''),
        cell: ({ getValue }) => ((getValue() as string) ? <span className={`${PILL} ${NEUTRAL_PILL}`}>Advance</span> : '—'),
      },
      {
        accessorKey: 'returnStatus',
        header: 'Return Status',
        cell: ({ row }) =>
          row.original.returnStatus === ReturnStatus.PARTIAL ? (
            <span className={`${PILL} ${paymentPill.PARTIAL}`}>Partial</span>
          ) : row.original.returnStatus === ReturnStatus.FULL ? (
            <span className={`${PILL} ${NEUTRAL_PILL}`}>Full</span>
          ) : (
            <span className={`${PILL} ${NEUTRAL_PILL}`}>None</span>
          ),
      },
      {
        id: 'remarks',
        header: 'Remarks',
        accessorFn: (s) => s.notes ?? '',
        cell: ({ getValue }) => <span className="line-clamp-2 max-w-48 whitespace-normal">{(getValue() as string) || '—'}</span>,
      },
    ],
    [canSeeAll],
  );
  const reportColumns = columns
    .map((c) => c.id ?? ('accessorKey' in c ? String(c.accessorKey) : ''))
    .filter((id) => id && !hiddenCols.includes(id));

  return (
    <PageAccessGuard requires="sales:read">
      <PageHeader
        report={
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">
                  <Download className="h-4 w-4 sm:mr-2" />
                  <span className="max-sm:sr-only">Download Report</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  disabled={isOpening || total === 0}
                  onClick={() => void openPdf(salesReportPath({ ...filterParams, page: 1, limit: 1 }, reportColumns))}
                >
                  <FileText className="mr-2 h-4 w-4" />
                  Sales report (PDF)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setSupplyOpen(true)}>
                  <FileText className="mr-2 h-4 w-4" />
                  Supply reports
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <SupplyReportsDialog open={supplyOpen} onOpenChange={setSupplyOpen} branchId={selectedBranchId} canPickBranch={branchFilter.showDropdown} canPickBookers={canSeeAll} />
          </>
        }
        title="Sales"
        description="Invoices sold to customers"
        actions={
          <div className="flex items-center gap-3">
            <Button
              onClick={() =>
                router.push('/sales/new')
              }
              disabled={!has('sales:create')}
            >
              <Plus className="mr-2 h-4 w-4" />
              New Sale
            </Button>
          </div>
        }
      />

      {error && (
        <Alert variant="destructive" className="mb-6">
          <AlertCircle className="h-4 w-4" />
          <span>Failed to load sales</span>
        </Alert>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <FilterPanel activeCount={activeFilterCount}>
          <ComboboxWithCreate
            options={customerOptions}
            value={customerId}
            onChange={setCustomerId}
            placeholder="All customers"
            searchPlaceholder="Search customers..."
            emptyMessage="No customers found."
            className={`w-52 ${active(customerId !== ALL)}`}
          />
          {!canSeeAll && (
            // Fixed to the signed-in user: the server only returns their own sales anyway.
            <Input value={ownName} disabled readOnly aria-label="Order Booker" className="w-48" />
          )}
          {canSeeAll && (
            <Select value={orderBookerId} onValueChange={setOrderBookerId}>
              <SelectTrigger className={`w-48 ${active(orderBookerId !== ALL)}`} aria-label="Order Booker">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All Order Bookers</SelectItem>
                {orderBookers.map((o) => (
                  <SelectItem key={o.id} value={o.id}>
                    {o.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Select value={returnStatus} onValueChange={setReturnStatus}>
            <SelectTrigger className={`w-56 ${active(returnStatus !== ALL)}`} aria-label="Return status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All returns</SelectItem>
              <SelectItem value="ANY">Any return (partial or full)</SelectItem>
              <SelectItem value={ReturnStatus.PARTIAL}>Partially returned</SelectItem>
              <SelectItem value={ReturnStatus.FULL}>Fully returned</SelectItem>
            </SelectContent>
          </Select>
          <label className={`flex h-10 items-center gap-2 rounded-md border px-3 text-sm ${remarksFilter !== ALL ? 'border-primary' : 'border-input'}`}>
            <Switch
              aria-label="Have Remarks"
              checked={remarksFilter !== ALL}
              onCheckedChange={(on) => setRemarksFilter(on ? 'true' : ALL)}
            />
            Have Remarks
          </label>
          <label className={`flex h-10 items-center gap-2 rounded-md border px-3 text-sm ${advanceFilter !== ALL ? 'border-primary' : 'border-input'}`}>
            <Switch
              aria-label="Advance"
              checked={advanceFilter !== ALL}
              onCheckedChange={(on) => setAdvanceFilter(on ? 'true' : ALL)}
            />
            Advance
          </label>
          <label className={`flex h-10 items-center gap-2 rounded-md border px-3 text-sm ${challanFilter !== ALL ? 'border-primary' : 'border-input'}`}>
            <Switch
              aria-label="DC"
              checked={challanFilter !== ALL}
              onCheckedChange={(on) => setChallanFilter(on ? 'true' : ALL)}
            />
            DC
          </label>
          {/* From and To stay together: they wrap onto a new line as a pair, never one above the other. */}
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              From
              <Input type="date" value={startDate} max={endDate || undefined} onChange={(e) => { setStartDate(e.target.value); setEndDate(toAfterFrom(e.target.value, endDate)); }} className={`w-40 ${active(!!startDate)}`} />
            </label>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              To
              <Input type="date" value={endDate} min={startDate || undefined} onChange={(e) => setEndDate(e.target.value)} className={`w-40 ${active(!!endDate)}`} />
            </label>
          </div>
          <label className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">
            Rows per page
            <Select value={String(pageSize)} onValueChange={(value) => setPageSize(Number(value))}>
              <SelectTrigger className="w-20" aria-label="Rows per page">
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
            disabled={!(hasFilters)} variant="outline" size="sm" onClick={clearFilters}>
            Clear filters
          </Button>
        </FilterPanel>
      </div>

      {summary && (
        <CollapsibleSection
          className="mb-4 rounded-lg border p-2 sm:contents"
          contentClassName="grid grid-cols-2 gap-2 sm:mb-4 sm:grid-cols-3 sm:gap-3 lg:grid-cols-6"
          summary={
            <>
              <span className="font-medium">{summary.orders} orders</span>
              <span className="text-muted-foreground">
                {' · Net '}
                {wholeAmount(summary.net)}
                {' · Due '}
                {wholeAmount(summary.remaining)}
              </span>
            </>
          }
        >
          {[
            ['Orders', String(summary.orders)],
            ['Gross Sale', wholeAmount(summary.gross)],
            ['Sale Return', wholeAmount(summary.returned)],
            ['Net Sale / Payable', wholeAmount(summary.net)],
            ['Paid', wholeAmount(summary.paid)],
            ['Remaining Bal', wholeAmount(summary.remaining)],
          ].map(([label, value]) => (
            <div key={label} className="mc-stat">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
              <p className="text-lg font-semibold">{value}</p>
            </div>
          ))}
        </CollapsibleSection>
      )}

      {isLoading ? (
        <div className="flex h-96 items-center justify-center">
          <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
        </div>
      ) : total === 0 && !hasFilters ? (
        <EmptyState icon={Receipt} title="No sales yet" description="Create your first invoice to a customer" />
      ) : (
        <>
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <DataTable
          rowCards
          searchClassName="w-48 max-w-48"
          leading={<PaymentTabs value={paymentStatus} onChange={setPaymentStatus} counts={statusCounts} />}
          defaultHiddenColumns={['remarks']}
          onHiddenColumnsChange={setHiddenCols}
          columns={columns}
          data={sales}
          searchPlaceholder="Search by Invoice #..."
          emptyMessage="No sales match the current filters."
          search={{ value: searchInput, onChange: setSearchInput }}
          hideClearFilters
          pagination={{
            pageIndex,
            pageSize,
            total,
            onPageChange: setPageIndex,
            onPageSizeChange: setPageSize,
          }}
          // From xl up a row previews beside the list; on narrower screens it opens the invoice as before.
          onRowDoubleClick={setDetailSale}
          onRowClick={(row) => (window.matchMedia('(min-width: 1280px)').matches ? setPreviewId(row.id) : setDetailSale(row))}
        />
        <div className="hidden xl:block">
          <InvoicePreview sale={sales.find((x) => x.id === previewId) ?? sales[0] ?? null} onOpen={setDetailSale} />
        </div>
        </div>
        </>
      )}

      <Suspense fallback={null}>
        <OpenFromUrl onOpen={openFromUrl} />
      </Suspense>

      {detailSale && (
        <SaleDetailDialog
          key={detailSale.id}
          open={detailSale !== null}
          onOpenChange={(open) => {
            if (!open) {
              setDetailSale(null);
              setLinkMode(null);
            }
          }}
          readOnly={!!linkMode}
          highlightPaymentId={linkMode?.paymentId ?? null}
          sale={detailSale}
          branchId={selectedBranchId}
        />
      )}
    </PageAccessGuard>
  );
}
