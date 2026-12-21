'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronUp, PanelLeft, BellRing } from 'lucide-react';
import { cn, can } from '@medicore/ui';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { useBranchFilter } from '@/hooks/use-branch-filter';
import { useCompanyLogo } from '@/hooks/use-company-logo';
import { usePendingOrderCount } from '@/hooks/use-sales';
import { useDashboardSummary } from '@/hooks/use-dashboard-summary';
import { BranchFilter, hidesBranchFilter } from '@/components/branch-filter';
import { MedicoreLogo } from '@/components/brand/medicore-logo';
import { navSections } from './nav-config';

/** Sections with no heading: the single Dashboard link sits on its own above the groups. */
const HEADINGLESS_SECTION = 'Overview';

const PROCESS_ORDERS_HREF = '/sales/process-orders';
const NAV_HREFS = navSections.flatMap((section) => section.items.map((item) => item.href));

/**
 * The one menu item that owns `pathname`: the longest link it falls under, so /sales/process-orders does not also
 * light up Sales. The Accounting overview owns /accounting only; its pages highlight themselves.
 */
function activeHref(pathname: string): string | undefined {
  return NAV_HREFS.filter(
    (href) => pathname === href || (href !== '/accounting' && pathname.startsWith(`${href}/`)),
  ).sort((a, b) => b.length - a.length)[0];
}

export function Sidebar({ open = true, onToggle }: { open?: boolean; onToggle: () => void }) {
  const pathname = usePathname();
  const { user } = useAuth();
  const { isAdmin, permissions, has } = usePermissions();
  const pendingOrders = usePendingOrderCount(has('process_orders:read'));
  const active = activeHref(pathname);
  const branchFilter = useBranchFilter();
  const logo = useCompanyLogo();
  // Record counts beside the menu items come from the dashboard summary, so they follow the branch picker too.
  const summary = useDashboardSummary(branchFilter.branchId, undefined, undefined, has('dashboard:read')).data;
  const counts: Record<string, number | undefined> = {
    '/sales': summary?.totals.salesOrders,
    '/purchases': summary?.totals.purchaseOrders,
    '/products': summary?.catalog.products,
    '/manufacturers': summary?.catalog.manufacturers,
    '/vendors': summary?.catalog.vendors,
    '/customers': summary?.catalog.customers,
    '/administration/branches': summary?.catalog.branches,
  };
  const [collapsed, setCollapsed] = useState<string[]>([]);

  const toggle = (title: string) =>
    setCollapsed((prev) => (prev.includes(title) ? prev.filter((t) => t !== title) : [...prev, title]));

  // Build subject roles: admin bypasses all permission checks
  const subjectRoles = isAdmin ? ['*'] : permissions;

  const initials = user?.username ? user.username.slice(0, 2).toUpperCase() : '??';

  return (
    <aside
      inert={!open}
      className={cn(
        // Below md the sidebar is an off-canvas drawer over the page; from md up it sits in the flow.
        'fixed inset-y-0 left-0 z-50 h-dvh w-64 max-w-[85vw] transition-transform duration-200 md:static md:z-auto md:h-screen md:max-w-none md:shrink-0 md:transition-[margin] bg-sidebar text-sidebar-foreground border-r border-sidebar-border flex flex-col overflow-hidden',
        !open && '-translate-x-full md:translate-x-0 md:-ml-64',
      )}
    >
      {/* Brand: the company's own logo on a light tile when it has one, the Medicore mark otherwise */}
      <div className="flex items-center gap-3 px-5 pt-5 pb-4">
        {logo ? (
          <span className="flex items-center rounded-xl bg-white px-2 py-1.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logo} alt="Company logo" className="max-h-10 max-w-[8rem] object-contain" />
          </span>
        ) : (
          <MedicoreLogo size={40} tone="light" />
        )}
        <button
          type="button"
          onClick={onToggle}
          aria-label="Hide sidebar"
          className="ml-auto p-2 shrink-0 hover:bg-sidebar-accent rounded-lg transition-colors"
        >
          <PanelLeft className="w-5 h-5 text-sidebar-muted" />
        </button>
      </div>

      {/* The top bar drops its branch selector below md, so it sits here instead. */}
      {!hidesBranchFilter(pathname) && (
        <div className="px-4 pb-3 md:hidden [&_button]:!w-auto [&_button]:min-w-0 [&_button]:flex-1">
          <BranchFilter filter={branchFilter} viewing />
        </div>
      )}

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 pb-4">
        {navSections
          .filter((section) => !section.requires || can(subjectRoles, section.requires))
          // Hide group headings with no visible items
          .filter((section) => section.items.some((item) => can(subjectRoles, item.requires)))
          .map((section, index) => {
            const hasHeading = section.title !== HEADINGLESS_SECTION;
            const isOpen = !hasHeading || !collapsed.includes(section.title);
            return (
              <div
                key={section.title}
                className={cn(index > 0 && 'mt-2 pt-2', hasHeading && index > 0 && 'border-t border-sidebar-border/60')}
              >
                {hasHeading && (
                  <button
                    type="button"
                    onClick={() => toggle(section.title)}
                    aria-expanded={isOpen}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-sidebar-muted hover:text-white"
                  >
                    <span>{section.title}</span>
                    <ChevronUp className={cn('w-4 h-4 transition-transform', !isOpen && 'rotate-180')} />
                  </button>
                )}
                <div className={cn('space-y-0.5', !isOpen && 'hidden')}>
                  {section.items
                    .filter((item) => !item.requires || can(subjectRoles, item.requires))
                    .map((item) => {
                      const isActive = item.href === active;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => {
                            if (window.matchMedia('(max-width: 767px)').matches) onToggle();
                          }}
                          className={cn(
                            'flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors',
                            isActive
                              ? 'bg-[#12B5A0] text-[#04211D] shadow-sm'
                              : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-white',
                          )}
                        >
                          <item.icon className="w-5 h-5 shrink-0" />
                          <span className="min-w-0 flex-1 truncate">{item.label}</span>
                          {item.href === PROCESS_ORDERS_HREF && pendingOrders > 0 && (
                            <span
                              title={`${pendingOrders} pending ${pendingOrders === 1 ? 'order' : 'orders'} to process`}
                              aria-label={`${pendingOrders} pending ${pendingOrders === 1 ? 'order' : 'orders'} to process`}
                              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-red-500 text-white ring-2 ring-sidebar"
                            >
                              <BellRing className="h-3.5 w-3.5 animate-pulse" />
                            </span>
                          )}
                          {counts[item.href] !== undefined && (
                            <span
                              className={cn(
                                'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums',
                                isActive ? 'bg-[#04211D]/15 text-[#04211D]' : 'bg-sidebar-accent text-sidebar-muted',
                              )}
                            >
                              {counts[item.href]}
                            </span>
                          )}
                          {item.comingSoon && (
                            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-sidebar-accent text-sidebar-muted">
                              Soon
                            </span>
                          )}
                        </Link>
                      );
                    })}
                </div>
              </div>
            );
          })}
      </nav>

      {/* Signed-in user */}
      <div className="p-3 border-t border-sidebar-border">
        <div className="flex items-center gap-3 rounded-2xl bg-sidebar-accent px-3 py-2.5">
          <div className="w-9 h-9 shrink-0 rounded-full bg-[#4FE3C8] flex items-center justify-center font-display text-sm font-bold text-[#0A1F1C]">
            {initials}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">{user?.username}</p>
            <p className="truncate text-xs text-sidebar-muted">{user?.tenantRole ?? ''}</p>
          </div>
        </div>
      </div>
    </aside>
  );
}
