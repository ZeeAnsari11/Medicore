'use client';

import * as React from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../lib/cn';
import { Popover, PopoverContent, PopoverTrigger } from '../primitives/popover';

/**
 * A date box with its own calendar, used wherever the app asked for `<Input type="date">`. It behaves like the browser's:
 * the value is a "yyyy-mm-dd" string, `onChange` gets an event whose `target.value` is that string ("" when cleared), and
 * `min` / `max` limit the dates. The limits are enforced here: days outside them cannot be picked and a typed date outside
 * them is not accepted.
 */
export interface DateInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'defaultValue' | 'onChange' | 'min' | 'max'> {
  value?: string;
  defaultValue?: string;
  min?: string;
  max?: string;
  onChange?: (event: React.ChangeEvent<HTMLInputElement>) => void;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const pad = (n: number, width = 2) => String(n).padStart(width, '0');
const toYmd = (y: number, m: number, d: number) => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
const daysIn = (y: number, m: number) => new Date(y, m, 0).getDate();

/** "yyyy-mm-dd" (an ISO timestamp is cut to its date) -> parts, or null when it is not a real date. */
function parse(value: string | undefined): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '');
  if (!match) return null;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m) ? { y, m, d } : null;
}

const todayYmd = () => {
  const now = new Date();
  return toYmd(now.getFullYear(), now.getMonth() + 1, now.getDate());
};

const display = (value: string | undefined) => {
  const p = parse(value);
  return p ? `${pad(p.d)}/${pad(p.m)}/${pad(p.y, 4)}` : '';
};

/** Typed digits as dd/mm/yyyy, adding the slashes as they go. */
const formatDigits = (digits: string) =>
  digits.length > 4 ? `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}` : digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;

