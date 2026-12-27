'use client';

import { useMemo } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { Badge, DataTable, DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, Switch, type ColumnDef } from '@medicore/ui';
import { useBranches } from '@/hooks/use-branches';
import { usePermissions } from '@/hooks/use-permissions';
import type { Branch } from '@medicore/shared-types';

interface BranchesTableProps {
  branches: Branch[];
  onEdit: (id: string) => void;
  /** The rows left after the table's search, for a report. */
  onFilteredRowsChange?: (rows: Branch[]) => void;
  /** Headings of the columns switched off in the Columns menu, for the page's report. */
  onHiddenColumnsChange?: (ids: string[], headers: string[]) => void;
}

function RowActions({ children }: { children: React.ReactNode }) {
  return (
    <div onClick={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className="p-1 hover:bg-muted rounded" aria-label="Row actions">
            <MoreHorizontal className="h-4 w-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">{children}</DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function BranchesTable({ branches, onEdit, onFilteredRowsChange, onHiddenColumnsChange }: BranchesTableProps) {
  const { has } = usePermissions();
  const { setStatus } = useBranches();
  const canEdit = has('branches:update');

  const columns = useMemo<ColumnDef<Branch>[]>(() => {
    const toggle = async (b: Branch) => {
      try {
        await setStatus(b.id, !b.isActive);
      } catch {
        // Error is already handled by the hook
      }
    };
    return [
      {
        accessorKey: 'name',
        header: 'Name',
        cell: ({ row }) => (
          <span className="font-medium">
            {row.original.name}
            {row.original.isMain && (
              <Badge variant="outline" className="ml-2">
                Main
              </Badge>
            )}
          </span>
        ),
      },
      { accessorKey: 'code', header: 'Code' },
      { id: 'phone', header: 'Phone', accessorFn: (b) => b.phone ?? '', cell: ({ getValue }) => <span className="text-sm text-muted-foreground">{(getValue() as string) || '—'}</span> },
      { id: 'main', header: 'Main', accessorFn: (b) => (b.isMain ? 'Yes' : ''), cell: ({ getValue }) => (getValue() as string) || '—' },
      { id: 'address', header: 'Address', accessorFn: (b) => b.address ?? '', cell: ({ getValue }) => <span className="text-sm text-muted-foreground">{(getValue() as string) || '—'}</span> },
      {
        id: 'status',
        header: 'Status',
        accessorFn: (b) => (b.isActive ? 'Active' : 'Inactive'),
        cell: ({ row }) => <Badge variant={row.original.isActive ? 'default' : 'secondary'}>{row.original.isActive ? 'Active' : 'Inactive'}</Badge>,
      },
      {
        id: 'active',
        header: 'Active',
        enableSorting: false,
        cell: ({ row }) => (
          <div onClick={(e) => e.stopPropagation()}>
            <Switch checked={row.original.isActive} onCheckedChange={() => toggle(row.original)} disabled={!canEdit || row.original.isMain} />
          </div>
        ),
      },
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        cell: ({ row }) => (
          <RowActions>
            <DropdownMenuItem onClick={() => onEdit(row.original.id)} disabled={!canEdit}>
              Edit
            </DropdownMenuItem>
          </RowActions>
        ),
      },
    ];
  }, [canEdit, onEdit, setStatus]);

  return (
    <DataTable
      defaultHiddenColumns={['phone', 'main']}
      columns={columns}
      data={branches}
      searchPlaceholder="Search branches..."
      onRowClick={(b) => canEdit && onEdit(b.id)}
      onFilteredRowsChange={onFilteredRowsChange}
      onHiddenColumnsChange={onHiddenColumnsChange}
    />
  );
}
