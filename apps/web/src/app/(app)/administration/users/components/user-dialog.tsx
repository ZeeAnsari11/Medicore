'use client';

import React from 'react';
import { useForm } from 'react-hook-form';
import { AlertCircle, Check, Copy } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  Button,
  Input,
  Label,
  Alert,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@medicore/ui';
import { useUsers } from '@/hooks/use-users';
import { useRoles } from '@/hooks/use-roles';
import { useBranches } from '@/hooks/use-branches';
import { useBranchField } from '@/hooks/use-branch-field';
import { apiFetch, ApiError } from '@/lib/api-client';
import { usePermissions } from '@/hooks/use-permissions';
import { TenantRole } from '@medicore/shared-types';
import type { User, UpdateUserRequest } from '@medicore/shared-types';

const RequiredMark = () => <span className="text-destructive">*</span>;

interface UserDialogProps {
  open: boolean;
  mode: 'create' | 'edit';
  user?: User;
  onOpenChange: (open: boolean) => void;
  onUserCreated?: (password: string) => void;
}

interface UserFormValues {
  username: string;
  phone?: string;
  city: string;
  address: string;
  fullName: string;
  password?: string;
  tenantRole: TenantRole;
  roleId?: string | null;
  branchId: string;
}

export function UserDialog({
  open,
  mode,
  user,
  onOpenChange,
  onUserCreated,
}: UserDialogProps) {
  const { create, update, isCreating, isUpdating, createError, updateError } = useUsers();
  const { roles } = useRoles();
  const { branches } = useBranches();
  // A new user starts in the main branch (an admin can pick another); a branch user's own branch is fixed.
  const branchField = useBranchField();
  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<UserFormValues>({
    defaultValues: {
      username: user?.username ?? '',
      phone: user?.phone ?? '',
      city: user?.city ?? '',
      address: user?.address ?? '',
      fullName: user?.fullName ?? '',
      tenantRole: user?.tenantRole ?? TenantRole.TENANT_USER,
      roleId: user?.roleId ?? null,
      branchId: user?.branchId ?? branchField.defaultBranchId,
    },
  });

  const currentRoleId = watch('roleId');
  const currentTenantRole = watch('tenantRole');
  const isAdminRole = currentTenantRole === TenantRole.TENANT_SUPER_ADMIN;

  React.useEffect(() => {
    if (open) {
      reset({
        username: user?.username ?? '',
        phone: user?.phone ?? '',
        city: user?.city ?? '',
        address: user?.address ?? '',
        fullName: user?.fullName ?? '',
        tenantRole: user?.tenantRole ?? TenantRole.TENANT_USER,
        roleId: user?.roleId ?? null,
        branchId: user?.branchId ?? branchField.defaultBranchId,
      });
    }
  }, [open, user, reset, branchField.defaultBranchId]);

  // The branch picker is a Select, not a native input, so its rule is registered by hand.
  React.useEffect(() => {
    register('branchId', { required: 'Branch is required' });
  }, [register]);

  // Clear roleId when tenant role changes to admin
  React.useEffect(() => {
    if (isAdminRole && currentRoleId) {
      setValue('roleId', null);
    }
  }, [isAdminRole, currentRoleId, setValue]);

  const onSubmit = async (values: UserFormValues) => {
    if (mode === 'create') {
      const result = await create({
        username: values.username,
        fullName: values.fullName,
        phone: values.phone || undefined,
        city: values.city.trim(),
        address: values.address.trim(),
        tenantRole: values.tenantRole,
        roleId: values.roleId || undefined,
        branchId: values.branchId,
        password: values.password?.trim() || undefined,
      });
      if (result && 'temporaryPassword' in result) {
        onUserCreated?.(result.temporaryPassword);
      }
    } else if (mode === 'edit' && user) {
      const dto: UpdateUserRequest = {};
      if (values.fullName !== user.fullName) dto.fullName = values.fullName;
      if ((values.phone ?? '') !== (user.phone ?? '')) dto.phone = values.phone ?? '';
      for (const name of ['city', 'address'] as const) {
        const next = values[name].trim();
        if (next !== user[name]) dto[name] = next;
      }
      if (values.tenantRole !== user.tenantRole) dto.tenantRole = values.tenantRole;
      if (values.roleId !== user.roleId) dto.roleId = values.roleId;
      if (values.branchId !== user.branchId) dto.branchId = values.branchId;

      await update(user.id, dto);
    }
    onOpenChange(false);
    reset();
  };

  const isLoading = isCreating || isUpdating;
  const error = createError || updateError;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {mode === 'create' ? 'Create User' : 'Edit User'}
          </DialogTitle>
        </DialogHeader>

        {error && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <span>{error instanceof ApiError ? error.message : 'An error occurred'}</span>
          </Alert>
        )}
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="branchId">
              Branch <RequiredMark />
            </Label>
            <Select
              value={watch('branchId')}
              onValueChange={(value) => setValue('branchId', value, { shouldValidate: true })}
              disabled={mode === 'create' && branchField.locked}
            >
              <SelectTrigger id="branchId" aria-invalid={!!errors.branchId}>
                <SelectValue placeholder={branches.length ? 'Select a branch...' : 'No branches yet: create one first'} />
              </SelectTrigger>
              <SelectContent>
                {branches
                  .filter((b) => b.isActive)
                  .map((branch) => (
                    <SelectItem key={branch.id} value={branch.id}>
                      {branch.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            {errors.branchId && <p className="text-xs text-destructive">{errors.branchId.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="username">
              Username <RequiredMark />
            </Label>
            <Input
              id="username"
              autoComplete="off"
              placeholder="e.g. ali.hamza"
              aria-invalid={!!errors.username}
              disabled={mode === 'edit'}
              {...register('username', {
                required: 'Username is required',
                minLength: { value: 3, message: 'Username must be at least 3 characters' },
                pattern: {
                  value: /^[a-zA-Z0-9._-]+$/,
                  message: 'Only letters, numbers, dots, dashes and underscores',
                },
              })}
            />
            {errors.username && <p className="text-xs text-destructive">{errors.username.message}</p>}
          </div>

          {mode === 'create' && (
            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                autoComplete="off"
                placeholder="Leave blank to generate one"
                aria-invalid={!!errors.password}
                {...register('password', {
                  validate: (value) => !value?.trim() || value.trim().length >= 6 || 'Password must be at least 6 characters',
                })}
              />
              {errors.password && <p className="text-xs text-destructive">{errors.password.message}</p>}
              <p className="text-xs text-muted-foreground">You will be shown it once after saving, to pass on to the user.</p>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="fullName">
              Full Name <RequiredMark />
            </Label>
            <Input
              id="fullName"
              placeholder="John Doe"
              aria-invalid={!!errors.fullName}
              {...register('fullName', { required: 'Full name is required', minLength: { value: 2, message: 'Name must be at least 2 characters' } })}
            />
            {errors.fullName && <p className="text-xs text-destructive">{errors.fullName.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="phone">Phone</Label>
            <Input id="phone" placeholder="Optional" {...register('phone')} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="city">
              City <RequiredMark />
            </Label>
            <Input
              id="city"
              placeholder="City"
              aria-invalid={!!errors.city}
              {...register('city', { validate: (value) => !!value?.trim() || 'City is required' })}
            />
            {errors.city && <p className="text-xs text-destructive">{errors.city.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="address">
              Address <RequiredMark />
            </Label>
            <Input
              id="address"
              placeholder="Street, area"
              aria-invalid={!!errors.address}
              {...register('address', { validate: (value) => !!value?.trim() || 'Address is required' })}
            />
            {errors.address && <p className="text-xs text-destructive">{errors.address.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="tenantRole">
              Tenant Role <RequiredMark />
            </Label>
            <Select
              value={watch('tenantRole')}
              onValueChange={(value) => setValue('tenantRole', value as TenantRole)}
            >
              <SelectTrigger id="tenantRole">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TenantRole.TENANT_SUPER_ADMIN}>Admin</SelectItem>
                <SelectItem value={TenantRole.TENANT_USER}>User</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="roleId" className={isAdminRole ? 'text-muted-foreground' : ''}>
              User Role {isAdminRole ? '(Not applicable for Admin)' : '(controls which menus this user can see)'}
            </Label>
            <div className={isAdminRole ? 'pointer-events-none opacity-50' : ''}>
              <Select
                value={currentRoleId || ''}
                onValueChange={(value) => {
                  if (!isAdminRole) {
                    setValue('roleId', value || null);
                  }
                }}
              >
                <SelectTrigger id="roleId" disabled={isAdminRole}>
                  <SelectValue placeholder={isAdminRole ? 'Admin has access to all menus' : 'Select a role...'} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">None</SelectItem>
                  {roles
                    .filter((r) => r.isActive)
                    .map((role) => (
                      <SelectItem key={role.id} value={role.id}>
                        {role.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </form>

        {mode === 'edit' && user && <ResetPasswordSection userId={user.id} />}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSubmit(onSubmit)} disabled={isLoading}>
            {isLoading ? 'Saving...' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>

    </Dialog>
  );
}

/** Admin only: gives the user a new password (typed, or generated when left blank) and shows it once, to copy. */
function ResetPasswordSection({ userId }: { userId: string }) {
  const { isAdmin } = usePermissions();
  const [value, setValue] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  if (!isAdmin) return null;

  const tooShort = value.trim() !== '' && value.trim().length < 6;
  const reset = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await apiFetch<{ temporaryPassword: string }>(`/users/${userId}/reset-password`, { method: 'POST', body: { password: value.trim() || undefined } });
      setResult(r.temporaryPassword);
      setValue('');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Failed to reset the password');
    } finally {
      setBusy(false);
    }
  };
  const copy = () => {
    if (!result) return;
    navigator.clipboard.writeText(result);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-2 rounded-md border p-3">
      <p className="text-sm font-medium">Reset password</p>
      <p className="text-xs text-muted-foreground">
        Sets a new password for this user; leave it blank to generate one. Passwords are stored securely, so the current one cannot be shown.
      </p>
      <div className="flex gap-2">
        <Input aria-label="New password" autoComplete="off" placeholder="New password (optional)" value={value} onChange={(e) => setValue(e.target.value)} />
        <Button type="button" variant="outline" disabled={busy || tooShort} onClick={reset}>
          {busy ? 'Resetting...' : 'Reset'}
        </Button>
      </div>
      {tooShort && <p className="text-xs text-destructive">Password must be at least 6 characters</p>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {result && (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">New password (shown once; share it with the user):</p>
          <div className="flex gap-2">
            <Input readOnly aria-label="New password result" value={result} className="font-mono text-sm" />
            <Button type="button" size="sm" variant="outline" onClick={copy} aria-label="Copy password">
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
