'use client';

import { wholeAmount } from '@/lib/whole-amount';
import { useCallback, useMemo, useState } from 'react';
import { AlertCircle, MoreHorizontal, Plus, Trash2, Users } from 'lucide-react';
import { ReportButton } from '@/components/layout/report-button';
import { useShownRows } from '@/hooks/use-shown-rows';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState } from '@/components/layout/empty-state';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  DataTable,
  Input,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  toast,
  type ColumnDef,
} from '@medicore/ui';
import { useCustomers } from '@/hooks/use-customers';
import { useLocations } from '@/hooks/use-locations';
import { useBranches } from '@/hooks/use-branches';
import { useRouter } from 'next/navigation';
import { usePermissions } from '@/hooks/use-permissions';
import { ApiError } from '@/lib/api-client';
import { MultiSelect } from '@/components/ssr/multi-select';
import { CustomerDialog } from './components/customer-dialog';
import type { Customer } from '@medicore/shared-types';

type DialogMode = 'create' | 'edit' | null;

export default function CustomersPage() {
  // Balances as they stood at the end of this day (empty: today).
  const [asOf, setAsOf] = useState('');
  const [search, setSearch] = useState('');
  const { customers, isLoading, error, delete: deleteCustomer, isDeleting } = useCustomers(undefined, undefined, asOf || undefined);
  const router = useRouter();
  const { has } = usePermissions();
  const [dialogMode, setDialogMode] = useState<DialogMode>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const locations = useLocations();
  const { branches } = useBranches();
  const [cities, setCities] = useState<string[]>([]);
  const [territories, setTerritories] = useState<string[]>([]);

  const distinct = (pick: (c: Customer) => string | undefined) =>
    [...new Set(customers.map((c) => pick(c)?.trim()).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));
  // The shared lists (active ones), plus any spelling a customer still has that is not in them.
  const merged = (listed: string[], used: string[]) =>
    [...new Set([...listed, ...used])].sort((a, b) => a.localeCompare(b)).map((v) => ({ value: v, label: v }));
  const cityOptions = useMemo(
    () => merged(locations.cities.filter((c) => c.isActive).map((c) => c.name), distinct((c) => c.city)),
    [customers, locations.cities], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const territoryOptions = useMemo(
    () => merged(locations.territories.filter((t) => t.isActive).map((t) => t.name), distinct((c) => c.territory)),
    [customers, locations.territories], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter(
      (c) =>
        (cities.length === 0 || cities.includes(c.city?.trim() ?? '')) &&
        (territories.length === 0 || territories.includes(c.territory?.trim() ?? '')) &&
        (!q ||
          [c.name, c.code, c.phone, c.address, c.city, c.territory, c.customerNumber]
            .some((v) => v !== undefined && v !== null && String(v).toLowerCase().includes(q))),
    );
  }, [customers, cities, territories, search]);
  const shown = useShownRows(visible);
  // Ticked customers: the report carries only these (none ticked means every customer shown).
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
  const reportRows = ticked.size > 0 ? shown.rows.filter((c) => ticked.has(c.id)) : shown.rows;
  const boxes = [
    ['Customers', String(shown.rows.length)],
    ['Total sold', wholeAmount(shown.rows.reduce((n, c) => n + (c.totalSold ?? 0), 0))],
    ['Received', wholeAmount(shown.rows.reduce((n, c) => n + (c.totalReceived ?? 0), 0))],
    ['Receivable', wholeAmount(shown.rows.reduce((n, c) => n + Math.max(c.outstandingBalance ?? 0, 0), 0))],
  ];

  const selected = selectedId ? customers.find((c) => c.id === selectedId) : undefined;

  const handleOpenCreate = () => {
    setSelectedId(null);
    setDialogMode('create');
  };

  const handleOpenEdit = (id: string) => {
    setSelectedId(id);
    setDialogMode('edit');
  };

  const handleDelete = useCallback(async (id: string) => {
    if (confirm('Delete this customer?')) {
      try {
        await deleteCustomer(id);
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          toast.error(err.message);
        }
      }
    }
  }, [deleteCustomer]);

  const columns = useMemo<ColumnDef<Customer>[]>(
    () => [
      {
        id: 'select',
        header: '',
        enableSorting: false,
        cell: ({ row }) => (
          <div onClick={(e) => e.stopPropagation()}>
            <Checkbox
              aria-label={`Include ${row.original.name} in the report`}
              checked={ticked.has(row.original.id)}
              onCheckedChange={() => toggleTick(row.original.id)}
            />
          </div>
        ),
      },
      { id: 'customerNumber', header: 'ID', accessorFn: (c) => c.customerNumber ?? 0, cell: ({ getValue }) => (getValue() as number) || '—' },
      { accessorKey: 'name', header: 'Name' },
      { id: 'branch', header: 'Branch', accessorFn: (c) => branches.find((b) => b.id === c.branchId)?.name ?? '', cell: ({ getValue }) => (getValue() as string) || '—' },
      { id: 'code', header: 'Code', accessorFn: (c) => c.code ?? '', cell: ({ getValue }) => (getValue() as string) || '—' },
      {
        id: 'contact',
        header: 'Contact',
        cell: ({ row }) => row.original.phone || '—',
      },
      { id: 'address', header: 'Address', accessorFn: (c) => c.address ?? '', cell: ({ getValue }) => (getValue() as string) || '—' },
      { id: 'territory', header: 'Territory', accessorFn: (c) => c.territory ?? '', cell: ({ getValue }) => (getValue() as string) || '—' },
      { id: 'city', header: 'City', accessorFn: (c) => c.city ?? '', cell: ({ getValue }) => (getValue() as string) || '—' },
      {
        accessorKey: 'outstandingBalance',
        header: 'Outstanding',
        cell: ({ getValue }) => {
          const due = (getValue() as number | undefined) ?? 0;
          return due > 0.01 ? <Badge variant="warning">{wholeAmount(due)}</Badge> : wholeAmount(due);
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
              <DropdownMenuItem onClick={() => handleOpenEdit(row.original.id)} disabled={!has('customers:update') || row.original.isWalkIn}>
                Edit
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => router.push(`/accounting/customer-ledger?view=ledger&party=${row.original.id}`)}
                disabled={!has('acc_customer_ledger:read')}
              >
                View ledger
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => handleDelete(row.original.id)}
                disabled={!has('customers:delete') || isDeleting || row.original.isWalkIn}
                className="text-destructive"
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [has, isDeleting, handleDelete, branches, ticked, toggleTick],
  );

  return (
    <PageAccessGuard requires="customers:read">
      <PageHeader
        report={<ReportButton
          title="Customer Balances"
          subtitle={asOf ? `As of ${asOf.split('-').reverse().join('/')}` : undefined}
          info={[`City: ${cities.length ? cities.join(', ') : 'All'}`, `Territory: ${territories.length ? territories.join(', ') : 'All'}`]}
          totalColumns={['Balance']}
          groupBy={['City', 'Territory']}
          rows={reportRows.map((c) => ({
            'A/C Code': c.code ?? c.customerNumber ?? '',
            Description: c.name,
            Address: c.address ?? '',
            Phone: c.phone ?? '',
            'Last Sale': c.lastSaleNumber ?? '',
            Balance: wholeAmount(c.outstandingBalance ?? 0),
            City: c.city ?? '',
            Territory: c.territory ?? '',
          }))}
        />}
        title="Customers"
        description="Customer records and outstanding balances"
        actions={
          <Button onClick={handleOpenCreate} disabled={!has('customers:create')}>
            <Plus className="mr-2 h-4 w-4" />
            New Customer
          </Button>
        }
      />

      {error && (
        <Alert variant="destructive" className="mb-6">
          <AlertCircle className="h-4 w-4" />
          <span>Failed to load customers</span>
        </Alert>
      )}

      {isLoading ? (
        <div className="flex h-96 items-center justify-center">
          <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
        </div>
      ) : customers.length === 0 ? (
        <EmptyState icon={Users} title="No customers yet" description="Add a customer to start recording sales" />
      ) : (
        <>
        <DataTable
          rowsPerPageInline
          hideClearFilters
          search={{ value: search, onChange: setSearch }}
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
          defaultHiddenColumns={['code']}
          onFilteredRowsChange={shown.onFilteredRowsChange}
          columns={columns}
          data={visible}
          toolbar={
            <div className="flex flex-wrap gap-2">
              <MultiSelect label="City" allLabel="All cities" options={cityOptions} value={cities} onChange={setCities} />
              <MultiSelect label="Territory" allLabel="All territories" options={territoryOptions} value={territories} onChange={setTerritories} />
              <Button
                variant="outline"
                size="sm"
                disabled={search === '' && cities.length === 0 && territories.length === 0 && !asOf}
                onClick={() => {
                  setSearch('');
                  setCities([]);
                  setTerritories([]);
                  setAsOf('');
                }}
              >
                Clear filters
              </Button>
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground">Balance as of</span>
                <Input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="w-40" aria-label="Balance as of date" />
              </div>
            </div>
          }
          filtersActive={cities.length > 0 || territories.length > 0 || !!asOf}
          onClearFilters={() => {
            setCities([]);
            setTerritories([]);
            setAsOf('');
          }}
          searchPlaceholder="Search customers..."
          onRowClick={(row) => has('customers:update') && !row.isWalkIn && handleOpenEdit(row.id)}
        />
        </>
      )}

      {dialogMode && (
        <CustomerDialog
          key={selectedId ?? 'new'}
          open={dialogMode !== null}
          mode={dialogMode}
          customer={selected}
          onOpenChange={(open) => {
            if (!open) {
              setDialogMode(null);
              setSelectedId(null);
            }
          }}
        />
      )}
    </PageAccessGuard>
  );
}
