'use client';

import * as React from 'react';
import { Check, ChevronsUpDown, Plus } from 'lucide-react';
import { cn } from '../lib/cn';
import { Button } from '../primitives/button';
import { Input } from '../primitives/input';
import { Popover, PopoverTrigger, PopoverContent } from '../primitives/popover';
import { PlaceChip } from '../primitives/place-chip';

export interface ComboboxOption {
  value: string;
  label: string;
  /** A place shown as a pin chip after the label (e.g. a customer's territory); searched together with the label. */
  place?: string;
  /** Short detail shown right after the label (e.g. a product's packing); searched together with the label. */
  detail?: string;
  /** Secondary text shown beside the label (e.g. a product's generic name); searchable when `hintSearchLabel` is on. */
  hint?: string;
  /** A small count capsule after the label (e.g. a product's stock): green when above 0, red at 0 or below. */
  badge?: number;
}

export interface ComboboxWithCreateProps {
  options: ComboboxOption[];
  value?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  /**
   * Renders a persistent "+ Create new <search term>" row. Opens the caller's
   * own creation dialog (over the current form, per the nested-entity-creation
   * UX rule) — this component only surfaces the entry point.
   */
  onCreateNew?: (searchTerm: string) => void;
  createLabel?: (searchTerm: string) => string;
  /**
   * Adds a checkbox with this label under the search box. While ticked, the search matches the options'
   * `hint` instead of their label (e.g. "Search by generic name"). It resets each time the list closes.
   */
  hintSearchLabel?: string;
  disabled?: boolean;
  className?: string;
  /** Applied to the trigger button — lets callers target it for imperative focus (e.g. after appending a new row). */
  id?: string;
  /** Element ids (e.g. the Rate field): while open, the list is as wide as from the trigger's left edge to the right edge of the rightmost of these that exist. */
  widenToIds?: string[];
  /** A CSS width (e.g. "46rem") the list is at least as wide as, for long names and generic names. Still capped to the screen. */
  contentMinWidth?: string;
  /** Forwarded to the popover content; call preventDefault to keep focus from returning to the trigger. */
  onCloseAutoFocus?: (event: Event) => void;
}

function scrollOnWheel(e: WheelEvent) {
  const el = e.currentTarget as HTMLElement;
  if (el.scrollHeight <= el.clientHeight) return;
  e.preventDefault();
  e.stopPropagation();
  el.scrollTop += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
}

