'use client';

import { Alert, Button } from '@medicore/ui';

/** Shown on a form that opened with an unfinished draft put back; lets the user throw it away. */
export function DraftNotice({ what, onDiscard }: { what: string; onDiscard: () => void }) {
  return (
    <Alert className="flex items-center justify-between gap-3">
      <span>Resumed your unfinished {what}.</span>
      <Button type="button" variant="outline" size="sm" onClick={onDiscard}>
        Discard draft
      </Button>
    </Alert>
  );
}
