import { pdfAccent } from './pdf-accent';
import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { join } from 'path';
import { fitText } from './fit-text';
import { drawLogo, drawPageFooters, FOOTER_RULE_FROM_BOTTOM, HEADER_TOP, headerDate, LOGO_BOX } from './report-header';
import { moneyAmount, wholeAmount } from '../money/whole-amount';

export interface PdfLineItem {
  name: string;
  detail?: string;
  batchNumber?: string;
  quantity: number;
  /** Free units given on top of `quantity` (not charged); a Bonus column shows only when a line has some. */
  bonus?: number;
  unitPrice: number;
  discountPercent?: number;
  taxPercent?: number;
  lineTotal: number;
  /** Quantity of this line already returned, shown under the item name. */
  returnedQuantity?: number;
  /** Sale invoices ({@link PdfDocumentSpec.detailedItems}): the product's optional description and packing, batch expiry date(s) and qty x rate. */
  description?: string;
  packing?: string;
  expiry?: string;
  grossTotal?: number;
  /** Purchase invoices: the sale price (TP) next to the purchase price (CP, `unitPrice`); sale invoices leave it out and show one Rate. */
  sellingPrice?: number;
  /** Sale invoices: sold at an unusual price (neither the product's TP nor the customer's last price): the row is printed in bold. */
  priceFlagged?: boolean;
  /** Value (revenue + tax) of the units already returned; Net Amount is `lineTotal` minus this. */
  returnedAmount?: number;
}

export interface PdfDocumentSpec {
  documentTypeLabel: string;
  documentNumber: string;
  date: Date;
  companyName: string;
  /** The branch's logo (JPEG/PNG bytes), printed top-left on the document. */
  logo?: Buffer;
  branchName: string;
  branchAddress?: string;
  branchPhone?: string;
  branchEmail?: string;
  branchLicense?: string;
  partyLabel: string;
  partyName: string;
  /** Customer code, address and city print in the header block when known. */
  partyCode?: string;
  /** Running customer ID (1, 2, 3, ...); printed as "Customer ID" when there is no typed code. */
  partyNumber?: number;
  partyAddress?: string;
  /** National Tax Number of the party, printed under the city when known. */
  partyNtn?: string;
  /** The party's drug licence number and its expiry date (dd/mm/yyyy), printed under the NTN when set. */
  partyLicense?: string;
  partyLicenseExpiry?: string;
  partyCity?: string;
  partyTerritory?: string;
  partyPhone?: string;
  /** Name of the Order Booker who placed the document (sales invoices). */
  orderBooker?: string;
  items: PdfLineItem[];
  /** Sale invoices: SR#, Item, Description, Packing, Batch #, Expiry, Qty, Bonus, Return, Rate, Disc %, Gross Amount, Net Amount. */
  detailedItems?: boolean;
  /** Purchase invoices: the rate column is headed "Rate (TP)" or "Rate (CP)", by what the rate was entered as. */
  rateBasis?: 'TP' | 'CP';
  /** Sale invoices: totals as one horizontal strip instead of the totals box. */
  totalsStrip?: boolean;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  grandTotal: number;
  paymentStatus: string;
  amountPaid: number;
  /** The part of `amountPaid` that came from the customer's advance (sales invoices). */
  advanceApplied?: number;
  payments?: Array<{ date: Date; method: string; reference?: string; amount: number }>;
  /** Partial returns recorded against the document; the original lines stay as issued. */
  returnedTotal?: number;
  refundedTotal?: number;
  returns?: Array<{
    date: Date;
    label: string;
    quantity: number;
    amount: number;
    lines: Array<{ name: string; detail?: string; quantity: number; amount: number }>;
  }>;
  /** Sales invoices, if the customer asks for it: what they owed before this invoice, and that plus this invoice's due. Shown in the totals strip. */
  partyPreviousBalance?: number;
  partyOutstanding?: number;
  /** What is left of the party's advance, printed for an invoice that was paid from it. */
  partyAdvanceBalance?: number;
  footerNote?: string;
  /**
   * Sale invoices: the Remarks / Notes / pharmacist-stamp block at the bottom of the last page. Left out when the branch's or the
   * customer's "Show Remarks on Sales Invoice" is off.
   */
  invoiceRemarks?: {
    /** The branch's standing Remarks, then the sale's own remarks (one paragraph per line). */
    remarks?: string;
    /** The branch's Note 1 (above Remarks) and Note 2 (below it), one paragraph per line. */
    notes?: string;
    notes2?: string;
    stampTitle?: string;
    stampName?: string;
    /** The scanned signature (JPEG or PNG bytes). */
    stampImage?: Buffer;
  };
  /** Username of whoever printed the document, shown as "Prepared By" in the footer. */
  preparedBy?: string;
}

