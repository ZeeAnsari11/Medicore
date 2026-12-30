import { pdfAccent } from './pdf-accent';
import { fitText } from './fit-text';

/**
 * The one header every PDF starts with: business name, address and title centred, then a two-column
 * block (left: up to four lines about the party/branch, right: date range, city) closed by a thick rule.
 * Page numbers live in the footer ({@link drawPageFooters}), not here.
 */
export interface ReportHeaderSpec {
  businessName: string;
  businessAddress?: string;
  title: string;
  /** Up to three lines, e.g. code / name / address. */
  left?: Array<string | undefined>;
  /** Print the left-hand lines in bold (invoices: who it is billed to, where, and who booked it). */
  leftBold?: boolean;
  /** ISO dates shown as "02 Aug, 2026 > 17 Nov, 2026"; a lone date is shown on its own. */
  dateRange?: { from?: string; to?: string };
  /** A single ISO date (documents such as invoices); wins over `dateRange`. */
  date?: string;
  /** Third right-hand line, e.g. the party's city. */
  rightLine?: string;
  /** Closes the header right under its lines instead of leaving room for a second one on the left. */
  tight?: boolean;
  /** The branch's logo (JPEG/PNG bytes), drawn top-left; the business name and title stay centred between it and the margin. */
  logo?: Buffer;
}

/** Room the logo takes at the top-left of a header: it is fitted into this box. */
export const LOGO_BOX = { width: 90, height: 52 };

/** Draws the logo in the top-left corner; a bad image is skipped so a report never fails over it. */
export function drawLogo(doc: PDFKit.PDFDocument, logo: Buffer | undefined, x: number, y: number): boolean {
  if (!logo) return false;
  try {
    doc.image(logo, x, y, { fit: [LOGO_BOX.width, LOGO_BOX.height] });
    return true;
  } catch {
    return false;
  }
}

const LINE = 15;
/** Distance of a header from the top edge of the page, in points. */
export const HEADER_TOP = 18;

/** "02 Aug, 2026" in the business time zone (Asia/Karachi). */
export function headerDate(iso: string): string {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', year: 'numeric' })
    .formatToParts(new Date(iso))
    .reduce<Record<string, string>>((acc, part) => ({ ...acc, [part.type]: part.value }), {});
  return `${p.day} ${p.month}, ${p.year}`;
}

export function dateRangeText(range?: { from?: string; to?: string }): string {
  if (!range) return '';
  const { from, to } = range;
  if (!from && !to) return 'All dates';
  // One day is one date, not "1 Dec > 1 Dec".
  if (from && to) return headerDate(from) === headerDate(to) ? headerDate(from) : `${headerDate(from)}  >  ${headerDate(to)}`;
  if (from) return `From ${headerDate(from)}`;
  if (to) return `Up to ${headerDate(to)}`;
  return '';
}

/** Draws the header at the top of the current page and returns the y just below its rule. */
export function drawReportHeader(doc: PDFKit.PDFDocument, spec: ReportHeaderSpec): number {
  const x = doc.page.margins.left;
  const w = doc.page.width - x - doc.page.margins.right;
  // Starts high on the page (not at the page margin) so the header does not waste the top of the sheet.
  const top = Math.min(doc.page.margins.top, HEADER_TOP);

  doc.font('Helvetica').fillColor('#000');
  const hasLogo = drawLogo(doc, spec.logo, x, top);
  // With a logo the centred text sits in the space left of it, mirrored on the right so it stays centred.
  const inset = hasLogo ? LOGO_BOX.width + 8 : 0;
  const tx = x + inset;
  const tw = w - inset * 2;
  doc.fillColor(pdfAccent()).fontSize(22).text(spec.businessName, tx, top, { width: tw, align: 'center' });
  doc.fillColor('#000');
  if (spec.businessAddress) doc.fontSize(11).text(spec.businessAddress, tx, doc.y + 2, { width: tw, align: 'center' });
  doc.fontSize(16).text(spec.title, tx, doc.y + 4, { width: tw, align: 'center' });

  const blockTop = Math.max(doc.y + 8, hasLogo ? top + LOGO_BOX.height + 6 : 0);
  doc.fontSize(11);
  const half = w / 2 - 6;
  const left = (spec.left ?? []).filter((l): l is string => !!l);
  // Up to four lines on the left (e.g. order booker, party name, address); the right column keeps three.
  const leftLines = left.slice(0, 4);
  if (spec.leftBold) doc.font('Helvetica-Bold');
  leftLines.forEach((line, i) =>
    doc.text(fitText(doc, line, half), x, blockTop + i * LINE, { width: half, align: 'left', lineBreak: false }),
  );
  doc.font('Helvetica');
  // Right column: the date (range) on the first line, the party's city under it.
  doc.text(spec.date ? headerDate(spec.date) : dateRangeText(spec.dateRange), x + w / 2 + 6, blockTop, { width: half, align: 'right', lineBreak: false });
  if (spec.rightLine) doc.text(fitText(doc, spec.rightLine, half), x + w / 2 + 6, blockTop + LINE, { width: half, align: 'right', lineBreak: false });

  const ruleY = blockTop + Math.max(spec.tight && !spec.rightLine ? 1 : 2, leftLines.length) * LINE + 2;
  doc.moveTo(x, ruleY).lineTo(x + w, ruleY).strokeColor(pdfAccent()).lineWidth(2).stroke();
  doc.fillColor('#000').strokeColor('#000').lineWidth(1);
  doc.x = x;
  doc.y = ruleY + 6;
  return doc.y;
}

/** Distances from the bottom edge of the page: the footer rule, and the top of its text. ~20 pt below, inside what printers can reach. */
export const FOOTER_RULE_FROM_BOTTOM = 34;
export const FOOTER_TEXT_FROM_BOTTOM = 29;

/**
 * The footer every printed PDF carries, on every page, at the very bottom: "Prepared By" on the left, the print date in
 * the middle and "Page i of n" on the right, under a thin rule. Works for portrait and landscape; call it last, once the
 * page count is known (the doc needs `bufferPages: true`). Bodies should end above `page.height - FOOTER_RULE_FROM_BOTTOM`.
 */
export function drawPageFooters(doc: PDFKit.PDFDocument, spec: { preparedBy?: string; printedAt?: Date }) {
  const range = doc.bufferedPageRange();
  const printDate = headerDate((spec.printedAt ?? new Date()).toISOString()).replace(/ /g, '-').replace(',', '');
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const x = doc.page.margins.left;
    const w = doc.page.width - x - doc.page.margins.right;
    const ruleY = doc.page.height - FOOTER_RULE_FROM_BOTTOM;
    const textY = doc.page.height - FOOTER_TEXT_FROM_BOTTOM;
    // The bottom margin is a pdfkit auto-page-break trap: zero it while writing below it.
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.moveTo(x, ruleY).lineTo(x + w, ruleY).strokeColor('#999999').lineWidth(0.5).stroke();
    doc.font('Helvetica').fontSize(8).fillColor('#333333');
    doc.text(spec.preparedBy ? `Prepared By: ${spec.preparedBy}` : '', x, textY, { width: w / 3, align: 'left', lineBreak: false });
    doc.text(`Print Date: ${printDate}`, x, textY, { width: w, align: 'center', lineBreak: false });
    doc.text(`Page ${i + 1} of ${range.count}`, x + (2 * w) / 3, textY, { width: w / 3, align: 'right', lineBreak: false });
    doc.fillColor('#000000').strokeColor('#000000').lineWidth(1);
    doc.page.margins.bottom = bottom;
  }
}
