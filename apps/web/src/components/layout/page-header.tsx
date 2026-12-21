'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { FilterPanel } from '@medicore/ui';
import { TopbarContent, useHasTopbarSlot } from './topbar-slot';

export function PageHeader({
  title,
  description,
  actions,
  filters,
  activeFilterCount,
  back,
  report,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  /** Filter controls for the page. In the top bar from md up; behind a Filters button in the page body on phones. */
  filters?: React.ReactNode;
  activeFilterCount?: number;
  /** Where an arrow before the title goes (the parent page); omit on top-level pages. */
  back?: { href: string; label: string };
  /** A Download Report button, placed before the page's own actions. */
  report?: React.ReactNode;
}) {
  const backLink = back && (
    <Link
      href={back.href}
      title={back.label}
      aria-label={back.label}
      className="mt-1 flex size-9 shrink-0 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground shadow-sm hover:text-foreground"
    >
      <ArrowLeft className="size-5" />
    </Link>
  );
  const inTopbar = useHasTopbarSlot();

  // In the app shell the heading sits at the top of the page, actions on its right and the filters in a row under it.
  // An empty marker in the top bar's title slot keeps the bar from repeating the page name.
  if (inTopbar) {
    return (
      <>
        <TopbarContent>
          <span hidden />
        </TopbarContent>
        <div className="mc-up mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 items-start gap-3">
            {backLink}
            <div className="min-w-0">
              <h1 className="font-display text-[1.75rem] font-bold leading-tight tracking-tight sm:text-[2.125rem]">{title}</h1>
              {description && <p className="mt-1.5 text-[15px] text-muted-foreground">{description}</p>}
            </div>
          </div>
          {(actions || report) && (
            // data-page-actions: the "+ New ..." button inside answers to Alt+N (see the app shell).
            <div data-page-actions="" className="flex flex-wrap items-center gap-3">
              {report}
              {actions}
            </div>
          )}
        </div>
        {filters && (
          <>
            <div className="mb-5 hidden flex-wrap items-center gap-3 md:flex">{filters}</div>
            <div className="mb-4 flex flex-wrap items-center gap-2 md:hidden">
              <FilterPanel activeCount={activeFilterCount}>{filters}</FilterPanel>
            </div>
          </>
        )}
      </>
    );
  }

  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="flex items-start gap-2">
        {backLink}
        <div>
          <h1 className="font-display text-[1.75rem] font-bold tracking-tight">{title}</h1>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
      </div>
      {(actions || filters || report) && (
        <div className="flex flex-wrap items-center gap-2">
          {filters}
          {report}
          {actions}
        </div>
      )}
    </div>
  );
}