/** Whole rupees with thousands separators, rounded normally (.5 and up goes up, -23.75 becomes -24). */
const WHOLE = moneyAmount;

/** Noto Naskh Arabic (SIL OFL) prints Urdu. Lives in src/assets (copied to dist/assets by the build). */
const URDU_FONT_PATH = join(__dirname, '..', '..', 'assets', 'fonts', 'NotoNaskhArabic-Regular.ttf');
const ARABIC_SCRIPT = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

/**
 * pdfkit has no bidi support: it shapes a line word by word and places the words left to right, which jumbles Urdu word
 * order and puts the full stop on the wrong side. So Urdu is wrapped here and each word drawn on its own (a single word
 * is shaped right-to-left correctly), placed from the right edge leftwards. Returns the lines, each a list of words.
 */
function wrapRtl(doc: PDFKit.PDFDocument, text: string, width: number): string[][] {
  const space = doc.widthOfString(' ');
  const lines: string[][] = [];
  let line: string[] = [];
  let used = 0;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const w = doc.widthOfString(word);
    if (line.length && used + space + w > width) {
      lines.push(line);
      line = [];
      used = 0;
    }
    used += (line.length ? space : 0) + w;
    line.push(word);
  }
  if (line.length) lines.push(line);
  return lines;
}

/** Draws right-aligned, right-to-left text (see wrapRtl) with its right edge at x + width; returns the height used. */
function drawRtl(doc: PDFKit.PDFDocument, text: string, x: number, y: number, width: number): number {
  const space = doc.widthOfString(' ');
  const lineHeight = doc.currentLineHeight(true);
  const lines = wrapRtl(doc, text, width);
  lines.forEach((words, i) => {
    let right = x + width;
    for (const word of words) {
      const w = doc.widthOfString(word);
      doc.text(word, right - w, y + i * lineHeight, { lineBreak: false });
      right -= w + space;
    }
  });
  return lines.length * lineHeight;
}

// A4 is 841.89 pt high. The footer sits at the very bottom, ~20 pt from the edge (inside what printers can reach); the
// body and the footer note stop above it.
const FOOTER_RULE_Y = 841.89 - FOOTER_RULE_FROM_BOTTOM;
const FOOTER_CLEARANCE = FOOTER_RULE_Y - 32;

/** First letter of every word in capitals ("shahbax road" -> "Shahbax Road"); the rest of each word is left as typed. */
const titleCase = (text?: string) => text?.replace(/(^|[\s,./()-])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase());

