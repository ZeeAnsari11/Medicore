'use client';

import { useMemo, useState } from 'react';
import { AlertCircle, KeyRound } from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@medicore/ui';
import type { BranchLicenseWithDetails, LicenseState } from '@medicore/shared-types';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState } from '@/components/layout/empty-state';
import { usePlatformLicenses } from '@/hooks/use-platform-licenses';
import { moneyAmount } from '@/lib/whole-amount';

const stateVariant: Record<LicenseState, 'success' | 'warning' | 'destructive' | 'secondary'> = {
  ACTIVE: 'success',
  GRACE: 'warning',
  EXPIRED: 'destructive',
  SUSPENDED: 'secondary',
};
const stateLabel: Record<LicenseState, string> = { ACTIVE: 'Active', GRACE: 'Grace period', EXPIRED: 'Expired', SUSPENDED: 'Suspended' };
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

export default function PlatformLicensesPage() {
  const { licenses, isLoading, error, update, renew, isUpdating, isRenewing } = usePlatformLicenses();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<BranchLicenseWithDetails | null>(null);
  const [renewing, setRenewing] = useState<BranchLicenseWithDetails | null>(null);
  const shown = useMemo(() => {
    const t = search.trim().toLowerCase();
    return licenses.filter((l) => !t || `${l.tenantName} ${l.branchName} ${l.branchCode}`.toLowerCase().includes(t));
  }, [licenses, search]);

  return (
    <>
      <PageHeader title="Licenses" description="Monthly license of every branch: price, validity, renewal and suspension" />
      {error && (
        <Alert variant="destructive" className="mb-6">
          <AlertCircle className="h-4 w-4" />
          <span>Failed to load licenses</span>
        </Alert>
      )}
      <Input className="mb-4 max-w-sm" placeholder="Search tenant or branch..." value={search} onChange={(e) => setSearch(e.target.value)} />
      {isLoading ? (
        <div className="flex h-96 items-center justify-center">
          <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
        </div>
      ) : shown.length === 0 ? (
        <EmptyState icon={KeyRound} title="No branches" description="Branches appear here with their license once a tenant has created them" />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tenant</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Valid until</TableHead>
                <TableHead className="text-right">Monthly price</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((l) => (
                <TableRow key={l.branchId}>
                  <TableCell className="font-medium">{l.tenantName}</TableCell>
                  <TableCell>{l.branchName} <span className="text-muted-foreground">({l.branchCode})</span></TableCell>
                  <TableCell>
                    <Badge variant={stateVariant[l.state]}>{stateLabel[l.state]}</Badge>
                    {l.state === 'GRACE' && <span className="ml-2 text-xs text-muted-foreground">blocked {day(l.blockedAt)}</span>}
                  </TableCell>
                  <TableCell>
                    {day(l.validUntil)}
                    <span className="ml-2 text-xs text-muted-foreground">{l.daysLeft >= 0 ? `${l.daysLeft} days left` : `${-l.daysLeft} days ago`}</span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">Rs. {moneyAmount(l.monthlyPrice)}</TableCell>
                  <TableCell className="space-x-2 text-right">
                    <Button size="sm" onClick={() => setRenewing(l)}>Renew</Button>
                    <Button size="sm" variant="outline" onClick={() => setEditing(l)}>Edit</Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {editing && (
        <EditDialog
          key={editing.branchId}
          license={editing}
          busy={isUpdating}
          onClose={() => setEditing(null)}
          onSave={async (dto) => {
            await update(editing.branchId, dto);
            setEditing(null);
          }}
        />
      )}
      {renewing && (
        <RenewDialog
          key={renewing.branchId}
          license={renewing}
          busy={isRenewing}
          onClose={() => setRenewing(null)}
          onRenew={async (dto) => {
            await renew(renewing.branchId, dto);
            setRenewing(null);
          }}
        />
      )}
    </>
  );
}

function EditDialog({ license, busy, onClose, onSave }: { license: BranchLicenseWithDetails; busy: boolean; onClose: () => void; onSave: (dto: { monthlyPrice: number; graceDays: number; isSuspended: boolean; notes: string; validUntil: string }) => Promise<void> }) {
  const [price, setPrice] = useState(String(license.monthlyPrice));
  const [grace, setGrace] = useState(String(license.graceDays));
  const [suspended, setSuspended] = useState(license.isSuspended);
  const [notes, setNotes] = useState(license.notes ?? '');
  const [validUntil, setValidUntil] = useState(license.validUntil.slice(0, 10));
  const priceNum = Number(price);
  const invalid = price === '' || Number.isNaN(priceNum) || priceNum < 0 || grace === '' || Number(grace) < 0 || Number(grace) > 90 || !validUntil;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{license.tenantName} · {license.branchName}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="price">Monthly price (Rs.)</Label>
            <Input id="price" type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
            <p className="text-xs text-muted-foreground">Any amount, set per branch. Used as the default for each renewal.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="valid">Valid until</Label>
            <Input id="valid" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="grace">Grace days after the end date</Label>
            <Input id="grace" type="number" min={0} max={90} value={grace} onChange={(e) => setGrace(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={suspended} onCheckedChange={setSuspended} aria-label="Suspended" />
            Suspended (blocks the branch now, whatever the date)
          </label>
          <div className="space-y-1.5">
            <Label htmlFor="notes">Notes</Label>
            <Input id="notes" value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
          </div>
          {license.payments.length > 0 && (
            <div className="space-y-1">
              <p className="text-sm font-medium">Payments</p>
              <ul className="max-h-40 space-y-1 overflow-y-auto text-xs text-muted-foreground">
                {license.payments.map((p) => (
                  <li key={p.paidAt}>
                    {day(p.paidAt)} · Rs. {moneyAmount(p.amount)} · {p.months} month{p.months === 1 ? '' : 's'} → {day(p.validUntil)}
                    {p.method ? ` · ${p.method}` : ''}{p.reference ? ` · ${p.reference}` : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={busy || invalid} onClick={() => onSave({ monthlyPrice: priceNum, graceDays: Number(grace), isSuspended: suspended, notes, validUntil })}>
            {busy ? 'Saving...' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RenewDialog({ license, busy, onClose, onRenew }: { license: BranchLicenseWithDetails; busy: boolean; onClose: () => void; onRenew: (dto: { months: number; amount: number; method?: string; reference?: string }) => Promise<void> }) {
  const [months, setMonths] = useState('1');
  const [amount, setAmount] = useState(String(license.monthlyPrice));
  const [method, setMethod] = useState('');
  const [reference, setReference] = useState('');
  const m = Number(months);
  const a = Number(amount);
  const invalid = !Number.isInteger(m) || m < 1 || m > 36 || amount === '' || Number.isNaN(a) || a < 0;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Renew · {license.tenantName} · {license.branchName}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="months">Months</Label>
            <Input id="months" type="number" min={1} max={36} value={months} onChange={(e) => { setMonths(e.target.value); setAmount(String(license.monthlyPrice * (Number(e.target.value) || 0))); }} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="amount">Amount received (Rs.)</Label>
            <Input id="amount" type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="method">Method</Label>
            <Input id="method" placeholder="Cash, bank, JazzCash..." value={method} onChange={(e) => setMethod(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="reference">Reference</Label>
            <Input id="reference" placeholder="Transaction / receipt no." value={reference} onChange={(e) => setReference(e.target.value)} />
          </div>
          <p className="text-xs text-muted-foreground">
            Extends from {day(license.validUntil)} {license.daysLeft < 0 && '(already past, so it counts from today)'}. A suspended branch is re-enabled.
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={busy || invalid} onClick={() => onRenew({ months: m, amount: a, method: method.trim() || undefined, reference: reference.trim() || undefined })}>
            {busy ? 'Renewing...' : 'Renew'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
