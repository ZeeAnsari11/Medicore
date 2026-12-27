'use client';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@medicore/ui';

export type StatusFilter = 'all' | 'active' | 'inactive';

/** Active / Inactive filter shared by the list pages (customers, products, vendors, manufacturers, users). */
export const matchesStatus = (filter: StatusFilter, active: boolean) => filter === 'all' || (filter === 'active') === active;

export function StatusFilterSelect({ value, onChange, allLabel = 'All' }: { value: StatusFilter; onChange: (v: StatusFilter) => void; allLabel?: string }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as StatusFilter)}>
      <SelectTrigger className="h-9 w-44" aria-label="Status">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{allLabel}</SelectItem>
        <SelectItem value="active">Active</SelectItem>
        <SelectItem value="inactive">Inactive</SelectItem>
      </SelectContent>
    </Select>
  );
}