const DateInput = React.forwardRef<HTMLInputElement, DateInputProps>(
  (
    { className, value, defaultValue, min, max, onChange, onBlur, onFocus, disabled, readOnly, id, name, required, placeholder, ...rest },
    ref,
  ) => {
    const controlled = value !== undefined;
    const [inner, setInner] = React.useState(defaultValue ?? '');
    const current = (controlled ? value : inner) ?? '';
    const [draft, setDraft] = React.useState<string | null>(null);
    const [rejected, setRejected] = React.useState(false);
    const [open, setOpen] = React.useState(false);
    const [view, setView] = React.useState(() => {
      const p = parse(current) ?? parse(todayYmd())!;
      return { y: p.y, m: p.m };
    });

    const allowed = (ymd: string) => (!min || ymd >= min.slice(0, 10)) && (!max || ymd <= max.slice(0, 10));

    const commit = (next: string) => {
      if (!controlled) setInner(next);
      const target = { value: next, name, id };
      onChange?.({ target, currentTarget: target } as unknown as React.ChangeEvent<HTMLInputElement>);
    };

    const handleType = (typed: string) => {
      const digits = typed.replace(/\D/g, '').slice(0, 8);
      setDraft(formatDigits(digits));
      if (digits.length === 0) {
        setRejected(false);
        if (current) commit('');
        return;
      }
      if (digits.length < 8) {
        setRejected(false);
        return;
      }
      const ymd = toYmd(Number(digits.slice(4)), Number(digits.slice(2, 4)), Number(digits.slice(0, 2)));
      if (parse(ymd) && allowed(ymd)) {
        setRejected(false);
        commit(ymd);
      } else {
        // Not a real date, or outside min/max: not accepted (the box goes red until it loses focus).
        setRejected(true);
      }
    };

    const openCalendar = (next: boolean) => {
      setOpen(next);
      if (next) {
        const p = parse(current) ?? parse(min && todayYmd() < min.slice(0, 10) ? min : max && todayYmd() > max.slice(0, 10) ? max : todayYmd())!;
        setView({ y: p.y, m: p.m });
      }
    };

    const move = (delta: number) =>
      setView((v) => {
        const index = v.y * 12 + (v.m - 1) + delta;
        return { y: Math.floor(index / 12), m: (index % 12) + 1 };
      });

    // The visible month's weeks, Sunday first; days of the neighbouring months fill the first and last rows.
    const first = new Date(view.y, view.m - 1, 1).getDay();
    const cells = Array.from({ length: 42 }, (_, i) => {
      const date = new Date(view.y, view.m - 1, 1 - first + i);
      return { ymd: toYmd(date.getFullYear(), date.getMonth() + 1, date.getDate()), day: date.getDate(), inMonth: date.getMonth() === view.m - 1 };
    });
    const today = todayYmd();
    const minYear = min ? Number(min.slice(0, 4)) : new Date().getFullYear() - 100;
    const maxYear = max ? Number(max.slice(0, 4)) : new Date().getFullYear() + 20;
    const years = Array.from({ length: Math.max(maxYear - minYear + 1, 1) }, (_, i) => minYear + i);
    if (!years.includes(view.y)) years.push(view.y);
    years.sort((a, b) => a - b);

    const text = draft ?? display(current);
    const invalid = rejected || rest['aria-invalid'] === true || rest['aria-invalid'] === 'true';

    return (
      <div
        className={cn(
          'flex h-9 w-full items-center rounded-md border border-input bg-card pl-3 text-sm shadow-sm transition-colors focus-within:ring-2 focus-within:ring-ring',
          disabled && 'cursor-not-allowed opacity-50',
          rejected && 'border-destructive',
          className,
        )}
      >
        <input
          {...rest}
          ref={ref}
          id={id}
          name={name}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder={placeholder ?? 'dd/mm/yyyy'}
          aria-invalid={invalid || undefined}
          required={required}
          disabled={disabled}
          readOnly={readOnly}
          value={text}
          title={rejected ? 'This date is not allowed here' : undefined}
          onChange={(e) => handleType(e.target.value)}
          onFocus={onFocus}
          onBlur={(e) => {
            setDraft(null);
            setRejected(false);
            onBlur?.(e);
          }}
          className="h-full min-w-0 flex-1 bg-transparent py-1 outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
        />
        <Popover open={open} onOpenChange={openCalendar}>
          <PopoverTrigger asChild>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Open calendar"
              disabled={disabled || readOnly}
              className="flex h-full shrink-0 items-center px-2.5 text-muted-foreground hover:text-foreground disabled:pointer-events-none"
            >
              <CalendarDays className="size-4" />
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-72 p-3" align="start">
            <div className="mb-2 flex items-center gap-1">
              <select
                aria-label="Month"
                className="h-8 flex-1 rounded-md border border-input bg-card px-1 text-sm"
                value={view.m}
                onChange={(e) => setView((v) => ({ ...v, m: Number(e.target.value) }))}
              >
                {MONTHS.map((name, i) => (
                  <option key={name} value={i + 1}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Year"
                className="h-8 w-[4.75rem] rounded-md border border-input bg-card px-1 text-sm"
                value={view.y}
                onChange={(e) => setView((v) => ({ ...v, y: Number(e.target.value) }))}
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              <button type="button" aria-label="Previous month" className="flex size-8 items-center justify-center rounded-md hover:bg-accent" onClick={() => move(-1)}>
                <ChevronLeft className="size-4" />
              </button>
              <button type="button" aria-label="Next month" className="flex size-8 items-center justify-center rounded-md hover:bg-accent" onClick={() => move(1)}>
                <ChevronRight className="size-4" />
              </button>
            </div>
            <div className="grid grid-cols-7 text-center text-xs text-muted-foreground">
              {WEEKDAYS.map((w, i) => (
                <div key={i} className="py-1">
                  {w}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-y-0.5">
              {cells.map((cell) => {
                const ok = allowed(cell.ymd);
                const selected = cell.ymd === current.slice(0, 10);
                return (
                  <button
                    key={cell.ymd}
                    type="button"
                    disabled={!ok}
                    aria-label={cell.ymd}
                    aria-pressed={selected}
                    onClick={() => {
                      commit(cell.ymd);
                      setDraft(null);
                      setRejected(false);
                      setOpen(false);
                    }}
                    className={cn(
                      'mx-auto flex size-8 items-center justify-center rounded-md text-sm hover:bg-accent disabled:pointer-events-none disabled:opacity-30',
                      !cell.inMonth && 'text-muted-foreground',
                      cell.ymd === today && !selected && 'border border-primary',
                      selected && 'bg-primary font-semibold text-primary-foreground hover:bg-primary',
                    )}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 flex items-center justify-between text-sm">
              {required ? (
                <span />
              ) : (
                <button
                  type="button"
                  className="rounded-md px-2 py-1 text-primary hover:bg-accent"
                  onClick={() => {
                    commit('');
                    setDraft(null);
                    setOpen(false);
                  }}
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                disabled={!allowed(today)}
                className="rounded-md px-2 py-1 text-primary hover:bg-accent disabled:pointer-events-none disabled:opacity-40"
                onClick={() => {
                  commit(today);
                  setDraft(null);
                  setOpen(false);
                }}
              >
                Today
              </button>
            </div>
          </PopoverContent>
        </Popover>
      </div>
    );
  },
);
DateInput.displayName = 'DateInput';

export { DateInput };
