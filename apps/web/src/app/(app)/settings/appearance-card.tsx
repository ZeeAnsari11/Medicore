'use client';

import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { Button, Card, CardContent, CardHeader, CardTitle } from '@medicore/ui';
import { DEFAULT_THEME_ID, THEMES, applyTheme, storedThemeId } from '@/lib/themes';

/** Settings > Theme: pick the accent colour for the whole app and for downloaded report PDFs. */
export function AppearanceCard() {
  const [current, setCurrent] = useState(DEFAULT_THEME_ID);
  useEffect(() => setCurrent(storedThemeId()), []);
  const choose = (id: string) => {
    applyTheme(id);
    setCurrent(id);
  };
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="text-base">Theme</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            The colour used across the app and on downloaded report PDFs. Printed pages and invoices keep the standard colours.
          </p>
        </div>
        <Button variant="outline" size="sm" disabled={current === DEFAULT_THEME_ID} onClick={() => choose(DEFAULT_THEME_ID)}>
          Reset to default
        </Button>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-4">
          {THEMES.map((t) => {
            const on = t.id === current;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => choose(t.id)}
                aria-pressed={on}
                className={`overflow-hidden rounded-xl border text-left shadow-[var(--shadow-sm)] transition ${on ? 'ring-2 ring-primary' : 'hover:border-primary/50'}`}
              >
                <div className="flex h-14">
                  <span className="flex-[3]" style={{ background: t.scale[6] }} />
                  <span className="flex-[1]" style={{ background: t.scale[0] }} />
                  <span className="flex-[1]" style={{ background: t.navy }} />
                </div>
                <div className="flex items-center justify-between gap-2 bg-card px-3 py-2">
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-semibold">{t.name}</div>
                    <div className="text-xs text-muted-foreground">{t.scale[6]}</div>
                  </div>
                  {on && <Check className="size-4 shrink-0 text-primary" />}
                </div>
              </button>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
