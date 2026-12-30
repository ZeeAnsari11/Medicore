import { fitText } from '../../../common/pdf/fit-text';
import PDFDocument from 'pdfkit';
import type { SupplyReportHeader } from '@medicore/shared-types';
import { drawPageFooters, drawReportHeader } from '../../../common/pdf/report-header';
import { moneyAmount } from '../../../common/money/whole-amount';

export const MARGIN = 28;
export const GREEN = '#1b5e20';
export const GREY = '#555555';
export const LIGHT = '#bdbdbd';

/** 1,235 — whole rupees with thousands separators, as on the printed sheets. */
export const money = (n: number) => moneyAmount(n);

/** `x DR` when the customer owes us, `x CR` when we owe them. */
export const drCr = (n: number) => (n === 0 ? '0' : `${money(Math.abs(n))} ${n > 0 ? 'DR' : 'CR'}`);

export const dayLabel = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Printed in the business time zone (Asia/Karachi, UTC+5). */
export const karachi = (iso: string, withTime = false) =>
  new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Asia/Karachi',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit', hour12: true } : {}),
  });

export const newDocument = () => new PDFDocument({ size: 'A4', layout: 'portrait', margin: MARGIN, bufferPages: true });

export const pageWidth = (doc: PDFKit.PDFDocument) => doc.page.width - MARGIN * 2;

/** Bottom of the usable area; the footer lives below it. */
export const bottomOf = (doc: PDFKit.PDFDocument) => doc.page.height - MARGIN - 34;

/**
 * The shared report header: business name, branch address and title centred; branch on the left; the date
 * range on the right. Returns the y to continue from.
 */
export function letterhead(doc: PDFKit.PDFDocument, h: SupplyReportHeader, title: string, logo?: Buffer): number {
  return drawReportHeader(doc, {
    businessName: h.companyName,
    logo,
    businessAddress: [h.branchAddress, h.branchPhone].filter(Boolean).join('  ·  ') || h.branchName,
    title,
    left: [h.branchName],
    dateRange: { from: h.from, to: h.to },
    tight: true,
  });
}

export function rule(doc: PDFKit.PDFDocument, y: number, color = LIGHT) {
  doc.moveTo(MARGIN, y).lineTo(MARGIN + pageWidth(doc), y).strokeColor(color).lineWidth(0.6).stroke();
}

/** Draws the shared footer (Prepared By / Print Date / Page i of n) at the very bottom of every page, once the page count is known. */
export function stampPages(doc: PDFKit.PDFDocument, h: SupplyReportHeader) {
  drawPageFooters(doc, { preparedBy: h.printedBy, printedAt: new Date(h.printedAt) });
}

/** "Order Booker: A, B   City: Kasur" for the filters that were set; empty when none. */
export function filterLine(h: SupplyReportHeader): string {
  const f = h.filters;
  if (!f) return '';
  const parts: string[] = [];
  if (f.orderBookers?.length) parts.push(`Order Booker: ${f.orderBookers.join(', ')}`);
  if (f.cities?.length) parts.push(`City: ${f.cities.join(', ')}`);
  if (f.territories?.length) parts.push(`Territory: ${f.territories.join(', ')}`);
  if (f.customers?.length) parts.push(`Customer: ${f.customers.join(', ')}`);
  if (f.manufacturers?.length) parts.push(`Manufacturer: ${f.manufacturers.join(', ')}`);
  return parts.join('     ');
}

/** The filter line under the title (one truncated line); returns the y to continue from. */
export function drawFilters(doc: PDFKit.PDFDocument, h: SupplyReportHeader, y: number): number {
  const text = filterLine(h);
  if (!text) return y;
  doc.font('Helvetica').fontSize(8).fillColor('#000');
  doc.text(fitText(doc, text, pageWidth(doc)), MARGIN, y, { width: pageWidth(doc), height: 10, lineBreak: false });
  return y + 11;
}
