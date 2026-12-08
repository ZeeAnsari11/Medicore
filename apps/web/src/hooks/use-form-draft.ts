'use client';

import { useCallback, useRef } from 'react';
import { useAuth } from '@/hooks/use-auth';

/** A draft older than this is dropped instead of resumed. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Keeps an unfinished form (a new sale, a new purchase) in this browser, so leaving the page for another menu and coming
 * back resumes it where it was. One draft per form, per user: `draft:<name>:<tenant>:<user>`. Storage can be unavailable
 * (private mode, full), so every access is guarded and a failure just means no draft.
 */
export function useFormDraft<T>(name: string, enabled = true) {
  const { user } = useAuth();
  const key = user ? `draft:${name}:${user.tenantId}:${user.userId}` : null;
  // After an explicit Cancel the form is about to unmount: nothing may write the draft back.
  const blocked = useRef(false);

  const read = useCallback((): T | null => {
    if (!key) return null;
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return null;
      const stored = JSON.parse(raw) as { savedAt: number; data: T };
      if (Date.now() - stored.savedAt > MAX_AGE_MS) {
        window.localStorage.removeItem(key);
        return null;
      }
      return stored.data;
    } catch {
      return null;
    }
  }, [key]);

  /** Saves the draft, or removes it when `data` is null (nothing worth keeping). */
  const write = useCallback(
    (data: T | null) => {
      if (!key || blocked.current) return;
      try {
        if (data === null) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data }));
      } catch {
        // ignore
      }
    },
    [key],
  );

  /** Removes the draft; `leaving` also stops it being written again while the page unmounts. */
  const clear = useCallback(
    (leaving = false) => {
      if (leaving) blocked.current = true;
      if (!key) return;
      try {
        window.localStorage.removeItem(key);
      } catch {
        // ignore
      }
    },
    [key],
  );

  return { enabled: enabled && !!key, read, write, clear };
}
