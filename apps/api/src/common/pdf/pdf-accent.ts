import { AsyncLocalStorage } from 'node:async_hooks';
import type { NextFunction, Request, Response } from 'express';

const store = new AsyncLocalStorage<{ accent: string }>();
const HEX = /^#[0-9a-fA-F]{6}$/;

/** Reads the web app's selected theme colour (X-Theme-Accent) so every PDF built in this request can use it. */
export function pdfAccentMiddleware(req: Request, _res: Response, next: NextFunction) {
  const raw = req.header('x-theme-accent');
  if (raw && HEX.test(raw)) store.run({ accent: raw }, next);
  else next();
}

/** The theme colour for PDF headings and rules; black when none was sent (the default look). */
export const pdfAccent = (fallback = '#000'): string => store.getStore()?.accent ?? fallback;

/** A pale tint of the theme colour for table header bands; the standard light grey when no theme was sent. */
export function pdfTint(fallback = '#f0f0f0'): string {
  const a = store.getStore()?.accent;
  if (!a) return fallback;
  const mix = (i: number) => Math.round(parseInt(a.slice(i, i + 2), 16) * 0.14 + 255 * 0.86).toString(16).padStart(2, '0');
  return `#${mix(1)}${mix(3)}${mix(5)}`;
}