export function ComboboxWithCreate({
  options,
  value,
  onChange,
  placeholder = 'Select...',
  searchPlaceholder = 'Search...',
  emptyMessage = 'No results found.',
  onCreateNew,
  createLabel = (term) => (term ? `Create "${term}"` : 'Create new'),
  hintSearchLabel,
  disabled,
  className,
  id,
  widenToIds,
  contentMinWidth,
  onCloseAutoFocus,
}: ComboboxWithCreateProps) {
  const [open, setOpen] = React.useState(false);
  const [wideWidth, setWideWidth] = React.useState<number | undefined>();
  React.useLayoutEffect(() => {
    if (!open || !widenToIds?.length || !id) return setWideWidth(undefined);
    const left = document.getElementById(id)?.getBoundingClientRect().left;
    const right = Math.max(0, ...widenToIds.map((t) => document.getElementById(t)?.getBoundingClientRect().right ?? 0));
    setWideWidth(left !== undefined && right > left ? right - left : undefined);
  }, [open, widenToIds, id]);
  const [search, setSearch] = React.useState('');
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [byHint, setByHint] = React.useState(false);
  const listId = React.useId();
  const optionId = (i: number) => `${listId}-opt-${i}`;

  const selected = options.find((option) => option.value === value);
  const needle = search.toLowerCase();
  const filtered = search
    ? options.filter((option) => (byHint ? (option.hint ?? '') : `${option.label} ${option.detail ?? ''} ${option.place ?? ''}`).toLowerCase().includes(needle))
    : options;

  // The optional "Create new" row is the last keyboard-reachable row.
  const rowCount = filtered.length + (onCreateNew ? 1 : 0);

  const listRef = React.useRef<HTMLDivElement | null>(null);
  // Opened from inside a modal dialog, this list sits outside it and the dialog's scroll lock cancels the wheel / two-finger
  // scroll. So the list scrolls itself from the wheel event instead of relying on the browser's default scrolling.
  const attachList = React.useCallback((el: HTMLDivElement | null) => {
    listRef.current?.removeEventListener('wheel', scrollOnWheel);
    listRef.current = el;
    el?.addEventListener('wheel', scrollOnWheel, { passive: false });
  }, []);
  React.useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const handleSelect = (optionValue: string) => {
    onChange(optionValue);
    setOpen(false);
    setSearch('');
  };

  const handleCreate = () => {
    onCreateNew?.(search);
    setOpen(false);
    setSearch('');
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setActiveIndex(0);
        if (!next) setByHint(false);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          id={id}
          variant="outline"
          disabled={disabled}
          className={cn('w-full justify-between font-normal', !selected && 'text-muted-foreground', className)}
        >
          {selected ? (
            // flex-1 so the 50% cap below is measured against the whole box, not a shrink-wrapped span (which cut the chip short).
            <span className="flex min-w-0 flex-1 items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-left">{selected.label}</span>
              {selected.place && <PlaceChip className="max-w-[50%] shrink-0">{selected.place}</PlaceChip>}
            </span>
          ) : (
            placeholder
          )}
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[max(var(--radix-popover-trigger-width),28rem)] max-w-[calc(100vw-2rem)] p-0"
        style={wideWidth ? { width: wideWidth } : contentMinWidth ? { width: `max(var(--radix-popover-trigger-width), ${contentMinWidth})` } : undefined}
        align="start"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <div className="border-b border-border p-2">
          <Input
            autoFocus
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-activedescendant={rowCount > 0 ? optionId(activeIndex) : undefined}
            placeholder={searchPlaceholder}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              // The first match is highlighted whenever the results change.
              setActiveIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                if (rowCount === 0) return;
                setActiveIndex((i) => (e.key === 'ArrowDown' ? (i + 1) % rowCount : (i - 1 + rowCount) % rowCount));
              } else if (e.key === 'Home' || e.key === 'End') {
                e.preventDefault();
                if (rowCount > 0) setActiveIndex(e.key === 'Home' ? 0 : rowCount - 1);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const option = filtered[activeIndex];
                if (option) handleSelect(option.value);
                else if (onCreateNew && activeIndex === filtered.length) handleCreate();
              }
            }}
          />
          {hintSearchLabel && (
            <label className="mt-2 flex cursor-pointer items-center gap-2 px-1 text-xs text-muted-foreground">
              <input
                type="checkbox"
                className="size-3.5 accent-primary"
                checked={byHint}
                onChange={(e) => {
                  setByHint(e.target.checked);
                  setActiveIndex(0);
                }}
              />
              {hintSearchLabel}
            </label>
          )}
        </div>
        <div ref={attachList} id={listId} role="listbox" className="max-h-64 overflow-y-auto p-1">
          {filtered.length === 0 && !onCreateNew && (
            <p className="px-2 py-4 text-center text-sm text-muted-foreground">{emptyMessage}</p>
          )}
          {filtered.map((option, index) => (
            <button
              key={option.value}
              id={optionId(index)}
              data-index={index}
              data-active={index === activeIndex}
              role="option"
              aria-selected={option.value === value}
              tabIndex={-1}
              type="button"
              onClick={() => handleSelect(option.value)}
              onMouseMove={() => index !== activeIndex && setActiveIndex(index)}
              className={cn(
                'flex w-full items-start gap-2 rounded-sm px-2 py-1.5 text-left text-sm outline-none data-[active=true]:bg-accent data-[active=true]:text-accent-foreground',
                // Rows with a stock capsule are lined up and separated, like the Products list.
                option.badge !== undefined && 'items-center rounded-none border-b border-border/60 py-0.5',
              )}
            >
              <Check className={cn('mt-0.5 size-4 shrink-0', option.value === value ? 'opacity-100' : 'opacity-0')} />
              <span className={cn('min-w-0 flex-1 break-words', option.place ? 'font-medium' : '')}>
                {option.label}
                {option.detail && <span className="ml-2 text-xs font-bold text-muted-foreground">{option.detail}</span>}
              </span>
              {option.badge !== undefined && (
                <span
                  className={cn(
                    'ml-2 inline-flex min-w-7 shrink-0 items-center justify-center self-center rounded-full px-2.5 py-0 text-xs font-semibold leading-5',
                    option.badge > 0
                      ? 'bg-[#ECFDF3] text-[#067647] dark:bg-emerald-500/15 dark:text-emerald-300'
                      : 'bg-[#FEF3F2] text-[#B42318] dark:bg-red-500/15 dark:text-red-300',
                  )}
                >
                  {option.badge}
                </span>
              )}
              {option.place && <PlaceChip className="ml-2 max-w-[45%] shrink-0 self-start">{option.place}</PlaceChip>}
              {option.hint && <span className="ml-2 max-w-[45%] shrink-0 break-words text-right text-xs text-muted-foreground">{option.hint}</span>}
            </button>
          ))}
          {onCreateNew && (
            <button
              id={optionId(filtered.length)}
              data-index={filtered.length}
              data-active={activeIndex === filtered.length}
              role="option"
              aria-selected={false}
              tabIndex={-1}
              type="button"
              onClick={handleCreate}
              onMouseMove={() => activeIndex !== filtered.length && setActiveIndex(filtered.length)}
              className="sticky -bottom-1 z-10 flex w-full items-center gap-2 rounded-sm border-t border-border bg-popover px-2 py-2 text-left text-sm text-primary outline-none data-[active=true]:bg-accent"
            >
              <Plus className="size-4" />
              {createLabel(search)}
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
