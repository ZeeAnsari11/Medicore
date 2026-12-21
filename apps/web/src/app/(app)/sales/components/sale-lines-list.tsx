'use client';

import { Pencil, Trash2 } from 'lucide-react';
import { Badge, Button, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@medicore/ui';
import { cn } from '@/lib/utils';
import { lineTotal, type SaleLine } from './sale-line-utils';
import { moneyAmount } from '@/lib/whole-amount';

interface SaleLinesListProps {
  lines: SaleLine[];
  editingGroupId: string | null;
  onEdit: (line: SaleLine) => void;
  onRemove: (key: string) => void;
}

export function SaleLinesList({ lines, editingGroupId, onEdit, onRemove }: SaleLinesListProps) {
  if (lines.length === 0) {
    return (
      <p className="px-4 py-8 text-center text-sm text-muted-foreground">
        No items added yet. Search a product above to begin.
      </p>
    );
  }

  return (
    <div className="max-h-[45vh] overflow-y-auto">
      <Table className="[&_th]:h-7 [&_th]:px-2 [&_td]:px-2 [&_td]:py-1.5 [&_td]:leading-tight">
        <TableHeader className="sticky top-0 z-10 bg-muted/60 [&_th]:text-[11px] [&_th]:font-semibold [&_th]:uppercase [&_th]:tracking-[0.06em]">
          <TableRow>
            <TableHead className="h-9 px-2 text-xs">Ser #</TableHead>
            <TableHead className="h-9 px-2 text-xs">Product</TableHead>
            <TableHead className="h-9 px-2 text-xs">Batch #</TableHead>
            <TableHead className="h-9 px-2 text-right text-xs">Qty</TableHead>
            <TableHead className="h-9 px-2 text-right text-xs">Bonus</TableHead>
            <TableHead className="h-9 px-2 text-right text-xs">Unit price</TableHead>
            <TableHead className="h-9 px-2 text-center text-xs">Disc %</TableHead>
            <TableHead className="h-9 px-2 text-center text-xs">Tax %</TableHead>
            <TableHead className="h-9 px-2 text-right text-xs">Total</TableHead>
            <TableHead className="h-9 px-2 text-xs" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((line, index) => (
            <TableRow
              key={line.key}
              onClick={() => !line.fromChallan && onEdit(line)}
              className={cn(line.fromChallan ? 'bg-muted/30' : 'cursor-pointer', line.groupId === editingGroupId && 'bg-accent')}
            >
              <TableCell className="px-2 text-xs text-muted-foreground">{index + 1}</TableCell>
              <TableCell className="px-2 text-sm font-semibold">
                {line.productName}
                {line.fromChallan && (
                  <Badge variant="secondary" className="ml-2" title={line.challanNumber ? `Delivery challan ${line.challanNumber}` : 'Delivery challan'}>
                    DC
                  </Badge>
                )}
              </TableCell>
              <TableCell className="px-2 text-sm">
                <span className="rounded-lg bg-blue-50 px-2 py-0.5 text-[11.5px] font-semibold text-blue-800 dark:bg-blue-500/15 dark:text-blue-200">{line.batchNumber}</span>
              </TableCell>
              <TableCell className="px-2 text-right text-sm tabular-nums">{line.quantity}</TableCell>
              <TableCell className="px-2 text-right text-sm tabular-nums">{line.bonus || ''}</TableCell>
              <TableCell className="px-2 text-right text-sm tabular-nums">{moneyAmount(line.unitPrice)}</TableCell>
              <TableCell className="px-2 text-center text-sm tabular-nums">{line.discountPercent ?? 0}</TableCell>
              <TableCell className="px-2 text-center text-sm tabular-nums">{line.taxPercent ?? 0}</TableCell>
              <TableCell className="px-2 text-right text-sm font-medium tabular-nums">
                {moneyAmount(lineTotal(line))}
              </TableCell>
              <TableCell className="whitespace-nowrap px-2 text-right">
                {line.fromChallan ? (
                  <span className="text-xs text-muted-foreground">Locked</span>
                ) : (
                <>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  aria-label={`Edit line ${index + 1}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onEdit(line);
                  }}
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  aria-label={`Delete line ${index + 1}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemove(line.key);
                  }}
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
                </>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
