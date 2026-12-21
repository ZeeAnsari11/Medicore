'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { can, cn } from '@medicore/ui';
import { usePermissions } from '@/hooks/use-permissions';
import { usePendingOrderCount } from '@/hooks/use-sales';
import { navSections } from './nav-config';

type Style = 'steps' | 'chips' | 'segmented';

/** Pages that belong together get one row of tabs under the page title, so related work sits side by side. */
const GROUPS: Array<{ style: Style; hrefs: string[]; alsoOn?: Record<string, string> }> = [
  { style: 'steps', hrefs: ['/sales/pending-orders', '/sales/process-orders', '/delivery-challans'] },
  { style: 'segmented', hrefs: ['/reports/ssr', '/reports/claim-bonus', '/reports/claim-discount', '/accounting/returns'] },
  // The dashboard is not one of the tabs, but keeps this row (and its date filter) above it.
  { style: 'segmented', hrefs: ['/accounting/profit-loss', '/accounting/balance-sheet', '/accounting/cash-flow'], alsoOn: { '/accounting': '' } },
  // The ledger pages are the same screen as their party page, so they share its tab and show it as current.
  { style: 'segmented', hrefs: ['/customers', '/vendors'], alsoOn: { '/accounting/customer-ledger': '/customers', '/accounting/vendor-ledger': '/vendors' } },
  // After the parties group, so the Vendors page keeps its own customer and ledger tabs.
  { style: 'segmented', hrefs: ['/products', '/manufacturers', '/vendors'] },
];

/** The Administration group, shown as a menu on the left of its pages. */
export const ADMIN_HREFS = ['/administration/branches', '/administration/roles', '/administration/users', '/configurations', '/settings'];

const ITEMS = navSections.flatMap((s) => s.items);
const STEP_TEXT: Record<string, string> = {
  '/sales/pending-orders': 'Booked by order bookers',
  '/sales/process-orders': 'Review and confirm',
  '/delivery-challans': 'Dispatch and delivery',
};

const owns = (pathname: string, href: string) => pathname === href || (href !== '/accounting' && pathname.startsWith(`${href}/`));

function useVisible(hrefs: string[]) {
  const { isAdmin, permissions } = usePermissions();
  const roles = isAdmin ? ['*'] : permissions;
  return hrefs
    .map((h) => ITEMS.find((i) => i.href === h))
    .filter((i): i is NonNullable<typeof i> => !!i && (!i.requires || can(roles, i.requires)));
}

export function useSectionGroup() {
  const pathname = usePathname();
  return GROUPS.find((g) => g.hrefs.some((h) => owns(pathname, h)) || Object.keys(g.alsoOn ?? {}).some((h) => owns(pathname, h)));
}

/** One row of tabs for the page's group; nothing for pages that stand alone. */
export function SectionNav({ extra }: { extra?: React.ReactNode }) {
  const pathname = usePathname();
  const group = useSectionGroup();
  const { has } = usePermissions();
  const processCount = usePendingOrderCount(has('process_orders:read'));
  const items = useVisible(group?.hrefs ?? []);
  if (!group || items.length < 2) return null;
  const alias = Object.entries(group.alsoOn ?? {}).find(([h]) => owns(pathname, h))?.[1];
  const active = alias ?? items.filter((i) => owns(pathname, i.href)).sort((a, b) => b.href.length - a.href.length)[0]?.href;

  if (group.style === 'steps') {
    return (
      <nav aria-label="Orders workflow" className="mb-4 flex flex-wrap gap-3">
        {items.map((i, n) => (
          <Link
            key={i.href}
            href={i.href}
            className={cn(
              'min-w-[200px] flex-1 rounded-xl border bg-card p-4 shadow-[var(--shadow-sm)] transition-colors hover:border-blue-400',
              i.href === active && 'border-blue-400 ring-[3px] ring-blue-100 dark:ring-blue-500/30',
            )}
          >
            <span className="flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground">STEP {n + 1}</span>
              {i.href === '/sales/process-orders' && processCount > 0 && (
                <span className="rounded-full bg-[#D92D20] px-2 py-0.5 text-xs font-bold text-white">{processCount}</span>
              )}
            </span>
            <span className="mt-2 block text-base font-semibold">{i.label}</span>
            <span className="mt-0.5 block text-[12.5px] text-muted-foreground">{STEP_TEXT[i.href]}</span>
          </Link>
        ))}
      </nav>
    );
  }

  if (group.style === 'segmented') {
    return (
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-3">
      <nav aria-label="Section" className={cn('max-w-full overflow-x-auto', !extra && 'w-full')}>
        <div className={cn('gap-0.5 rounded-[10px] bg-[#EAECF0] p-[3px] dark:bg-muted', extra ? 'inline-flex' : 'flex w-full')}>
          {items.map((i) => (
            <Link
              key={i.href}
              href={i.href}
              className={cn(
                'whitespace-nowrap rounded-lg py-1.5 text-[13px] font-semibold transition-colors', extra ? 'px-3.5' : 'px-5',
                i.href === active ? 'bg-card text-foreground shadow-[0_1px_2px_rgba(16,24,40,.1)]' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {i.label === 'Dashboard' ? 'Accounting dashboard' : group.hrefs.includes('/customers') && i.href === '/customers' ? 'Customers and ledger' : group.hrefs.includes('/customers') && i.href === '/vendors' ? 'Vendors and ledger' : i.label === 'Bonus Claim' ? 'Bonus claim' : i.label === 'Discount Claim' ? 'Discount claim' : i.label}
            </Link>
          ))}
        </div>
      </nav>
      {extra}
      </div>
    );
  }

  return (
    <nav aria-label="Section" className="mb-4 flex flex-wrap gap-2">
      {items.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          className={cn(
            'rounded-full border px-3 py-1 text-[12.5px] transition-colors',
            i.href === active
              ? 'border-blue-200 bg-blue-50 font-semibold text-blue-800 dark:border-blue-500/40 dark:bg-blue-500/20 dark:text-blue-200'
              : 'border-border bg-card font-medium text-muted-foreground hover:text-foreground',
          )}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

/** The left menu around Administration pages (Branches, Roles, Users, Configurations, Settings). */
export function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const items = useVisible(ADMIN_HREFS);
  if (!ADMIN_HREFS.some((h) => owns(pathname, h)) || items.length < 2) return <>{children}</>;
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[210px_minmax(0,1fr)]">
      <nav aria-label="Administration" className="flex gap-1 overflow-x-auto rounded-xl border border-border bg-card p-2 shadow-[var(--shadow-sm)] lg:flex-col lg:overflow-visible">
        {items.map((i) => (
          <Link
            key={i.href}
            href={i.href}
            className={cn(
              'flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-[13.5px] transition-colors',
              owns(pathname, i.href) ? 'bg-blue-50 font-semibold text-blue-800 dark:bg-blue-500/20 dark:text-blue-200' : 'font-medium text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <i.icon className="size-4" />
            {i.label}
          </Link>
        ))}
      </nav>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
