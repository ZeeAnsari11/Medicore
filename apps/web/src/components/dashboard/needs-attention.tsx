'use client';

import Link from 'next/link';
import { Card } from '@medicore/ui';
import { useInventoryReport } from '@/hooks/use-reports';

const SOON_DAYS = 30;

type Row = { name: string; sub: string; tag: 'Out' | 'Expiring' | 'Low'; level: number };
const TAG = {
  Out: 'bg-[#FDE8E1] text-[#9A3412] dark:bg-[#FF8A6B]/20 dark:text-[#FFB4A0]',
  Expiring: 'bg-[#FEF0D4] text-[#8A4B05] dark:bg-[#F2B84B]/20 dark:text-[#FCD98A]',
  Low: 'bg-[#FEF0D4] text-[#8A4B05] dark:bg-[#F2B84B]/20 dark:text-[#FCD98A]',
} as const;

/** Stock that needs a look: sold out, close to expiry, or at or under its minimum level. */
export function NeedsAttention({ branchId, startDate, endDate }: { branchId: string | null; startDate: string; endDate: string }) {
  const { report } = useInventoryReport(branchId, undefined, startDate, endDate);
  const today = Date.now();
  const rows: Row[] = [];
  for (const i of report?.items ?? []) {
    const days = i.nearestExpiryDate ? Math.ceil((new Date(i.nearestExpiryDate).getTime() - today) / 86_400_000) : null;
    const expiry = i.nearestExpiryDate ? `expires ${new Date(i.nearestExpiryDate).toLocaleDateString()}` : '';
    if (i.totalQuantity === 0) rows.push({ name: i.productName, sub: 'No stock', tag: 'Out', level: 0 });
    else if (days !== null && days <= SOON_DAYS) rows.push({ name: i.productName, sub: `${i.totalQuantity} left · ${expiry}`, tag: 'Expiring', level: 2 });
    else if (i.isLowStock) rows.push({ name: i.productName, sub: `${i.totalQuantity} left`, tag: 'Low', level: 1 });
  }
  const order = { Out: 0, Expiring: 1, Low: 2 } as const;
  rows.sort((a, b) => order[a.tag] - order[b.tag]);

  return (
    <Card className="mc-up p-6">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-xl font-bold">Needs attention</h2>
        <Link href="/inventory" className="text-sm font-semibold text-primary hover:underline">
          Inventory &gt;
        </Link>
      </div>
      <div className="mt-3 flex max-h-[19rem] flex-col overflow-y-auto">
        {rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Nothing needs attention right now.</p>
        ) : (
          rows.map((r) => (
            <Link key={`${r.tag}-${r.name}`} href="/inventory" className="flex items-center gap-3.5 rounded-xl border-b border-border/60 px-2 py-3 transition-colors last:border-0 hover:bg-accent/60">
              <span className="flex gap-[3px]" aria-hidden>
                {[0, 1, 2, 3].map((k) => (
                  <span key={k} className="size-[9px] rounded-full" style={{ background: r.tag === 'Out' ? '#E4572E' : k < r.level ? '#E0A100' : '#D6E3E0' }} />
                ))}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{r.name}</span>
                <span className="block text-xs text-muted-foreground">{r.sub}</span>
              </span>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${TAG[r.tag]}`}>{r.tag}</span>
            </Link>
          ))
        )}
      </div>
    </Card>
  );
}
