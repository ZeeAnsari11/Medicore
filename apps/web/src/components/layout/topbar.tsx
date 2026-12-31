'use client';

import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Lock, LogOut, Moon, Sun, Settings, PanelLeft, Bell } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { useDarkMode } from '@/hooks/use-dark-mode';
import { useBranchFilter } from '@/hooks/use-branch-filter';
import { BranchFilter, hidesBranchFilter } from '@/components/branch-filter';
import { usePermissions } from '@/hooks/use-permissions';
import { usePendingOrderCount } from '@/hooks/use-sales';
import { GlobalSearch } from './global-search';
import { usePinLock } from './pin-lock';
import { navSections } from './nav-config';
import { TopbarActionsTarget, TopbarSlotTarget } from './topbar-slot';
import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@medicore/ui';

/** TENANT_SUPER_ADMIN -> Tenant super admin */
const roleLabel = (r?: string | null) => (r ? r.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()) : '');

interface TopbarProps {
  sidebarOpen: boolean;
  onShowSidebar: () => void;
}

export function Topbar({ sidebarOpen, onShowSidebar }: TopbarProps) {
  const { user, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const { isDark, toggleDarkMode } = useDarkMode();
  const branchFilter = useBranchFilter();
  const { has } = usePermissions();
  const { lock } = usePinLock();
  const pendingOrders = usePendingOrderCount(has('process_orders:read'));

  const handleLogout = () => {
    logout();
    router.replace('/login');
  };

  // Longest matching nav href wins, so /sales/new still reads as "Sales" when no page fills the slot.
  const defaultTitle =
    navSections
      .flatMap((section) => section.items)
      .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
      .sort((a, b) => b.href.length - a.href.length)[0]?.label ?? 'Medicore';

  const hideBranchFilter = hidesBranchFilter(pathname);

  const initials = user?.username ? user.username.slice(0, 2).toUpperCase() : '??';

  return (
    <header className="sticky top-0 z-40 bg-card/95 backdrop-blur border-b border-border">
      <div className="px-3 sm:px-8 min-h-[60px] py-2 sm:py-0 flex flex-wrap items-center justify-between gap-y-2">
        {/* Left: page-provided title (TopbarContent) or the default route title */}
        <div className="flex min-w-[9rem] flex-1 items-center pr-2 sm:min-w-0 sm:pr-4">
          {/* The hide button lives in the sidebar header; this one only appears once the sidebar is hidden. */}
          {!sidebarOpen && (
            <button
              type="button"
              onClick={onShowSidebar}
              aria-label="Show sidebar"
              className="mr-3 p-2 shrink-0 hover:bg-accent rounded-lg transition-colors"
            >
              <PanelLeft className="w-5 h-5 text-slate-600 dark:text-slate-400" />
            </button>
          )}
          <TopbarSlotTarget className="peer flex min-w-0 items-center gap-3 overflow-x-clip" />
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[13px] text-muted-foreground peer-[:not(:empty)]:hidden">
            <span>Medicore</span>
            <span aria-hidden>/</span>
            <span className="truncate font-semibold text-foreground">{defaultTitle}</span>
          </nav>
        </div>

        {/* Middle: jump to any page */}
        <GlobalSearch className="mx-3 hidden w-full max-w-md flex-1 lg:block" />

        {/* Right: Actions */}
        <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-1 sm:gap-2">
          {/* Below md the branch selector lives in the sidebar drawer. */}
          {!hideBranchFilter && (
            <div className="hidden md:block">
              <BranchFilter filter={branchFilter} viewing />
            </div>
          )}

          {/* Page actions (PageHeader) */}
          {/* Below sm, "+ Add" style actions collapse to just the plus so the bar stays on one row. */}
          <TopbarActionsTarget className="mr-1 flex items-center gap-2 sm:mr-2 max-sm:[&_button:has(>svg.lucide-plus)]:text-[0px] max-sm:[&_svg.lucide-plus]:!mr-0" />

          {has('process_orders:read') && (
            <Link href="/sales/process-orders" aria-label={`${pendingOrders} orders to process`} title="Orders waiting to be processed" className="relative p-2 hover:bg-accent rounded-lg transition-colors">
              <Bell className="w-[18px] h-[18px] text-muted-foreground" />
              {pendingOrders > 0 && (
                <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#D92D20] px-1 text-[10px] font-bold text-white">{pendingOrders}</span>
              )}
            </Link>
          )}

          <button onClick={lock} className="p-2 hover:bg-accent rounded-lg transition-colors" aria-label="Lock screen" title="Lock screen">
            <Lock className="w-[18px] h-[18px] text-muted-foreground" />
          </button>

          {/* Dark Mode Toggle */}
          <button
            onClick={toggleDarkMode}
            className="p-2 hover:bg-accent rounded-lg transition-colors"
            aria-label="Toggle dark mode"
          >
            {isDark ? (
              <Sun className="w-[18px] h-[18px] text-amber-500" />
            ) : (
              <Moon className="w-[18px] h-[18px] text-muted-foreground" />
            )}
          </button>

          {/* User Menu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex items-center gap-3 px-1.5 sm:px-3 py-1.5 hover:bg-accent rounded-lg transition-colors">
                <div className="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center text-xs font-bold text-white shadow-sm">
                  {initials}
                </div>
                {/* On the full-width document forms the bar is crowded; keep just the avatar below 2xl. */}
                <div className={cn('hidden text-left', hideBranchFilter ? '2xl:block' : 'sm:block')}>
                  <p className="text-[13px] font-semibold text-slate-900 dark:text-white">
                    {user?.username}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{roleLabel(user?.tenantRole)}</p>
                </div>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="font-semibold">My Account</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => router.push('/settings')} className="cursor-pointer">
                <Settings className="w-4 h-4 mr-2" />
                <span>Account Settings</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={handleLogout}
                className="text-red-600 dark:text-red-400 cursor-pointer focus:text-red-600 dark:focus:text-red-400"
              >
                <LogOut className="w-4 h-4 mr-2" />
                <span>Sign Out</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
}
