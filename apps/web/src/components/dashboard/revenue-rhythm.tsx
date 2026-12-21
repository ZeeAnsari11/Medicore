'use client';

import { Card } from '@medicore/ui';
import { useSalesReport } from '@/hooks/use-reports';
import { wholeAmount } from '@/lib/whole-amount';

/** One capsule per day, filled to its share of the busiest day; typical, above-average and quiet days get their own tone. */
export function RevenueRhythm({ branchId, startDate, endDate }: { branchId: string | null; startDate: string; endDate: string }) {
  const { report } = useSalesReport(branchId, startDate, endDate);
  const days = report?.revenueTrend ?? [];
  const peak = Math.max(1, ...days.map((d) => d.revenue));
  const avg = days.length ? days.reduce((n, d) => n + d.revenue, 0) / days.length : 0;
  const tone = (v: number) => (v > avg * 1.15 ? '#12B5A0' : v < avg * 0.7 ? '#CFE3DF' : '#0A8F7E');

  return (
    <Card className="mc-up p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold">Revenue rhythm</h2>
          <p className="mt-1 text-sm text-muted-foreground">Each capsule is one day, filled to its share of the busiest day ({wholeAmount(peak)})</p>
        </div>
        <div className="text-right">
          <div className="font-display text-3xl font-bold tabular-nums">{wholeAmount(report?.summary.totalRevenue ?? 0)}</div>
          <div className="text-xs font-semibold text-primary">{report?.summary.totalTransactions ?? 0} transactions</div>
        </div>
      </div>
      {days.length === 0 ? (
        <p className="flex h-56 items-center justify-center text-sm text-muted-foreground">No sales in this range</p>
      ) : (
        <>
          <div className="mt-5 flex h-56 gap-1.5 overflow-x-auto sm:gap-2">
            {days.map((d, i) => (
              <div key={d.date} className="flex min-w-[14px] flex-1 flex-col items-center gap-2 transition-transform hover:-translate-y-1">
                <div title={`${d.date}: ${wholeAmount(d.revenue)}`} className="flex w-full flex-1 items-end overflow-hidden rounded-full bg-[#E4F1EE] dark:bg-[#123530]">
                  <div className="mc-rise w-full rounded-full" style={{ height: `${Math.max(4, (d.revenue / peak) * 100)}%`, background: tone(d.revenue), animationDelay: `${0.2 + i * 0.04}s` }} />
                </div>
                <span className="text-[11px] font-semibold text-muted-foreground">{Number(d.date.slice(8, 10))}</span>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-5 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5"><span className="h-2 w-[18px] rounded-full bg-[#0A8F7E]" />Typical day</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-[18px] rounded-full bg-[#12B5A0]" />Above average</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-[18px] rounded-full bg-[#CFE3DF]" />Quiet</span>
          </div>
        </>
      )}
    </Card>
  );
}
