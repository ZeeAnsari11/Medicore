'use client';

import { wholeAmount } from '@/lib/whole-amount';
import { useCallback, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, AlertCircle, Truck, MoreHorizontal } from 'lucide-react';
import { ReportButton } from '@/components/layout/report-button';
import { useShownRows } from '@/hooks/use-shown-rows';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState } from '@/components/layout/empty-state';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import {
  Button,
  Alert,
  Badge,
  Switch,
  Checkbox,
  Input,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DataTable,
  type ColumnDef,
} from '@medicore/ui';
import { useVendors } from '@/hooks/use-vendors';
import { usePermissions } from '@/hooks/use-permissions';
import { useBranches } from '@/hooks/use-branches';
import { VendorDialog } from './components/vendor-dialog';
import type { Vendor } from '@medicore/shared-types';

type DialogMode = 'create' | 'edit' | null;

export default function VendorsPage() {
  const router = useRouter();
  // Payable balances as they stood at the end of this day (empty: today).
  const [asOf, setAsOf] = useState('');
  const [search, setSearch] = useState('');
  const { vendors, isLoading, error, setStatus } = useVendors(undefined, undefined, asOf || undefined);
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return vendors;
    return vendors.filter((v) =>
      [v.company, v.distributorType, v.contactName, v.contactPhone, v.address].some((x) => x && String(x).toLowerCase().includes(q)),
    );
  }, [vendors, search]);
  const shown = useShownRows(visible);
  // Ticked vendors: the report carries only these (none ticked means every vendor shown).
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const toggleTick = useCallback(
    (id: string) =>
      setTicked((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );
  const reportRows = ticked.size > 0 ? shown.rows.filter((v) => ticked.has(v.id)) : shown.rows;
  const boxes = [
    ['Vendors', String(shown.rows.length)],
    ['Total purchased', wholeAmount(shown.rows.reduce((n, v) => n + (v.totalPurchased ?? 0), 0))],
    ['Paid', wholeAmount(shown.rows.reduce((n, v) => n + (v.totalPaid ?? 0), 0))],
    ['Payable', wholeAmount(shown.rows.reduce((n, v) => n + Math.max(v.outstandingBalance ?? 0, 0), 0))],
  ];
  const { has } = usePermissions();
  const { branches } = useBranches();
  const [dialogMode, setDialogMode] = useState<DialogMode>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selected = selectedId ? vendors.find((v) => v.id === selectedId) : undefined;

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

  const columns = useMemo<ColumnDef<Vendor>[]>(
    () => [
      {
        id: 'select',
        header: '',
        enableSorting: false,
        cell: ({ row }) => (
          <div onClick={(e) => e.stopPropagation()}>
            <Checkbox
              aria-label={`Include ${row.original.company} in the report`}
              checked={ticked.has(row.original.id)}
              onCheckedChange={() => toggleTick(row.original.id)}
            />
          </div>
        ),
      },
      { accessorKey: 'company', header: 'Company' },
      {
        id: 'branch',
        header: 'Branch',
        cell: ({ row }) => branches.find((b) => b.id === row.original.branchId)?.name ?? '—',
      },
      {
        accessorKey: 'distributorType',
        header: 'Type',
        cell: ({ getValue }) => (getValue() as string) || '—',
      },
      {
        id: 'contact',
        header: 'Contact',
        cell: ({ row }) => row.original.contactPhone || '—',
      },
      { id: 'address', header: 'Address', accessorFn: (v) => v.address ?? '', cell: ({ getValue }) => (getValue() as string) || '—' },
      {
        accessorKey: 'outstandingBalance',
        header: 'Payable',
        cell: ({ getValue }) => {
          const due = (getValue() as number | undefined) ?? 0;
          return due > 0.01 ? <Badge variant="warning">{wholeAmount(due)}</Badge> : wholeAmount(due);
        },
      },
      {
        accessorKey: 'isActive',
        header: 'Status',
        cell: ({ getValue }) => (
          <Badge variant={getValue() ? 'default' : 'secondary'}>{getValue() ? 'Active' : 'Inactive'}</Badge>
        ),
      },
      {
        id: 'toggle',
        header: 'Active',
        cell: ({ row }) => (
          <Switch
            checked={row.original.isActive}
            onCheckedChange={() => setStatus(row.original.id, !row.original.isActive)}
            disabled={!has('vendors:update')}
          />
        ),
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
              <DropdownMenuItem onClick={() => handleOpenEdit(row.original.id)} disabled={!has('vendors:update')}>
                Edit
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => router.push(`/accounting/vendor-ledger?view=ledger&party=${row.original.id}`)}
                disabled={!has('acc_vendor_ledger:read')}
              >
                View ledger
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [has, setStatus, router, branches, ticked, toggleTick],
  );

  return (
    <PageAccessGuard requires="vendors:read">
      <PageHeader
        report={<ReportButton
          title="Vendor Balances"
          subtitle={asOf ? `As of ${asOf.split('-').reverse().join('/')}` : undefined}
          totalColumns={['Payable']}
          rows={reportRows.map((v) => ({
            Company: v.company,
            Branch: branches.find((b) => b.id === v.branchId)?.name ?? '',
            Type: v.distributorType ?? '',
            Contact: [v.contactName, v.contactPhone].filter(Boolean).join(' · '),
            Address: v.address ?? '',
            Payable: wholeAmount(v.outstandingBalance ?? 0),
            Status: v.isActive ? 'Active' : 'Inactive',
          }))}
        />}
        title="Vendors"
        description="Distributors and suppliers you buy products from"
        actions={
          <Button onClick={handleOpenCreate} disabled={!has('vendors:create')}>
            <Plus className="mr-2 h-4 w-4" />
            New Vendor
          </Button>
        }
      />

      {error && (
        <Alert variant="destructive" className="mb-6">
          <AlertCircle className="h-4 w-4" />
          <span>Failed to load vendors</span>
        </Alert>
      )}

      {isLoading ? (
        <div className="flex h-96 items-center justify-center">
          <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
        </div>
      ) : vendors.length === 0 ? (
        <EmptyState icon={Truck} title="No vendors yet" description="Add a vendor to start recording purchases" />
      ) : (
        <>
        <DataTable
          rowsPerPageInline
          hideClearFilters
          belowFilters={
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
              {boxes.map(([label, value]) => (
                <div key={label} className="rounded-md border p-3">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
                  <p className="text-lg font-semibold">{value}</p>
                </div>
              ))}
            </div>
          }
          toolbar={
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={search === '' && !asOf}
                onClick={() => {
                  setSearch('');
                  setAsOf('');
                }}
              >
                Clear filters
              </Button>
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground">Payable as of</span>
                <Input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="w-40" aria-label="Payable as of date" />
              </div>
            </div>
          }
          search={{ value: search, onChange: setSearch }}
          defaultHiddenColumns={['address']}
          onFilteredRowsChange={shown.onFilteredRowsChange}
          columns={columns}
          data={visible}
          searchPlaceholder="Search vendors..."
          onRowClick={(row) => has('vendors:update') && handleOpenEdit(row.id)}
        />
        </>
      )}

      <VendorDialog
        open={dialogMode !== null}
        mode={dialogMode as Exclude<DialogMode, null>}
        vendor={selected}
        onOpenChange={(open) => !open && handleCloseDialog()}
      />
    </PageAccessGuard>
  );
}
