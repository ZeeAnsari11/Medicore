'use client';

import { useEffect, useRef, useState } from 'react';
import { useFormDraft } from '@/hooks/use-form-draft';

/**
 * Keeps what was typed in a create form (a dialog or a page) when it is closed or left without saving, and puts it back
 * the next time it opens. `values` must be plain data (never passwords). While `open`, every change is saved; an empty
 * form (`isEmpty`) removes the draft. After a successful save call `clear()`, otherwise the saved values would come back.
 *
 * `apply` receives the saved values when the form opens; keep it a stable function or a plain setter bundle: it only runs
 * once per opening.
 */
export function useDialogDraft<T>(
  name: string,
  open: boolean,
  values: T,
  apply: (saved: T) => void,
  isEmpty: (values: T) => boolean,
) {
  const draft = useFormDraft<T>(name, true);
  const [resumed, setResumed] = useState(false);
  const [ready, setReady] = useState(false);
  const applied = useRef(apply);
  applied.current = apply;
  const empty = useRef(isEmpty);
  empty.current = isEmpty;

  // Opening: put the saved values back (once per opening); closing: stop saving until the next opening.
  useEffect(() => {
    if (!open || !draft.enabled) {
      setReady(false);
      setResumed(false);
      return;
    }
    const saved = draft.read();
    if (saved && !empty.current(saved)) {
      applied.current(saved);
      setResumed(true);
    }
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, draft.enabled]);

  // The values are compared by content, so a new object with the same fields does not rewrite the draft.
  const json = JSON.stringify(values);
  useEffect(() => {
    if (!open || !ready) return;
    const current = JSON.parse(json) as T;
    draft.write(empty.current(current) ? null : current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ready, json]);

  return {
    resumed,
    /** Call after a successful save, and from "Discard draft". */
    clear: () => {
      draft.clear();
      setResumed(false);
    },
  };
}
