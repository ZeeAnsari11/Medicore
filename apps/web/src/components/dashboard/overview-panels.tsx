'use client';

import Link from 'next/link';
import { Card } from '@medicore/ui';
import { useInventoryReport, useSalesReport } from '@/hooks/use-reports';
import { wholeAmount } from '@/lib/whole-amount';

interface PanelProps {
  branchId: string | null;
  startDate: string;
  endDate: string;
}

/** A small trend line for the tiles: the daily values scaled into the box. */
export function Sparkline({ values, color = 'var(--brand-600)' }: { values: number[]; color?: string }) {
  if (values.length < 2) return <span aria-hidden className="block h-8 w-24" />;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 96},${30 - ((v - min) / span) * 26 - 2}`).join(' ');
  return (
    <svg viewBox="0 0 96 32" aria-hidden className="h-8 w-24 shrink-0">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** The daily sales of the period as a line over a soft fill, with the total and transaction count on the right. */
export function RevenueTrendCard({ branchId, startDate, endDate }: PanelProps) {
  const { report } = useSalesReport(branchId, startDate, endDate);
  const days = report?.revenueTrend ?? [];
  const W = 640;
  const H = 210;
  const L = 44;
  const B = 24;
  const peak = Math.max(1, ...days.map((d) => d.revenue));
  const top = Math.ceil(peak / 2500) * 2500 || 2500;
  const x = (i: number) => L + (days.length > 1 ? (i / (days.length - 1)) * (W - L - 26) : 0);
  const y = (v: number) => 8 + (1 - v / top) * (H - B - 8);
  const line = days.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d.revenue).toFixed(1)}`).join(' ');
  const area = days.length ? `${line} L${x(days.length - 1).toFixed(1)},${H - B} L${L},${H - B} Z` : '';
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * top);
  const labelEvery = Math.max(1, Math.ceil(days.length / 6));

  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold">Revenue trend</h2>
          <p className="text-xs text-muted-foreground">Daily sales in the period</p>
        </div>
        <div className="text-right">
          <div className="text-xl font-bold tabular-nums">{wholeAmount(report?.summary.totalRevenue ?? 0)}</div>
          <div className="text-xs font-semibold text-[#067647] dark:text-[#6CE9A6]">{report?.summary.totalTransactions ?? 0} transactions</div>
        </div>
      </div>
      {days.length === 0 ? (
        <p className="flex h-48 items-center justify-center text-sm text-muted-foreground">No sales in this range</p>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Daily sales line chart" className="mt-3 h-auto w-full">
          <defs>
            <linearGradient id="mcTrendFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--brand-600)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--brand-600)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={W - 18} y1={y(t)} y2={y(t)} stroke="currentColor" strokeOpacity="0.1" />
              <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="currentColor" opacity="0.55">
                {t >= 1000 ? `${t / 1000}k` : t}
              </text>
            </g>
          ))}
          <path d={area} fill="url(#mcTrendFill)" />
          <path d={line} fill="none" stroke="var(--brand-600)" strokeWidth="2" strokeLinejoin="round" />
          {days.map((d, i) => (
            <g key={d.date}>
              <title>{`${d.date.slice(0, 10)}: ${wholeAmount(d.revenue)}`}</title>
              <circle cx={x(i)} cy={y(d.revenue)} r={days.length > 45 ? 0 : 2.5} fill="#fff" stroke="var(--brand-600)" strokeWidth="1.5" />
              {i % labelEvery === 0 && (
                <text x={x(i)} y={H - 6} textAnchor="middle" fontSize="11" fill="currentColor" opacity="0.55">
                  {new Date(d.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                </text>
              )}
            </g>
          ))}
        </svg>
      )}
    </Card>
  );
}

/** The five best sellers of the period with units and revenue. */
export function TopProductsCard({ branchId, startDate, endDate }: PanelProps) {
  const { report } = useSalesReport(branchId, startDate, endDate);
  const top = (report?.topProducts ?? []).slice().sort((a, b) => b.revenue - a.revenue).slice(0, 5);
  return (
    <Card className="p-5">
      <h2 className="text-[15px] font-semibold">Top products</h2>
      <ol className="mt-3 divide-y divide-border">
        {top.length === 0 && <li className="py-8 text-center text-sm text-muted-foreground">No sales in this range</li>}
        {top.map((p, i) => (
          <li key={p.productName} className="flex items-center gap-3 py-2.5 text-sm">
            <span className="w-4 text-xs text-muted-foreground">{i + 1}</span>
            <span className="min-w-0 flex-1 truncate">{p.productName}</span>
            <span className="text-xs text-muted-foreground">{p.quantity} units</span>
            <b className="w-16 text-right font-semibold tabular-nums">{wholeAmount(p.revenue)}</b>
          </li>
        ))}
      </ol>
    </Card>
  );
}

const STATUS = {
  UNPAID: { label: 'Unpaid', color: '#F04438' },
  PAID: { label: 'Paid', color: '#12B76A' },
  PARTIAL: { label: 'Partial', color: '#F79009' },
} as const;

/** How the period's invoices stand on payment: one stacked bar, then a row per status. */
export function PaymentStatusCard({ branchId, startDate, endDate }: PanelProps) {
  const { report } = useSalesReport(branchId, startDate, endDate);
  const rows = (['UNPAID', 'PAID', 'PARTIAL'] as const)
    .map((k) => ({ k, ...(report?.paymentStatusBreakdown ?? []).find((s) => s.paymentStatus === k) }))
    .filter((r) => (r.count ?? 0) > 0);
  const count = rows.reduce((n, r) => n + (r.count ?? 0), 0);
  return (
    <Card className="p-5">
      <h2 className="text-[15px] font-semibold">Payment status</h2>
      <p className="text-xs text-muted-foreground">{count} invoices this period</p>
      {rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">No sales in this range</p>
      ) : (
        <>
          <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            {rows.map((r) => (
              <span key={r.k} style={{ width: `${((r.count ?? 0) / count) * 100}%`, background: STATUS[r.k].color }} />
            ))}
          </div>
          <ul className="mt-4 space-y-3">
            {rows.map((r) => (
              <li key={r.k} className="flex items-center gap-2 text-sm">
                <span className="size-2 rounded-full" style={{ background: STATUS[r.k].color }} />
                <span className="flex-1">{STATUS[r.k].label}</span>
                <span className="text-xs text-muted-foreground">{r.count} invoices</span>
                <b className="w-16 text-right font-semibold tabular-nums">{wholeAmount(r.total ?? 0)}</b>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

/** The four stock figures that close the overview. */
export function InventoryTiles({ branchId, startDate, endDate }: PanelProps) {
  const { report } = useInventoryReport(branchId, undefined, startDate, endDate);
  const s = report?.summary;
  const tiles = [
    { l: 'Total cost value', v: wholeAmount(s?.totalCostValue ?? 0), n: 'On hand at cost' },
    { l: 'Total trade value', v: wholeAmount(s?.totalRetailValue ?? 0), n: 'At trade price' },
    { l: 'Low stock items', v: String(s?.lowStockCount ?? 0), n: 'At or below minimum' },
    { l: 'Out of stock', v: String(s?.outOfStockCount ?? 0), n: 'Reorder needed' },
  ];
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold tracking-tight">Inventory</h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => (
        <Link key={t.l} href="/inventory" className="rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-sm)] transition-colors hover:bg-muted/40">
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">{t.l}</p>
          <p className="mt-1 text-[1.375rem] font-bold tabular-nums leading-tight">{t.v}</p>
          <p className="text-xs text-muted-foreground">{t.n}</p>
        </Link>
      ))}
      </div>
    </section>
  );
}