@Injectable()
export class DocumentPdfService {
  build(spec: PdfDocumentSpec): PDFKit.PDFDocument {
    const doc = new PDFDocument({ size: 'A4', margin: 50, bufferPages: true });
    doc.registerFont('Urdu', URDU_FONT_PATH);

    /**
     * Compact two-sided header: who it is for on the left, the business and the document details on the
     * right, a rule, then the document title. Returns the y content continues from.
     */
    const pageHeader = () => {
      const top = HEADER_TOP;
      const half = 240;
      const rightX = 545 - half;
      doc.font('Helvetica').fillColor('#000');

      // Left: the branch's logo (when it has one), then the party.
      let ly = top;
      if (drawLogo(doc, spec.logo, 50, top)) ly = top + LOGO_BOX.height + 4;
      const customerId = spec.partyCode ?? (spec.partyNumber !== undefined ? String(spec.partyNumber) : undefined);
      const label = spec.partyLabel.toLowerCase() === 'bill to' ? 'Bill To' : (titleCase(spec.partyLabel) ?? '');
      const idLabel = spec.partyLabel.toLowerCase() === 'bill to' ? 'Customer' : label;
      doc.fontSize(9).text(customerId ? `${idLabel} ID: ${customerId}` : label, 50, ly, { width: half });
      ly += 12;
      doc.font('Helvetica-Bold').fontSize(13).text(fitText(doc, titleCase(spec.partyName) ?? '', half), 50, ly, { width: half, lineBreak: false });
      ly += 17;
      doc.font('Helvetica').fontSize(10);
      // The document block on the right (number, date, order booker) lines up with the Address / City / Phone rows.
      const detailsTop = ly;
      for (const line of [
        spec.partyAddress ? `Address: ${titleCase(spec.partyAddress)}` : undefined,
        spec.partyCity ? `City: ${titleCase(spec.partyCity)}` : undefined,
        spec.partyTerritory ? `Territory: ${titleCase(spec.partyTerritory)}` : undefined,
        spec.partyPhone ? `Phone: ${spec.partyPhone}` : undefined,
        spec.partyNtn ? `NTN: ${spec.partyNtn}` : undefined,
        spec.partyLicense ? `License #: ${spec.partyLicense}` : undefined,
        spec.partyLicenseExpiry ? `License Exp: ${spec.partyLicenseExpiry}` : undefined,
      ].filter((l): l is string => !!l)) {
        doc.text(fitText(doc, line, half), 50, ly, { width: half, lineBreak: false });
        ly += 12;
      }

      // The title sits at the very top, centred between the logo and the business name.
      doc.font('Helvetica').fontSize(12).text(spec.documentTypeLabel, 50, top + 4, { width: 495, align: 'center', lineBreak: false });

      // Right: the business, then this document.
      let ry = top;
      doc.fontSize(17).text(fitText(doc, spec.companyName, half), rightX, ry, { width: half, align: 'right', lineBreak: false });
      ry += 21;
      doc.fontSize(9);
      for (const line of [
        spec.branchName,
        spec.branchAddress ?? '',
        spec.branchPhone ? `Phone: ${spec.branchPhone}` : '',
        spec.branchEmail ? `Email: ${spec.branchEmail}` : '',
        spec.branchLicense ? `License #: ${spec.branchLicense}` : '',
      ].filter(Boolean)) {
        doc.text(fitText(doc, line, half), rightX, ry, { width: half, align: 'right', lineBreak: false });
        ry += 11;
      }
      ry = Math.max(ry + 3, detailsTop);
      const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', weekday: 'long' }).format(spec.date);
      doc.font('Helvetica-Bold').text(`${titleCase(spec.documentTypeLabel.toLowerCase())} #: ${spec.documentNumber}`, rightX, ry, { width: half, align: 'right', lineBreak: false });
      ry += 11;
      doc.font('Helvetica');
      doc.text(`Date: ${headerDate(spec.date.toISOString())}   Day: ${day}`, rightX, ry, { width: half, align: 'right', lineBreak: false });
      ry += 11;
      if (spec.orderBooker) {
        doc.text(fitText(doc, `Order Booker: ${titleCase(spec.orderBooker)}`, half), rightX, ry, { width: half, align: 'right', lineBreak: false });
        ry += 11;
      }

      // The rule separates the header from the table, right under the party and document details.
      const ruleY = Math.max(ly, ry) + 2;
      doc.moveTo(50, ruleY).lineTo(545, ruleY).strokeColor(pdfAccent()).lineWidth(1.5).stroke();
      doc.strokeColor('#000').lineWidth(1);
      doc.fontSize(9);
      doc.x = 50;
      doc.y = ruleY + 8;
      return doc.y;
    };
    pageHeader();

    const tableTop = doc.y;
    const detailed = !!spec.detailedItems;
    // Every amount, unit prices included, is a whole number with thousands separators.
    const money = WHOLE;
    const any = (f: (item: PdfLineItem) => unknown) => spec.items.some((item) => !!f(item));
    type Col = { key: string; title: string; title2?: string; width: number; align: 'left' | 'right' };
    let spec_: Col[];
    if (detailed) {
      // Bonus, Return and Disc % show only when some line has them; Description and Packing only when some product has them.
      spec_ = [
        { key: 'sr', title: 'SR#', width: 18, align: 'left' },
        { key: 'name', title: 'Item', width: 0, align: 'left' },
        ...(any((i) => i.description) ? [{ key: 'desc', title: 'Description', width: 52, align: 'left' as const }] : []),
        ...(any((i) => i.packing) ? [{ key: 'pack', title: 'Packing', width: 44, align: 'left' as const }] : []),
        // Widths leave an even gap between the columns, bold lines included (a bold batch or date is wider).
        { key: 'batch', title: 'Batch #', width: 50, align: 'left' },
        { key: 'expiry', title: 'Expiry', width: 54, align: 'left' },
        { key: 'qty', title: 'Qty', width: 26, align: 'right' },
        ...(any((i) => i.bonus) ? [{ key: 'bonus', title: 'Bonus', width: 28, align: 'right' as const }] : []),
        ...(any((i) => i.returnedQuantity) ? [{ key: 'returned', title: 'Return', width: 30, align: 'right' as const }] : []),
        ...(any((i) => i.sellingPrice !== undefined)
          ? [
              { key: 'rate', title: 'Price', title2: '(CP)', width: 38, align: 'right' as const },
              { key: 'sale', title: 'Sale', title2: '(TP)', width: 38, align: 'right' as const },
            ]
          : [{ key: 'rate', title: 'Rate', ...(spec.rateBasis ? { title2: `(${spec.rateBasis})` } : {}), width: 42, align: 'right' as const }]),
        // After the rate: Gross Amount, Disc %, Tax % (when any line has tax), Net Amount.
        { key: 'gross', title: 'Gross', title2: 'Amount', width: 50, align: 'right' },
        ...(any((i) => i.discountPercent) ? [{ key: 'disc', title: 'Disc', title2: '%', width: 30, align: 'right' as const }] : []),
        ...(any((i) => i.taxPercent) ? [{ key: 'tax', title: 'WHT', title2: '%', width: 30, align: 'right' as const }] : []),
        { key: 'net', title: 'Net', title2: 'Amount', width: 48, align: 'right' },
      ];
    } else {
      const hasBatch = spec.items.some((item) => item.batchNumber);
      // Invoices (which track returns) always show Bonus and Returned, as the invoice screen does.
      const isInvoice = spec.items.some((item) => item.returnedQuantity !== undefined);
      const hasBonus = isInvoice || spec.items.some((item) => item.bonus);
      const hasReturned = isInvoice;
      const hasPct = spec.items.some((item) => item.discountPercent || item.taxPercent);
      // Item, Batch #, Qty, Bonus, Returned, Disc/Tax %, Price, Total: the optional ones only when something fills them.
      spec_ = [
        { key: 'name', title: 'Item', width: 0, align: 'left' },
        ...(hasBatch ? [{ key: 'batch', title: 'Batch #', width: 80, align: 'left' as const }] : []),
        { key: 'qty', title: 'Qty', width: 40, align: 'right' },
        ...(hasBonus ? [{ key: 'bonus', title: 'Bonus', width: 45, align: 'right' as const }] : []),
        ...(hasReturned ? [{ key: 'returned', title: 'Returned', width: 55, align: 'right' as const }] : []),
        ...(hasPct ? [{ key: 'pct', title: 'Disc/WHT %', width: 60, align: 'right' as const }] : []),
        { key: 'price', title: 'Price', width: 65, align: 'right' },
        { key: 'total', title: 'Total', width: 80, align: 'right' },
      ];
    }
    const nameCol = spec_.find((c) => c.key === 'name')!;
    nameCol.width = 495 - spec_.filter((c) => c !== nameCol).reduce((n, c) => n + c.width, 0);
    const fs = detailed ? 8 : 9;
    const headH = detailed ? 22 : 14;
    let cx = 50;
    const columns = Object.fromEntries(
      spec_.map((c) => {
        const col = { ...c, x: cx };
        cx += c.width;
        return [c.key, col];
      }),
    ) as Record<string, Col & { x: number }>;

    doc.font('Helvetica-Bold').fontSize(fs);
    for (const c of Object.values(columns)) {
      doc.text(c.title, c.x, tableTop, { width: c.width, align: c.align, lineBreak: false });
      if (c.title2) doc.text(c.title2, c.x, tableTop + 10, { width: c.width, align: c.align, lineBreak: false });
    }
    doc
      .moveTo(50, tableTop + headH)
      .lineTo(545, tableTop + headH)
      .strokeColor('#cccccc')
      .stroke();

    let y = tableTop + headH + 6;
    let serial = 0;
    doc.font('Helvetica').fontSize(fs);
    const dash = '—';
    // Text columns wrap inside their width; every row is as tall as its tallest wrapped cell, so nothing overlaps.
    const WRAPPED = ['name', 'desc', 'pack', 'batch', 'expiry'];
    const wrapHeight = (key: string, text: string) => {
      const c = columns[key];
      return c && text ? doc.heightOfString(text, { width: c.width - 3 }) : 0;
    };
    for (const item of spec.items) {
      // A line with a discount, a bonus or an unusual price is printed in bold (a highlight would print as a black band on a black-and-white printer).
      // Set before the heights are measured: bold text is wider.
      doc.font(item.discountPercent || item.bonus || item.priceFlagged ? 'Helvetica-Bold' : 'Helvetica').fontSize(fs);
      const nameHeight = detailed ? wrapHeight('name', item.name) : 0;
      const wrapped = detailed
        ? Math.max(
            nameHeight,
            wrapHeight('desc', item.description ?? ''),
            wrapHeight('pack', item.packing ?? ''),
            wrapHeight('batch', item.batchNumber ?? ''),
            wrapHeight('expiry', item.expiry ?? ''),
          )
        : 0;
      // The multi-batch line sits under the (possibly wrapped) item name.
      const rowHeight = detailed
        ? Math.max(14, Math.ceil(Math.max(wrapped, item.detail ? nameHeight + 11 : 0)) + 4)
        : item.detail
          ? 24
          : 14;
      if (y + rowHeight > FOOTER_CLEARANCE) {
        doc.addPage();
        y = pageHeader() + 6;
      }
      const cell = (key: string, text: string) => {
        const c = columns[key];
        if (!c) return;
        if (!detailed) doc.text(text, c.x, y, { width: c.width, align: c.align });
        else if (WRAPPED.includes(key)) doc.text(text, c.x, y, { width: c.width - 3, align: c.align });
        else doc.text(text, c.x, y, { width: c.width, align: c.align, lineBreak: false });
      };
      cell('sr', String(++serial));
      cell('name', item.name);
      cell('desc', item.description ?? '');
      cell('pack', item.packing ?? '');
      cell('expiry', item.expiry ?? '');
      if (item.detail) {
        doc
          .fillColor('#666666')
          .fontSize(8)
          .text(item.detail, columns.name.x, y + (detailed ? nameHeight + 2 : 11), { width: columns.name.width });
        doc.fillColor('#000000').fontSize(fs);
      }
      cell('batch', item.batchNumber ?? '');
      cell('qty', String(item.quantity));
      cell('bonus', item.bonus ? String(item.bonus) : dash);
      cell('returned', item.returnedQuantity ? String(item.returnedQuantity) : dash);
      cell('pct', `${item.discountPercent ?? 0}/${item.taxPercent ?? 0}`);
      cell('disc', item.discountPercent ? String(item.discountPercent) : dash);
      cell('tax', item.taxPercent ? String(item.taxPercent) : dash);
      cell('rate', WHOLE(item.unitPrice));
      cell('sale', WHOLE(item.sellingPrice ?? 0));
      cell('gross', money(item.grossTotal ?? item.quantity * item.unitPrice));
      cell('net', money(item.lineTotal - (item.returnedAmount ?? 0)));
      cell('price', WHOLE(item.unitPrice));
      cell('total', money(item.lineTotal));
      y += rowHeight;
      doc.font('Helvetica');
    }

    doc
      .moveTo(50, y + 4)
      .lineTo(545, y + 4)
      .strokeColor('#cccccc')
      .stroke();
    y += 14;

    // No sign on a zero: "0", not "-0" / "+0".
    const signed = (sign: '-' | '+', n: number) => {
      const shown = money(n);
      return shown === money(0) ? shown : `${sign}${shown}`;
    };
    const returned = spec.returnedTotal ?? 0;
    if (spec.totalsStrip) {
      // The totals as one strip across the page between two thin rules: a small grey label over a bold amount in each cell.
      // Returned and Net Total only appear when something was returned. No sign on a zero: "0", not "-0" / "+0".
      const cells: Array<[string, string]> = [
        ['Subtotal', money(spec.subtotal)],
        ['Discount', signed('-', spec.discountTotal)],
        ['WHT', signed('+', spec.taxTotal)],
        ['Grand Total', wholeAmount(spec.grandTotal)],
        ...(returned > 0
          ? ([['Returned', signed('-', returned)], ['Net Total', wholeAmount(spec.grandTotal - returned)]] as Array<[string, string]>)
          : []),
        ...(spec.partyOutstanding !== undefined
          ? ([
              ['Previous Balance', wholeAmount(spec.partyPreviousBalance ?? 0)],
              ['Accumulative Balance', wholeAmount(spec.partyOutstanding)],
            ] as Array<[string, string]>)
          : []),
      ];
      const stripHeight = 34;
      if (y + stripHeight + 10 > FOOTER_CLEARANCE) {
        doc.addPage();
        y = pageHeader() + 6;
      }
      doc.moveTo(50, y).lineTo(545, y).strokeColor('#cccccc').lineWidth(0.5).stroke();
      // Each cell is as wide as its label or amount needs (a long label such as "Accumulative Balance" must not wrap into the
      // amount); the page's spare width is shared out equally, or the cells are scaled down together when it is not enough.
      const needed = cells.map(([label, value]) =>
        Math.max(
          doc.font('Helvetica').fontSize(8).widthOfString(label),
          doc.font('Helvetica-Bold').fontSize(11).widthOfString(value),
        ) + 10,
      );
      const total = needed.reduce((sum, w) => sum + w, 0);
      const widths = total > 495 ? needed.map((w) => (w * 495) / total) : needed.map((w) => w + (495 - total) / cells.length);
      let cellX = 50;
      cells.forEach(([label, value], i) => {
        const x = cellX + 4;
        doc.font('Helvetica').fontSize(8).fillColor('#666666').text(label, x, y + 6, { width: widths[i] + 40, lineBreak: false });
        doc.font('Helvetica-Bold').fontSize(11).fillColor('#000000').text(value, x, y + 18, { width: widths[i] + 40, lineBreak: false });
        cellX += widths[i];
      });
      y += stripHeight;
      doc.moveTo(50, y).lineTo(545, y).strokeColor('#cccccc').lineWidth(0.5).stroke();
      doc.strokeColor('#000000').lineWidth(1).fillColor('#000000');
      y += 8;
    } else {
      // A neat box on the right: labels left, amounts right-aligned in the right-hand 80 pt (where the legacy Total column
      // sits, whichever table layout is in use). A thin rule sets off Grand total and Net total, which are bold.
      const totalsX = 365;
      const totalRow = (label: string, value: string, bold = false, ruled = false) => {
        if (ruled) {
          doc.moveTo(totalsX, y).lineTo(545, y).strokeColor('#999999').lineWidth(0.5).stroke();
          doc.strokeColor('#000000').lineWidth(1);
          y += 4;
        }
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 10.5 : 9).fillColor('#000000');
        doc.text(label, totalsX, y, { width: 100, align: 'left', lineBreak: false });
        doc.text(value, 465, y, { width: 80, align: 'right', lineBreak: false });
        y += bold ? 15 : 12;
      };
      totalRow('Subtotal', money(spec.subtotal));
      totalRow('Discount', signed('-', spec.discountTotal));
      totalRow('WHT', signed('+', spec.taxTotal));
      totalRow('Grand total', wholeAmount(spec.grandTotal), true, true);
      if (returned > 0) {
        totalRow('Returned', signed('-', returned));
        totalRow('Net total', wholeAmount(spec.grandTotal - returned), true, true);
      }
    }
    // After returns the amount due is the net total; refunds already paid out don't count as paid.
    const netPaid = spec.amountPaid - (spec.refundedTotal ?? 0);
    const due = spec.grandTotal - returned - netPaid;

