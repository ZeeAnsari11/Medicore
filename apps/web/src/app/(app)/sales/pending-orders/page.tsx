'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Pencil } from 'lucide-react';
import { Alert, Button, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@medicore/ui';
import { PageHeader } from '@/components/layout/page-header';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import { useBranchFilter } from '@/hooks/use-branch-filter';
import { useMyPendingOrders } from '@/hooks/use-sales';
import { wholeAmount } from '@/lib/whole-amount';

/**
 * The caller's own orders still waiting in Process Orders. A placed order leaves the booker's Sales list, so this is
 * where they open it again to add items or change lines; Process Orders shows the edited order.
 */
const ALL = '__all__';

export default function PendingOrdersPage() {
  const router = useRouter();
  const branchFilter = useBranchFilter();
  const { orders: all, isLoading, error } = useMyPendingOrders(branchFilter.branchId);
  const [search, setSearch] = useState('');
  const [booker, setBooker] = useState(ALL);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const bookers = useMemo(() => [...new Set(all.map((o) => o.orderBookerName).filter(Boolean) as string[])].sort(), [all]);
  const orders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter((o) => {
      // Calendar day in Pakistan time (UTC+5), as Process Orders groups them.
      const day = new Date(new Date(o.placedAt).getTime() + 5 * 3600_000).toISOString().slice(0, 10);
      return (
        (!q || o.orderNumber.toLowerCase().includes(q) || (o.customerName ?? '').toLowerCase().includes(q)) &&
        (booker === ALL || o.orderBookerName === booker) &&
        (!from || day >= from) &&
        (!to || day <= to)
      );
    });
  }, [all, search, booker, from, to]);
  const activeFilters = [search, booker !== ALL, from, to].filter(Boolean).length;

  return (
    <PageAccessGuard requires="pending_orders:read">
      <PageHeader title="Pending Orders" description="Orders waiting to be processed. Open one to add items or change it."
        activeFilterCount={activeFilters}
        filters={
          <>
            <Input className="w-56" placeholder="Search order # or customer" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search" />
            <Select value={booker} onValueChange={setBooker}>
              <SelectTrigger className="w-48" aria-label="Order Booker"><SelectValue placeholder="Order Booker" /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All Order Bookers</SelectItem>
                {bookers.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}
              </SelectContent>
            </Select>
            <Input type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
            <Input type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
          </>
        }
      />
      {error && <Alert variant="destructive" className="mb-4">Failed to load your pending orders</Alert>}
      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Order #</TableHead>
              <TableHead>Placed</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Order Booker</TableHead>
              <TableHead className="text-right">Items</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="w-24" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {orders.map((o) => (
              <TableRow key={o.id}>
                <TableCell className="font-medium">{o.orderNumber}</TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">
                  {new Date(o.placedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
                </TableCell>
                <TableCell>{o.customerName ?? '—'}</TableCell>
                <TableCell>{o.orderBookerName ?? '—'}</TableCell>
                <TableCell className="text-right">{o.itemCount}</TableCell>
                <TableCell className="text-right">{wholeAmount(o.grandTotal)}</TableCell>
                <TableCell className="text-right">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => router.push(`/sales/pending-orders/${o.id}${branchFilter.branchId ? `?branchId=${branchFilter.branchId}` : ''}`)}
                  >
                    <Pencil className="mr-1 size-3.5" /> Edit
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {!isLoading && orders.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="py-10 text-center text-muted-foreground">
                  {all.length > 0 ? 'No orders match the filters.' : 'No pending orders. An order waits here until it is processed.'}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </PageAccessGuard>
  );
}
