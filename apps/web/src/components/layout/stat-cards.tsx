import Link from 'next/link';
import { moneyAmount, wholeAmount } from '@/lib/whole-amount';
import { toAfterFrom } from '@/lib/date-range';
import { Button, Input, cn } from '@medicore/ui';

export interface StatCardItem {
  title: string;
  value: number | string;
  /** Shown as a plain count ("12") instead of money ("12.00"). */
  count?: boolean;
  /** Money shown as a whole number (no decimals). */
  whole?: boolean;
  /** Small line under the value. */
  hint?: string;
  /** A coloured pill in front of the hint ("41 in period", "Unpaid"). */
  chip?: { text: string; tone?: 'teal' | 'blue' | 'amber' | 'coral' };
  /** Makes the whole box a link. */
  href?: string;
}

const CHIP_TONES = {
  teal: 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300',
  blue: 'bg-[#E6EEFB] text-[#1D4A9E] dark:bg-[#1D4A9E]/30 dark:text-[#BFD7FF]',
  amber: 'bg-[#FEF0D4] text-[#8A4B05] dark:bg-[#F2B84B]/20 dark:text-[#FCD98A]',
  coral: 'bg-[#FDE8E1] text-[#9A3412] dark:bg-[#FF8A6B]/20 dark:text-[#FFB4A0]',
} as const;

/** One small total: uppercase label over the figure, with an optional note line (the card lifts when it is a link). */
export function StatBox({ item, dark }: { item: StatCardItem; dark?: boolean }) {
  return (
    <div
      className={cn(
        'mc-up relative rounded-xl border px-4 py-3.5 shadow-[var(--shadow-sm)] transition-all duration-200',
        dark ? 'border-sidebar bg-sidebar text-white dark:border-[#1B2438]' : 'border-border bg-card',
        item.href && 'hover:-translate-y-0.5 hover:shadow-[var(--shadow-lg)]',
      )}
    >
      <p className={cn('text-[11px] font-semibold uppercase tracking-[0.06em]', dark ? 'text-white/70' : 'text-muted-foreground')}>
        {item.href ? (
          <Link href={item.href} className="after:absolute after:inset-0 after:rounded-xl">
            {item.title}
          </Link>
        ) : (
          item.title
        )}
      </p>
      <p className="mt-1 font-display text-[1.625rem] font-bold leading-tight tracking-tight tabular-nums">{typeof item.value === 'number' && !item.count ? (item.whole ? wholeAmount(item.value) : moneyAmount(item.value)) : item.value}</p>
      {(item.chip || item.hint) && (
        <p className={cn('mt-1.5 flex flex-wrap items-center gap-2 text-xs', dark ? 'text-white/70' : 'text-muted-foreground')}>
          {item.chip && <span className={cn('rounded-full px-2.5 py-0.5 font-semibold', CHIP_TONES[item.chip.tone ?? 'teal'])}>{item.chip.text}</span>}
          {item.hint}
        </p>
      )}
    </div>
  );
}

/** The overview row at the top of a list page: a few small totals for what the page shows. */
/** `plain` keeps every box light; by default the first one is dark, as the lead figure of the row. */
export function StatCards({ items, note, className, plain }: { items: StatCardItem[]; note?: string; className?: string; plain?: boolean }) {
  return (
    <div className={cn('mb-4 space-y-1', className)}>
      {/* One column per box (up to 6) from lg up, so a short row fills the width instead of leaving a gap. */}
      <div
        className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-3 lg:[grid-template-columns:repeat(var(--stat-cols),minmax(0,1fr))]"
        style={{ '--stat-cols': Math.min(items.length, 6) } as React.CSSProperties}
      >
        {items.map((s, i) => (
          <StatBox key={s.title} item={s} dark={!plain && i === 0} />
        ))}
      </div>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

/** From / To day filter for the overview and the list under it. Values are yyyy-mm-dd; empty means open-ended. */
export function DateRangeFilter({
  from,
  to,
  onChange,
  inline,
  compact,
}: {
  from: string;
  to: string;
  onChange: (range: { from: string; to: string }) => void;
  /** Sits inside another filter row instead of forming its own. */
  inline?: boolean;
  /** Narrower date boxes and a short "Clear" button, for filter rows that are already full. */
  compact?: boolean;
}) {
  return (
    <div className={cn('flex flex-wrap items-center gap-3', !inline && 'mb-4')}>
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        From
        <Input type="date" value={from} max={to || undefined} onChange={(e) => onChange({ from: e.target.value, to: toAfterFrom(e.target.value, to) })} className={compact ? 'w-36' : 'w-40'} />
      </label>
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        To
        <Input type="date" value={to} min={from || undefined} onChange={(e) => onChange({ from, to: e.target.value })} className={compact ? 'w-36' : 'w-40'} />
      </label>
      <Button variant="outline" size="sm" disabled={!from && !to} onClick={() => onChange({ from: '', to: '' })}>
        {compact ? 'Clear' : 'Clear dates'}
      </Button>
    </div>
  );
}

/** Whether an ISO date falls inside the inclusive yyyy-mm-dd range (local days). */
export function inDateRange(iso: string, from: string, to: string): boolean {
  const day = new Date(iso).toLocaleDateString('en-CA');
  return (!from || day >= from) && (!to || day <= to);
}
