'use client';

import { Button, Card } from '@medicore/ui';
import { ReturnStatus, type Sale } from '@medicore/shared-types';
import { wholeAmount } from '@/lib/whole-amount';

const BADGE = 'rounded-full px-3 py-1 text-xs font-semibold';
const RETURN_BADGE = 'bg-[#FEF0D4] text-[#8A4B05]';
const NEUTRAL_BADGE = 'bg-muted text-muted-foreground';

const PAY_TONE: Record<string, string> = {
  PAID: 'bg-blue-100 text-blue-800',
  PARTIAL: 'bg-[#FEF0D4] text-[#8A4B05]',
  UNPAID: 'bg-[#FDE8E1] text-[#9A3412]',
};

/** The picked invoice at a glance: its lines and total, with a button to the full invoice. */
export function InvoicePreview({ sale, onOpen }: { sale: Sale | null; onOpen: (s: Sale) => void }) {
  return (
    <Card className="mc-up sticky top-4 p-6">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Invoice preview</span>
        <span className="rounded-full bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground">Read only</span>
      </div>
      {!sale ? (
        <p className="py-16 text-center text-sm text-muted-foreground">Pick an invoice to preview it.</p>
      ) : (
        <>
          <h3 className="mt-3 font-display text-2xl font-bold">{sale.invoiceNumber || sale.orderNumber}</h3>
          <p className="mt-2 text-muted-foreground">
            <span className="font-bold text-foreground">{sale.customerName ?? 'Walk-in'}</span> · {new Date(sale.saleDate).toLocaleDateString()}
          </p>
          {sale.customerTerritory && (
            <p className="mt-1 text-sm text-muted-foreground"><span className="font-bold text-foreground">Territory:</span> <span className="font-bold text-foreground">{sale.customerTerritory}</span></p>
          )}
          <div className="mt-4 space-y-2.5 border-y border-dashed py-4">
            {sale.items.map((i, k) => (
              <div key={`${i.productId}-${k}`} className="flex justify-between gap-3 text-[15px]">
                <span className="min-w-0">{i.quantity}{i.bonusQuantity ? `+${i.bonusQuantity}` : ''} × {i.productName}</span>
                <span className="font-semibold tabular-nums">{wholeAmount(i.lineTotal)}</span>
              </div>
            ))}
          </div>
          <div className="mt-4 flex items-end justify-between">
            <span className="font-display text-lg font-bold">Total</span>
            <span className="font-display text-4xl font-bold tabular-nums">{wholeAmount(sale.grandTotal)}</span>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <span className={`${BADGE} ${PAY_TONE[sale.paymentStatus] ?? 'bg-muted'}`}>
              {sale.paymentStatus.charAt(0) + sale.paymentStatus.slice(1).toLowerCase()}
            </span>
            {sale.returnStatus === ReturnStatus.PARTIAL && <span className={`${BADGE} ${RETURN_BADGE}`}>Partial return</span>}
            {sale.returnStatus === ReturnStatus.FULL && <span className={`${BADGE} ${NEUTRAL_BADGE}`}>Full return</span>}
            {sale.items.some((i) => i.fromChallan) && (
              <span className={`${BADGE} ${NEUTRAL_BADGE}`} title="Has delivery challan items">DC</span>
            )}
          </div>
          <Button variant="outline" className="mt-5 h-11 w-full rounded-xl font-semibold text-primary" onClick={() => onOpen(sale)}>
            Open full invoice
          </Button>
        </>
      )}
    </Card>
  );
}
