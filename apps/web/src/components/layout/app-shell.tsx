'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { Sidebar } from './sidebar';
import { Topbar } from './topbar';
import { LicenseBanner } from './license-banner';
import { TopbarSlotProvider } from './topbar-slot';
import { EmptyState } from './empty-state';
import { AdminLayout } from './section-nav';
import { usePermissions } from '@/hooks/use-permissions';
import { usePrefetchLists } from '@/hooks/use-prefetch-lists';
import { useRealtimeInvalidation } from '@/hooks/use-realtime';
import { Lock } from 'lucide-react';
import { PinLockProvider } from './pin-lock';

/**
 * Alt+N (and Ctrl/Cmd+N where the browser lets a page have it) presses the page's "+ New ..." button: New Sale, New Purchase,
 * New Loan, Record an Expense and the rest. It is the first enabled button with a plus icon in the top bar's actions, so a
 * page the user may not create on (button disabled or absent) does nothing.
 */
function findNewButton() {
  return Array.from(document.querySelectorAll<HTMLButtonElement>('[data-page-actions] button')).find(
    (b) => !b.disabled && b.querySelector('svg.lucide-plus'),
  );
}

function useNewRecordShortcut() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'KeyN' || e.shiftKey || !(e.altKey || e.ctrlKey || e.metaKey)) return;
      // Not over an open dialog or menu, which already has its own focus.
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      const button = findNewButton();
      if (!button) return;
      e.preventDefault();
      button.click();
    };
    window.addEventListener('keydown', onKeyDown);

    // Marks that button so the page shows the shortcut under it (see globals.css); follows page changes.
    const label = /Mac|iPhone|iPad/.test(navigator.platform) ? 'Option+N' : 'Alt+N';
    let frame = 0;
    const mark = () => {
      frame = 0;
      const target = findNewButton();
      document.querySelectorAll('[data-new-shortcut]').forEach((el) => {
        if (el !== target) el.removeAttribute('data-new-shortcut');
      });
      if (target && target.getAttribute('data-new-shortcut') !== label) target.setAttribute('data-new-shortcut', label);
    };
    const observer = new MutationObserver(() => {
      if (!frame) frame = requestAnimationFrame(mark);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    mark();
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
}

/** Keeps every page current: the server's change notices refetch the affected data (a processed order reaches the Order Booker's Sales list). */
function LiveSync() {
  useRealtimeInvalidation(null);
  return null;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  useNewRecordShortcut();
  usePrefetchLists();
  const { hasAnyModule } = usePermissions();
  // The sidebar is an overlay drawer on phones, so start it closed there. The shell only renders
  // once the user has loaded on the client, so reading the viewport here cannot mismatch the server HTML.
  const [sidebarOpen, setSidebarOpen] = useState(
    () => typeof window === 'undefined' || !window.matchMedia('(max-width: 767px)').matches,
  );

  useEffect(() => {
    if (!isLoading) {
      if (!user) {
        router.replace('/login');
      } else if (user.systemRole === 'SUPER_ADMIN') {
        router.replace('/platform/tenants');
      }
    }
  }, [isLoading, user, router]);

  if (isLoading || !user) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
      </div>
    );
  }

  return (
    <PinLockProvider>
    <TopbarSlotProvider>
      {/* The Dashboard runs its own stream (for its Live indicator), so a second one is not opened there. */}
      {!pathname.startsWith('/dashboard') && <LiveSync />}
      {/* Printing (the page Print buttons) drops the sidebar and top bar and lets the page run over as many sheets as it needs. */}
      <div className="flex h-screen overflow-hidden bg-background print:block print:h-auto print:overflow-visible print:bg-white">
        {sidebarOpen && (
          <div
            aria-hidden
            onClick={() => setSidebarOpen(false)}
            className="fixed inset-0 z-40 bg-black/50 md:hidden"
          />
        )}
        <div className="contents print:hidden">
          <Sidebar open={sidebarOpen} onToggle={() => setSidebarOpen(false)} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col print:block">
          <div className="contents print:hidden">
            <LicenseBanner />
            <Topbar sidebarOpen={sidebarOpen} onShowSidebar={() => setSidebarOpen(true)} />
          </div>
          <main className="flex-1 overflow-y-auto p-3 sm:p-6 print:overflow-visible print:p-0">
            {hasAnyModule ? (
              <AdminLayout>{children}</AdminLayout>
            ) : (
              <EmptyState
                icon={Lock}
                title="No modules assigned"
                description="No modules assigned, contact your admin."
              />
            )}
          </main>
        </div>
      </div>
    </TopbarSlotProvider>
    </PinLockProvider>
  );
}