    // One flowing block under the totals: status on a single line, then compact payment and return lists.
    y += 6;
    const ensure = (height: number) => {
      if (y + height > FOOTER_CLEARANCE) {
        doc.addPage();
        y = pageHeader() + 6;
      }
    };
    doc.font('Helvetica').fontSize(9);
    const status = [
      `Payment status: ${spec.paymentStatus}`,
      `Amount paid: ${wholeAmount(netPaid)}`,
      ...((spec.advanceApplied ?? 0) > 0 ? [`Paid from advance: ${wholeAmount(spec.advanceApplied!)}`] : []),
    ].join('     ');
    ensure(14);
    if (due > 0.005) {
      // "Balance due" is bold, on the same line as the rest of the status.
      doc.text(`${status}     `, 50, y, { width: 495, continued: true });
      doc.font('Helvetica-Bold').text(`Balance due: ${wholeAmount(due)}`);
      doc.font('Helvetica');
    } else {
      doc.text(status, 50, y, { width: 495 });
    }
    y += 16;
    if (spec.partyAdvanceBalance !== undefined) {
      ensure(16);
      doc.font('Helvetica-Bold').text(`Remaining advance: ${wholeAmount(spec.partyAdvanceBalance)}`, 50, y, { width: 495 });
      doc.font('Helvetica');
      y += 16;
    }

