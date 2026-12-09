'use client';

import { Suspense, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FilterPanel,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@medicore/ui';
import Link from 'next/link';
import { PageHeader } from '@/components/layout/page-header';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import { BranchFilter } from '@/components/branch-filter';
import { useBranchFilter } from '@/hooks/use-branch-filter';
import { usePermissions } from '@/hooks/use-permissions';
import { useUrlState } from '@/hooks/use-url-state';
import { useCancelChallan, useDeliveryChallans } from '@/hooks/use-delivery-challans';
import { wholeAmount } from '@/lib/whole-amount';
import type { DeliveryChallan, DeliveryChallanStatus } from '@medicore/shared-types';

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi' });

const STATUS_LABEL: Record<DeliveryChallanStatus, string> = { OPEN: 'Open', INVOICED: 'Invoiced', CANCELLED: 'Cancelled' };
const STATUS_VARIANT = { OPEN: 'warning', INVOICED: 'success', CANCELLED: 'secondary' } as const;

export default function DeliveryChallansPage() {
  return (
    <PageAccessGuard requires="delivery_challan:read">
      <Suspense fallback={null}>
        <DeliveryChallansContent />
      </Suspense>
    </PageAccessGuard>
  );
}

function DeliveryChallansContent() {
  const url = useUrlState();
  const { has } = usePermissions();
  const branchFilter = useBranchFilter(url.get('branch'));
  const status = (url.get('status') || 'OPEN') as DeliveryChallanStatus | 'ALL';
  const search = url.get('search') || '';
  const { challans, isLoading, error } = useDeliveryChallans(branchFilter.branchId, status, search);
  const cancel = useCancelChallan();
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = challans.find((c) => c.id === openId) ?? null;

  return (
    <div>
      <PageHeader
        title="Delivery Challan"
        description="Goods handed to customers before a sale is placed. They go into the customer's next sale."
        actions={
          has('sales:create') && (
            <Button asChild>
              <Link href="/sales/new">New Sale</Link>
            </Button>
          )
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Input className="min-w-0 flex-1 sm:max-w-xs sm:flex-none" placeholder="Search challan number..." value={search} onChange={(e) => url.set({ search: e.target.value || null })} />
        <FilterPanel activeCount={status !== 'OPEN' ? 1 : 0}>
          <Select value={status} onValueChange={(v) => url.set({ status: v === 'OPEN' ? null : v })}>
            <SelectTrigger className="w-44" aria-label="Status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="OPEN">Open</SelectItem>
              <SelectItem value="INVOICED">Invoiced</SelectItem>
              <SelectItem value="CANCELLED">Cancelled</SelectItem>
              <SelectItem value="ALL">All</SelectItem>
            </SelectContent>
          </Select>
          <BranchFilter filter={branchFilter} />
        </FilterPanel>
      </div>

      {error && <Alert variant="destructive" className="mb-4">{error.message}</Alert>}

      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Challan #</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Order Booker</TableHead>
              <TableHead className="text-right">Items</TableHead>
              <TableHead className="text-right">Qty</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {!isLoading && !error && challans.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                  No delivery challans.
                </TableCell>
              </TableRow>
            )}
            {challans.map((c) => (
              <TableRow key={c.id} className="cursor-pointer" onClick={() => setOpenId(c.id)}>
                <TableCell className="font-medium text-primary">{c.challanNumber}</TableCell>
                <TableCell className="whitespace-nowrap">{fmtDate(c.challanDate)}</TableCell>
                <TableCell>{c.customerName ?? '—'}</TableCell>
                <TableCell>{c.orderBookerName}</TableCell>
                <TableCell className="text-right">{c.items.length}</TableCell>
                <TableCell className="text-right">{c.items.reduce((n, i) => n + i.quantity + (i.bonusQuantity ?? 0), 0)}</TableCell>
                <TableCell>
                  <Badge variant={STATUS_VARIANT[c.status]}>{STATUS_LABEL[c.status]}</Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <ChallanDialog
        challan={opened}
        canCancel={has('delivery_challan:cancel')}
        cancelling={cancel.isPending}
        onClose={() => setOpenId(null)}
        onCancel={(id) => cancel.mutate(id, { onSuccess: () => setOpenId(null) })}
      />
    </div>
  );
}

function ChallanDialog({
  challan,
  canCancel,
  cancelling,
  onClose,
  onCancel,
}: {
  challan: DeliveryChallan | null;
  canCancel: boolean;
  cancelling: boolean;
  onClose: () => void;
  onCancel: (id: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <Dialog
      open={!!challan}
      onOpenChange={(open) => {
        if (!open) {
          setConfirming(false);
          onClose();
        }
      }}
    >
      <DialogContent className="max-w-3xl">
        {challan && (
          <>
            <DialogHeader>
              <DialogTitle>Delivery challan {challan.challanNumber}</DialogTitle>
              <DialogDescription>
                {challan.customerName ?? 'Customer'} · {fmtDate(challan.challanDate)} · {challan.orderBookerName} · {STATUS_LABEL[challan.status]}
              </DialogDescription>
            </DialogHeader>
            <div className="max-h-[50vh] overflow-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead>Batch #</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">Bonus</TableHead>
                    <TableHead className="text-right">Unit price</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {challan.items.map((item, i) => (
                    <TableRow key={`${item.productId}-${i}`}>
                      <TableCell className="font-medium">{item.productName}</TableCell>
                      <TableCell>{[...item.batchAllocations, ...(item.bonusAllocations ?? [])].map((a) => a.batchNumber).filter((b, n, all) => all.indexOf(b) === n).join(', ')}</TableCell>
                      <TableCell className="text-right">{item.quantity}</TableCell>
                      <TableCell className="text-right">{item.bonusQuantity || ''}</TableCell>
                      <TableCell className="text-right">{wholeAmount(item.unitPrice)}</TableCell>
                      <TableCell className="text-right">{wholeAmount(item.lineTotal)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <p className="text-xs text-muted-foreground">Nothing is charged for a challan: it is not on the customer&apos;s ledger.</p>
            {challan.notes && <p className="text-sm">Notes: {challan.notes}</p>}
            <DialogFooter>
              {challan.status === 'OPEN' && canCancel && !confirming && (
                <Button variant="outline" onClick={() => setConfirming(true)}>
                  Cancel challan
                </Button>
              )}
              {confirming && (
                <>
                  <span className="mr-auto text-sm text-muted-foreground">The stock goes back. Cancel this challan?</span>
                  <Button variant="outline" disabled={cancelling} onClick={() => setConfirming(false)}>
                    No
                  </Button>
                  <Button variant="destructive" disabled={cancelling} onClick={() => onCancel(challan.id)}>
                    {cancelling ? 'Cancelling...' : 'Yes, cancel'}
                  </Button>
                </>
              )}
              {!confirming && <Button onClick={onClose}>Close</Button>}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
