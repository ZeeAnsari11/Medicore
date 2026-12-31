'use client';

import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@medicore/ui';
import { usePlatformTenants } from '@/hooks/use-platform-tenants';
import { TenantStatus, Tenant } from '@medicore/shared-types';

interface TenantsTableProps {
  tenants: Tenant[];
  isLoading?: boolean;
  onEdit: (id: string) => void;
}

const statusColors: Record<TenantStatus, 'default' | 'secondary' | 'destructive' | 'outline' | 'success' | 'warning'> = {
  [TenantStatus.ACTIVE]: 'success',
  [TenantStatus.SUSPENDED]: 'destructive',
  [TenantStatus.TRIAL]: 'warning',
};

export function TenantsTable({ tenants, isLoading, onEdit }: TenantsTableProps) {
  const { setStatus, reactivate, impersonate, remove, isRemoving } = usePlatformTenants();
  const [toDelete, setToDelete] = useState<Tenant | null>(null);
  const [confirmSlug, setConfirmSlug] = useState('');

  const handleDelete = async () => {
    if (!toDelete) return;
    try {
      await remove(toDelete.id);
      setToDelete(null);
    } catch {
      // the hook shows the error
    }
  };

  // On means usable (ACTIVE or TRIAL); off suspends, which blocks login, impersonation and live sessions.
  const handleToggleActive = async (tenant: Tenant) => {
    if (tenant.status === TenantStatus.SUSPENDED) await reactivate(tenant.id);
    else await setStatus(tenant.id, TenantStatus.SUSPENDED);
  };

  const handleLogin = async (tenant: Tenant) => {
    // Open the tab synchronously (inside the click) so popup blockers allow it, then point it at the token hand-off.
    const tab = window.open('about:blank', '_blank');
    try {
      const { accessToken } = await impersonate(tenant.id);
      if (tab) tab.location.href = `/impersonate#token=${encodeURIComponent(accessToken)}`;
    } catch {
      tab?.close();
    }
  };

  if (isLoading) {
    return <div className="text-center py-12 text-muted-foreground">Loading tenants...</div>;
  }

  if (!tenants.length) {
    return <div className="text-center py-12 text-muted-foreground">No tenants created yet</div>;
  }

  return (
    <div className="rounded-lg border border-border overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Slug</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="w-20">Active</TableHead>
            <TableHead>Created</TableHead>
            <TableHead className="w-48" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {tenants.map((tenant) => (
            <TableRow
              key={tenant.id}
              className="cursor-pointer"
              onClick={() => onEdit(tenant.id)}
            >
              <TableCell className="font-medium">{tenant.name}</TableCell>
              <TableCell className="text-sm text-muted-foreground">{tenant.slug}</TableCell>
              <TableCell>
                <Badge variant={statusColors[tenant.status]}>{tenant.status}</Badge>
              </TableCell>
              <TableCell onClick={(event) => event.stopPropagation()}>
                <Switch
                  checked={tenant.status !== TenantStatus.SUSPENDED}
                  onCheckedChange={() => handleToggleActive(tenant)}
                />
              </TableCell>
              <TableCell className="text-sm text-muted-foreground">
                {new Date(tenant.createdAt).toLocaleDateString()}
              </TableCell>
              <TableCell className="whitespace-nowrap" onClick={(event) => event.stopPropagation()}>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={tenant.status === TenantStatus.SUSPENDED}
                  onClick={() => handleLogin(tenant)}
                >
                  Login
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="ml-2 text-destructive"
                  aria-label={`Delete ${tenant.name}`}
                  onClick={() => {
                    setConfirmSlug('');
                    setToDelete(tenant);
                  }}
                >
                  <Trash2 />
                  Delete
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <Dialog open={!!toDelete} onOpenChange={(open) => !open && !isRemoving && setToDelete(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete {toDelete?.name}?</DialogTitle>
            <DialogDescription>
              This permanently removes the tenant and all of its data from the database: branches, users, products, stock, sales,
              purchases, accounting and everything else. It cannot be undone.
              {toDelete?.slug === 'platform' && ' This is the platform tenant: it also removes the platform admin account, and you will be logged out.'}{' '}
              Type{' '}
              <span className="font-semibold text-foreground">{toDelete?.slug}</span> to confirm.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={confirmSlug}
            onChange={(e) => setConfirmSlug(e.target.value)}
            placeholder={toDelete?.slug}
            aria-label="Type the tenant slug to confirm"
            autoFocus
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setToDelete(null)} disabled={isRemoving}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={isRemoving || confirmSlug.trim() !== toDelete?.slug}>
              {isRemoving ? 'Deleting...' : 'Delete permanently'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
