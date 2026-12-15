'use client';

import { Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@medicore/ui';
import { formatRs } from '@/components/last-price-hint';
import type { PurchasePriceUpdateRequest } from '@medicore/shared-types';

/** A product whose TP or CP this purchase would change. */
export interface PriceChangeRow {
  productId: string;
  name: string;
  oldCp: number;
  newCp: number;
  oldTp: number;
  newTp: number;
}

interface PriceChangeDialogProps {
  rows: PriceChangeRow[];
  isSaving: boolean;
  onConfirm: (updates: PurchasePriceUpdateRequest[]) => void;
  onCancel: () => void;
}

export function PriceChangeDialog({ rows, isSaving, onConfirm, onCancel }: PriceChangeDialogProps) {
  const submit = (updatePrices: boolean) =>
    onConfirm(rows.map((r) => ({ productId: r.productId, updatePrices })));
  const changed = (a: number, b: number) => Math.abs(a - b) > 0.005;

  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Product prices will change</DialogTitle>
        </DialogHeader>

        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.productId} className="space-y-1 rounded border p-3 text-sm">
              <p className="font-medium">{r.name}</p>
              {changed(r.oldCp, r.newCp) && (
                <p className="text-muted-foreground">
                  CP: {formatRs(r.oldCp)} → {formatRs(r.newCp)}
                </p>
              )}
              {changed(r.oldTp, r.newTp) && (
                <p className="text-muted-foreground">
                  TP: {formatRs(r.oldTp)} → {formatRs(r.newTp)}
                </p>
              )}
            </div>
          ))}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel} disabled={isSaving}>
            Cancel
          </Button>
          <Button type="button" variant="outline" onClick={() => submit(false)} disabled={isSaving}>
            Keep current prices
          </Button>
          <Button type="button" onClick={() => submit(true)} disabled={isSaving}>
            Update prices &amp; save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
