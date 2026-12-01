'use client';

import { useId, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

interface CollapsibleCardProps {
  title: string;
  /** Shown next to the title, e.g. "2 payments", so a folded section still says what is inside. */
  summary?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}

/** A titled section whose heading folds and unfolds its content on every screen size. */
export function CollapsibleCard({ title, summary, defaultOpen = true, children }: CollapsibleCardProps) {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();
  return (
    <div className="space-y-2">
      <button
        type="button"
        className="flex w-full items-center gap-2 text-left text-sm font-medium"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen((v) => !v)}
      >
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', !open && '-rotate-90')} />
        <span>{title}</span>
        {summary && <span className="text-xs font-normal text-muted-foreground">{summary}</span>}
      </button>
      <div id={contentId} hidden={!open}>
        {children}
      </div>
    </div>
  );
}
