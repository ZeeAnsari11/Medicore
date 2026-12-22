'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import { Plus, AlertCircle, Copy, Check } from 'lucide-react';
import { ReportButton } from '@/components/layout/report-button';
import { useShownRows } from '@/hooks/use-shown-rows';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState } from '@/components/layout/empty-state';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import { Button, Alert, Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, Input } from '@medicore/ui';
import { useUsers } from '@/hooks/use-users';
import { usePermissions } from '@/hooks/use-permissions';
import { UsersTable } from './components/users-table';
import { useHiddenColumns } from '@/hooks/use-hidden-columns';

const UserDialog = dynamic(() => import('./components/user-dialog').then((m) => m.UserDialog));

type DialogMode = 'create' | 'edit' | null;

// Table headings that the report names differently, so hiding the column drops it from the report too.
const REPORT_COLUMN_ALIASES: Record<string, string> = { 'Assigned Role': 'Role' };

export default function UsersPage() {
  const { users, isLoading, error } = useUsers();
  const shown = useShownRows(users);
  const reportColumns = useHiddenColumns(REPORT_COLUMN_ALIASES);
  const { has } = usePermissions();
  const [dialogMode, setDialogMode] = useState<DialogMode>(null);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [tempPassword, setTempPassword] = useState<string | null>(null);
  const [showPasswordDialog, setShowPasswordDialog] = useState(false);
  const [passwordCopied, setPasswordCopied] = useState(false);

  const selectedUser = selectedUserId ? users.find((u) => u.id === selectedUserId) : undefined;

  const handleOpenCreate = () => {
    setSelectedUserId(null);
    setTempPassword(null);
    setDialogMode('create');
  };

  const handleOpenEdit = (id: string) => {
    setSelectedUserId(id);
    setDialogMode('edit');
  };

  const handleCloseDialog = () => {
    setDialogMode(null);
    setSelectedUserId(null);
  };

  const handleUserCreated = (password: string) => {
    setTempPassword(password);
    setShowPasswordDialog(true);
    setDialogMode(null);
  };

  const copyPassword = () => {
    if (tempPassword) {
      navigator.clipboard.writeText(tempPassword);
      setPasswordCopied(true);
      setTimeout(() => setPasswordCopied(false), 2000);
    }
  };

  return (
    <PageAccessGuard requires="users:read">
      <PageHeader
        report={<ReportButton
          hiddenColumns={reportColumns.hiddenColumns}
          title="Users"
          rows={shown.rows.map((u) => ({
            Name: u.fullName,
            Username: u.username,
            Phone: u.phone ?? '',
            Role: u.role?.name ?? u.tenantRole,
            Territory: u.territory,
            City: u.city,
            Status: u.status,
          }))}
        />}
        title="Users"
        description="Manage users and assign roles"
        actions={
          <Button onClick={handleOpenCreate} disabled={!has('users:create')}>
            <Plus className="mr-2 h-4 w-4" />
            New User
          </Button>
        }
      />

      {error && (
        <Alert variant="destructive" className="mb-6">
          <AlertCircle className="h-4 w-4" />
          <span>Failed to load users</span>
        </Alert>
      )}

      {isLoading ? (
        <div className="flex h-96 items-center justify-center">
          <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
        </div>
      ) : users.length === 0 ? (
        <EmptyState
          icon={AlertCircle}
          title="No users yet"
          description="Create your first user to get started"
        />
      ) : (
        <UsersTable onHiddenColumnsChange={reportColumns.onHiddenColumnsChange} users={users} onEdit={handleOpenEdit} onFilteredRowsChange={shown.onFilteredRowsChange} />
      )}

      <UserDialog
        open={dialogMode !== null}
        mode={dialogMode as Exclude<DialogMode, null>}
        user={selectedUser}
        onOpenChange={(open) => !open && handleCloseDialog()}
        onUserCreated={handleUserCreated}
      />

      {/* Temporary Password Dialog */}
      <Dialog open={showPasswordDialog} onOpenChange={setShowPasswordDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>User Created Successfully</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Share this temporary password with the user. It can only be displayed once.
            </p>
            <div className="flex gap-2">
              <Input
                readOnly
                value={tempPassword || ''}
                className="font-mono text-sm"
              />
              <Button
                size="sm"
                variant="outline"
                onClick={copyPassword}
              >
                {passwordCopied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              </Button>
            </div>
          </div>
          <DialogFooter>
            <Button onClick={() => setShowPasswordDialog(false)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageAccessGuard>
  );
}