    if (spec.payments && spec.payments.length > 0) {
      ensure(24);
      doc.font('Helvetica-Bold').text('Payments', 50, y);
      y += 12;
      doc.font('Helvetica');
      for (const payment of spec.payments) {
        ensure(12);
        const label = [payment.date.toLocaleDateString(), payment.method, payment.reference].filter(Boolean).join(' · ');
        doc.text(label, 50, y, { width: 380 });
        doc.text(wholeAmount(payment.amount), 440, y, { width: 105, align: 'right' });
        y += 11;
      }
      y += 5;
    }

    if (spec.returns && spec.returns.length > 0) {
      ensure(24);
      doc.font('Helvetica-Bold').text('Returns', 50, y);
      y += 12;
      doc.font('Helvetica');
      // A small table, one row per returned product (so 50 products stay readable): Date, Product, Qty, Amount.
      // The date shows on a return's first row only. No return number.
      doc.font('Helvetica-Bold').fontSize(8);
      doc.text('Date', 50, y, { width: 70, lineBreak: false });
      doc.text('Product', 125, y, { width: 250, lineBreak: false });
      doc.text('Qty', 380, y, { width: 40, align: 'right', lineBreak: false });
      doc.text('Amount', 440, y, { width: 105, align: 'right', lineBreak: false });
      y += 11;
      doc.font('Helvetica').fontSize(9);
      for (const r of spec.returns) {
        const rows = r.lines.length > 0 ? r.lines : [{ name: '', quantity: r.quantity, amount: r.amount }];
        rows.forEach((l, i) => {
          const rowHeight = Math.max(11, Math.ceil(doc.heightOfString(l.name, { width: 250 })) + 2);
          ensure(rowHeight);
          if (i === 0) doc.text(r.date.toLocaleDateString(), 50, y, { width: 70, lineBreak: false });
          doc.text(l.name, 125, y, { width: 250 });
          doc.text(String(l.quantity), 380, y, { width: 40, align: 'right', lineBreak: false });
          doc.text(`-${money(l.amount)}`, 440, y, { width: 105, align: 'right', lineBreak: false });
          y += rowHeight;
        });
      }
    }

