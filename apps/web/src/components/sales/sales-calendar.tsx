'use client';

import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button, Card, cn } from '@medicore/ui';
import { useSalesReport } from '@/hooks/use-reports';
import { wholeAmount } from '@/lib/whole-amount';

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
// Fewer to more orders: quiet, light, mid, dark.
const LEVELS = ['bg-[#EEF3F2] text-foreground dark:bg-[#17332e]', 'bg-[#A7F3D0] text-[#04211D]', 'bg-[#1FB5A0] text-white', 'bg-[#0F4C45] text-white'];
const STATUS_TONE: Record<string, string> = {
  PAID: 'bg-[#1B8F7E] text-white',
  PARTIAL: 'bg-[#FEF0D4] text-[#8A4B05]',
  UNPAID: 'bg-[#FDE8E1] text-[#9A3412]',
};
const label = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

/** The month's orders per day, beside how the invoices stand on payment. Picking a day filters the list to it. */
export function SalesCalendar({
  branchId,
  startDate,
  endDate,
  onPickDay,
}: {
  branchId: string | null;
  startDate: string;
  endDate: string;
  onPickDay: (day: string) => void;
}) {
  const now = new Date();
  const [month, setMonth] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const days = new Date(month.y, month.m + 1, 0).getDate();
  const lead = (new Date(month.y, month.m, 1).getDay() + 6) % 7; // Monday first
  const { report } = useSalesReport(branchId, iso(month.y, month.m, 1), iso(month.y, month.m, days));
  const byDay = new Map((report?.revenueTrend ?? []).map((p) => [p.date.slice(0, 10), p]));
  const peak = Math.max(1, ...[...byDay.values()].map((p) => p.transactions));
  const today = iso(now.getFullYear(), now.getMonth(), now.getDate());
  const step = (n: number) => setMonth((c) => { const d = new Date(c.y, c.m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  const monthName = new Date(month.y, month.m, 1).toLocaleDateString(undefined, { month: 'long' });
  const status = (report?.paymentStatusBreakdown ?? []).filter((s) => s.count > 0);
  const statusTotal = status.reduce((n, s) => n + s.count, 0);

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <Card className="mc-up p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-display text-2xl font-bold">{monthName} at a glance</h2>
          <div className="flex items-center gap-2">
            <span className="hidden text-sm text-muted-foreground sm:inline">orders per day</span>
            <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => step(-1)}><ChevronLeft className="size-4" /></Button>
            <Button variant="outline" size="icon" aria-label="Next month" onClick={() => step(1)}><ChevronRight className="size-4" /></Button>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-7 gap-x-2 gap-y-2.5">
          {WEEKDAYS.map((w, i) => (
            <div key={i} className="text-center text-sm font-semibold text-muted-foreground">{w}</div>
          ))}
          {Array.from({ length: lead }, (_, i) => <div key={`b${i}`} />)}
          {Array.from({ length: days }, (_, i) => {
            const d = i + 1;
            const key = iso(month.y, month.m, d);
            const p = byDay.get(key);
            const level = p ? Math.min(3, Math.max(1, Math.ceil((p.transactions / peak) * 3))) : 0;
            const picked = startDate === key && endDate === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onPickDay(key)}
                title={p ? `${key}: ${p.transactions} orders · ${wholeAmount(p.revenue)}` : `${key}: no orders`}
                className={cn(
                  'h-9 rounded-full text-sm font-semibold transition hover:-translate-y-0.5',
                  p ? LEVELS[level] : 'text-muted-foreground',
                  picked && 'ring-2 ring-primary ring-offset-2 ring-offset-card',
                  key === today && !picked && 'underline underline-offset-4',
                )}
              >
                {d}
              </button>
            );
          })}
        </div>
        <div className="mt-5 flex items-center gap-3 text-sm text-muted-foreground">
          Fewer
          {LEVELS.map((c, i) => <span key={i} className={cn('size-4 rounded-full', c)} />)}
          More
        </div>
      </Card>

      <Card className="mc-up p-6">
        <h2 className="font-display text-2xl font-bold">Where the invoices stand</h2>
        {status.length === 0 ? (
          <p className="py-10 text-sm text-muted-foreground">No sales in {monthName}.</p>
        ) : (
          <>
            <div className="mt-5 flex gap-2">
              {status.map((s) => (
                <div
                  key={s.paymentStatus}
                  style={{ flex: s.count }}
                  className={cn('flex h-[52px] min-w-[52px] items-center justify-center rounded-full font-display text-lg font-bold', STATUS_TONE[s.paymentStatus] ?? 'bg-muted')}
                >
                  {s.count}
                </div>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[15px] text-muted-foreground">
              {status.map((s) => <span key={s.paymentStatus}>{label(s.paymentStatus)} {s.count}</span>)}
            </div>
            <div className="mt-5 rounded-2xl bg-muted/60 px-5 py-4 text-[15px] leading-relaxed text-muted-foreground">
              {statusTotal} invoices in {monthName} worth {wholeAmount(report?.summary.totalRevenue ?? 0)}
              {(() => {
                const open = status.filter((s) => s.paymentStatus !== 'PAID').reduce((n, s) => n + s.count, 0);
                return open ? `; ${open} of them unpaid or part paid.` : '; all paid.';
              })()}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
