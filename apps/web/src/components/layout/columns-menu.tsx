'use client';

import { Button, DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from '@medicore/ui';

/** A "Columns" menu: tick or untick the table's columns. `hidden` holds the keys that are switched off. */
export function ColumnsMenu({
  columns,
  hidden,
  onChange,
}: {
  columns: Array<{ key: string; label: string }>;
  hidden: Set<string>;
  onChange: (hidden: Set<string>) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          Columns
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 overflow-auto">
        {columns.map((c) => (
          <DropdownMenuCheckboxItem
            key={c.key}
            checked={!hidden.has(c.key)}
            // Keep the menu open so several columns can be switched in one go.
            onSelect={(e) => e.preventDefault()}
            onCheckedChange={() => {
              const next = new Set(hidden);
              if (next.has(c.key)) next.delete(c.key);
              else next.add(c.key);
              onChange(next);
            }}
          >
            {c.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
