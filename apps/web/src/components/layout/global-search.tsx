'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import { can, cn } from '@medicore/ui';
import { usePermissions } from '@/hooks/use-permissions';
import { navSections } from './nav-config';

/** Jump to any page you may open: type part of its name, Enter opens the first match. Cmd/Ctrl+K focuses the box. */
export function GlobalSearch({ className }: { className?: string }) {
  const router = useRouter();
  const { isAdmin, permissions } = usePermissions();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const subjectRoles = isAdmin ? ['*'] : permissions;

  const pages = useMemo(
    () =>
      navSections.flatMap((section) =>
        section.items
          .filter((item) => !item.requires || can(subjectRoles, item.requires))
          .map((item) => ({ label: item.label, href: item.href, group: section.title, icon: item.icon })),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isAdmin, permissions],
  );
  const matches = q.trim()
    ? pages.filter((p) => `${p.label} ${p.group}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8)
    : [];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const go = (href: string) => {
    setQ('');
    setOpen(false);
    inputRef.current?.blur();
    router.push(href);
  };

  return (
    <div className={cn('relative', className)}>
      <label className="flex h-9 items-center gap-2 rounded-lg border border-input bg-muted/40 px-3 text-sm text-muted-foreground focus-within:border-primary focus-within:bg-card focus-within:ring-2 focus-within:ring-ring">
        <Search className="size-4 shrink-0" />
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') setActive((a) => Math.min(a + 1, matches.length - 1));
            else if (e.key === 'ArrowUp') setActive((a) => Math.max(a - 1, 0));
            else if (e.key === 'Enter' && matches[active]) go(matches[active].href);
            else if (e.key === 'Escape') inputRef.current?.blur();
          }}
          placeholder="Search pages and menus"
          aria-label="Search pages and menus"
          className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground"
        />
        <kbd className="hidden rounded border border-border bg-card px-1.5 text-[10px] font-semibold sm:block">⌘K</kbd>
      </label>
      {open && matches.length > 0 && (
        <ul className="absolute left-0 right-0 top-full z-50 mt-1.5 overflow-hidden rounded-lg border border-border bg-popover py-1 shadow-[var(--shadow-lg)]">
          {matches.map((m, i) => (
            <li key={m.href}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(m.href)}
                className={cn('flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm', i === active ? 'bg-accent text-accent-foreground' : 'hover:bg-muted')}
              >
                <m.icon className="size-4 text-muted-foreground" />
                <span className="flex-1 truncate">{m.label}</span>
                <span className="text-[11px] text-muted-foreground">{m.group}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
