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
}

const LINE = 15;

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
  const top = doc.page.margins.top;

  doc.font('Helvetica').fillColor('#000');
  doc.fontSize(22).text(spec.businessName, x, top, { width: w, align: 'center' });
  if (spec.businessAddress) doc.fontSize(11).text(spec.businessAddress, x, doc.y + 2, { width: w, align: 'center' });
  doc.fontSize(16).text(spec.title, x, doc.y + 4, { width: w, align: 'center' });

  const blockTop = doc.y + 8;
  doc.fontSize(11);
  const half = w / 2 - 6;
  const left = (spec.left ?? []).filter((l): l is string => !!l);
  // Up to four lines on the left (e.g. order booker, party name, address); the right column keeps three.
  const leftLines = left.slice(0, 4);
  if (spec.leftBold) doc.font('Helvetica-Bold');
  leftLines.forEach((line, i) =>
    doc.text(line, x, blockTop + i * LINE, { width: half, align: 'left', lineBreak: false, ellipsis: true }),
  );
  doc.font('Helvetica');
  // Right column: the date (range) on the first line, the party's city under it.
  doc.text(spec.date ? headerDate(spec.date) : dateRangeText(spec.dateRange), x + w / 2 + 6, blockTop, { width: half, align: 'right', lineBreak: false });
  if (spec.rightLine) doc.text(spec.rightLine, x + w / 2 + 6, blockTop + LINE, { width: half, align: 'right', lineBreak: false, ellipsis: true });

  const ruleY = blockTop + Math.max(2, leftLines.length) * LINE + 2;
  doc.moveTo(x, ruleY).lineTo(x + w, ruleY).strokeColor('#000').lineWidth(2).stroke();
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