    if (spec.invoiceRemarks) {
      const ir = spec.invoiceRemarks;
      const textW = 330;
      const fullW = 495;
      const stampX = 415;
      const stampW = 130;
      // Paragraphs (Note 1, "Remarks:" and its lines, Note 2). A paragraph with Urdu letters is set right-to-left in the Urdu font.
      // Note 1 runs the full width above the stamp; the rest sits beside it.
      const paragraphs: Array<{ text: string; urdu: boolean; bold?: boolean; size: number; wide?: boolean }> = [];
      const push = (text: string, size: number, bold = false, wide = false) => {
        for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) paragraphs.push({ text: line, urdu: ARABIC_SCRIPT.test(line), size, bold, wide });
      };
      // Same order as the paper invoice: Note 1, Remarks, Note 2.
      if (ir.notes?.trim()) push(ir.notes, 6.5, false, true);
      const remarkLines = (ir.remarks ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      paragraphs.push({ text: 'Remarks:', urdu: false, size: 7.5, bold: true });
      for (const line of remarkLines) push(line, 7);
      if (ir.notes2?.trim()) push(ir.notes2, 6.5);
      const setFont = (p: { urdu: boolean; bold?: boolean; size: number }) => doc.font(p.urdu ? 'Urdu' : p.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(p.urdu ? p.size + 1.5 : p.size);
      const heightOf = (p: (typeof paragraphs)[number]) => {
        setFont(p);
        const width = p.wide ? fullW : textW;
        return Math.ceil(p.urdu ? wrapRtl(doc, p.text, width).length * doc.currentLineHeight(true) : doc.heightOfString(p.text, { width })) + 2;
      };
      const wideHeight = paragraphs.filter((p) => p.wide).reduce((h, p) => h + heightOf(p), 0);
      const textHeight = paragraphs.filter((p) => !p.wide).reduce((h, p) => h + heightOf(p), 0);
      // The stamp starts a little below Note 1 so it sits lower than the text beside it.
      const stampGap = 24;
      const stampHeight = ir.stampTitle || ir.stampName || ir.stampImage ? stampGap + 12 + (ir.stampImage ? 30 : 0) + 10 : 0;
      const blockHeight = wideHeight + Math.max(textHeight, stampHeight) + 6;
      // Pinned to the bottom of the last page, just above the page footer; a body that runs into it moves the block to a new page.
      const blockTop = FOOTER_RULE_Y - 8 - blockHeight;
      if (y + 6 > blockTop) {
        doc.addPage();
        pageHeader();
      }
      doc.moveTo(50, blockTop - 3).lineTo(545, blockTop - 3).strokeColor('#999999').lineWidth(0.5).stroke();
      let ty = blockTop;
      doc.fillColor('#000000');
      for (const p of paragraphs) {
        setFont(p);
        if (p.urdu) drawRtl(doc, p.text, 50, ty, p.wide ? fullW : textW);
        else doc.text(p.text, 50, ty, { width: p.wide ? fullW : textW });
        ty += heightOf(p);
      }
      let sy = blockTop + wideHeight + stampGap;
      if (ir.stampTitle) {
        doc.font('Helvetica-Bold').fontSize(7.5).text(ir.stampTitle.toUpperCase(), stampX, sy, { width: stampW, align: 'center', lineBreak: false });
        sy += 12;
      }
      if (ir.stampImage) {
        try {
          doc.image(ir.stampImage, stampX + 30, sy, { fit: [stampW - 60, 26], align: 'center', valign: 'center' });
        } catch {
          // an unreadable scan is skipped rather than failing the whole invoice
        }
        sy += 30;
      }
      if (ir.stampName) {
        doc.font('Helvetica-Bold').fontSize(7.5).text(ir.stampName.toUpperCase(), stampX, sy, { width: stampW, align: 'center', lineBreak: false });
      }
      doc.strokeColor('#000000').lineWidth(1).fillColor('#000000');
    }

    if (spec.footerNote) {
      // Sits just above the page footer and grows upward, so a long note never runs into it.
      doc.fontSize(8);
      const noteHeight = doc.heightOfString(spec.footerNote, { width: 495 });
      doc.fillColor('#666666').text(spec.footerNote, 50, FOOTER_RULE_Y - 8 - noteHeight, { width: 495, align: 'center' });
    }

    // Footer on every page: who printed it, when, and "Page i of n" (shared with every report PDF).
    drawPageFooters(doc, { preparedBy: spec.preparedBy });
    return doc;
  }
}
