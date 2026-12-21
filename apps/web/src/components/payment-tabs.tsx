import { PaymentStatus } from '@medicore/shared-types';

/** All / Unpaid / Partial / Paid tabs with counts, shown at the left of a list's search bar. */
export function PaymentTabs({ value, onChange, counts }: { value: string; onChange: (v: string) => void; counts: Record<string, number> }) {
  const tabs: Array<[string, string]> = [['__all__', 'All'], [PaymentStatus.UNPAID, 'Unpaid'], [PaymentStatus.PARTIAL, 'Partial'], [PaymentStatus.PAID, 'Paid']];
  return (
    <div role="tablist" aria-label="Payment status" className="flex flex-wrap items-center gap-1">
      {tabs.map(([key, label]) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={value === key}
          onClick={() => onChange(key)}
          className={`rounded-lg px-3 py-2 text-sm font-semibold transition-colors sm:px-4 ${value === key ? 'bg-blue-50 text-blue-800 dark:bg-blue-500/15 dark:text-blue-200' : 'text-muted-foreground hover:text-foreground'}`}
        >
          {label} {counts[key] ?? 0}
        </button>
      ))}
    </div>
  );
}
