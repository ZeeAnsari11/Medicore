'use client';

import { Card } from '@medicore/ui';
import { useSalesReport } from '@/hooks/use-reports';
import { wholeAmount } from '@/lib/whole-amount';

const FILLS = [
  ['#0A8F7E', '#fff'],
  ['#12B5A0', '#04211D'],
  ['#4FE3C8', '#04211D'],
  ['#A7F3D0', '#04211D'],
  ['#0A4F46', '#fff'],
  ['#CFE3DF', '#04211D'],
] as const;
// Where each bubble sits in the 560 x 310 canvas, biggest first.
const SPOTS = [[100, 150], [260, 110], [385, 170], [230, 255], [500, 85], [505, 235]] as const;

/** Top products as bubbles: the area of each is its revenue in the period. */
export function WhatSells({ branchId, startDate, endDate }: { branchId: string | null; startDate: string; endDate: string }) {
  const { report } = useSalesReport(branchId, startDate, endDate);
  const top = (report?.topProducts ?? []).slice().sort((a, b) => b.revenue - a.revenue).slice(0, 6);
  const max = Math.max(1, ...top.map((p) => p.revenue));

  return (
    <Card className="mc-up p-6">
      <h2 className="font-display text-xl font-bold">What sells</h2>
      <p className="mt-1 text-sm text-muted-foreground">Bubble area equals revenue in the period</p>
      {top.length === 0 ? (
        <p className="flex h-56 items-center justify-center text-sm text-muted-foreground">No sales in this range</p>
      ) : (
        <svg viewBox="0 0 560 310" role="img" aria-label="Top products by revenue as bubbles" className="mt-1.5 h-auto w-full">
          {top.map((p, i) => {
            const r = 34 + 52 * Math.sqrt(p.revenue / max);
            const [fill, ink] = FILLS[i];
            const [x, y] = SPOTS[i];
            const room = Math.max(8, Math.floor(r / 4.4));
            const name = p.productName.length > room ? `${p.productName.slice(0, room - 1)}…` : p.productName;
            return (
              <g key={p.productName}>
                <title>{`${p.productName}: ${wholeAmount(p.revenue)} · ${p.quantity} units`}</title>
                <circle cx={x} cy={y} r={r} fill={fill} />
                <text x={x} y={y - 4} textAnchor="middle" fontWeight={600} fontSize={r > 60 ? 13 : 11} fill={ink}>{name}</text>
                <text x={x} y={y + (r > 60 ? 20 : 15)} textAnchor="middle" fontWeight={700} fontSize={r > 60 ? 20 : 15} fill={ink} style={{ fontFamily: 'var(--font-space-grotesk)' }}>{wholeAmount(p.revenue)}</text>
              </g>
            );
          })}
        </svg>
      )}
    </Card>
  );
}
