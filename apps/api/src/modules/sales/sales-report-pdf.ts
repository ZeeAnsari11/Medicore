import { pdfTint } from '../../common/pdf/pdf-accent';
import PDFDocument from 'pdfkit';
import type { Sale, SalesSummary } from '@medicore/shared-types';
import { fitText } from '../../common/pdf/fit-text';
import { drawPageFooters, drawReportHeader } from '../../common/pdf/report-header';
import { moneyAmount, roundMoney } from '../../common/money/whole-amount';
import { customerLabel } from '../../common/utils/customer-label';

export interface SalesReportSpec {
  companyName: string;
  /** The branch's logo (JPEG/PNG bytes), printed top-left. */
  logo?: Buffer;
  branchName: string;
  branchCode?: string;
  branchAddress?: string;
  /** Applied sale-date range (ISO), printed in the header. */
  startDate?: string;
  endDate?: string;
  /** Human-readable applied filters, e.g. ['Customer: Demo Customer One', 'Period: ...']. */
  filters: string[];
  generatedAt: Date;
  /** Username of whoever printed it, shown as "Prepared By" in the footer. */
  printedBy?: string;
  summary: SalesSummary;
  rows: Sale[];
  /** Set when more sales matched than are listed. */
  truncatedNote?: string;
  /** Keys of the columns to print (those still ticked in the list's Columns menu), in table order; absent = all. */
  columns?: string[];
}

// Whole amounts, like the invoices and the lists.
const money = (n: number) => moneyAmount(n);
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB');

const remainingOf = (s: Sale) => {
  const net = roundMoney(s.grandTotal - (s.returnedTotal ?? 0));
  return Math.max(roundMoney(net - (s.amountPaid - (s.refundedTotal ?? 0))), 0);
};

/** An invoice paid (even partly) from the customer's advance says so: "PAID (ADVANCE)". */
const paymentStatusOf = (s: Sale) =>
  (s.advanceApplied ?? 0) > 0 ? (s.paymentStatus === 'PAID' ? 'PAID (ADVANCE)' : `${s.paymentStatus} (ADV)`) : s.paymentStatus;

const returnStatusOf = (s: Sale) => (s.returnStatus === 'FULL' ? 'Full return' : s.returnStatus === 'PARTIAL' ? 'Partial return' : '');

interface Column {
  /** The Sales list's column id, which the report request names to pick columns. */
  key: string;
  header: string;
  width: number;
  align: 'left' | 'right';
  /** Left inset for a left-aligned column that follows a right-aligned one, so their text doesn't touch. */
  pad?: number;
  /** Long text (names, remarks): wraps over up to three lines instead of being cut off (the row grows to fit, so it never runs into the next row). */
  wrap?: boolean;
  value: (s: Sale) => string;
}

// Landscape A4 with 40pt margins leaves 762pt.
const PAGE_TABLE_WIDTH = 762;
const COLUMNS: Column[] = [
  { key: 'invoiceNumber', header: 'Inv #', width: 44, align: 'left', value: (s) => s.invoiceNumber },
  { key: 'saleDate', header: 'Date', width: 52, align: 'left', value: (s) => day(s.saleDate) },
  { key: 'customer', header: 'Customer', width: 76, align: 'left', wrap: true, value: (s) => (s.customerName ? customerLabel(s.customerName, s.customerTerritory) : 'Walk-in') },
  { key: 'orderBooker', header: 'Order Booker', width: 66, align: 'left', wrap: true, value: (s) => s.orderBookerName ?? '' },
  { key: 'grandTotal', header: 'Gross Sale', width: 52, align: 'right', value: (s) => money(s.grandTotal) },
  { key: 'saleReturn', header: 'Sale Return', width: 56, align: 'right', value: (s) => money(s.returnedTotal ?? 0) },
  {
    key: 'netSale',
    header: 'Net Sale / Payable',
    width: 80,
    align: 'right',
    value: (s) => money(roundMoney(s.grandTotal - (s.returnedTotal ?? 0))),
  },
  { key: 'paid', header: 'Paid', width: 52, align: 'right', value: (s) => money(s.amountPaid) },
  { key: 'remaining', header: 'Remaining Bal', width: 64, align: 'right', value: (s) => money(remainingOf(s)) },
  { key: 'paymentStatus', header: 'Payment Status', width: 80, align: 'left', pad: 8, value: (s) => paymentStatusOf(s) },
  { key: 'returnStatus', header: 'Return Status', width: 62, align: 'left', value: (s) => returnStatusOf(s) },
  { key: 'remarks', header: 'Remarks', width: 78, align: 'left', wrap: true, value: (s) => s.notes ?? '' },
];
export const SALES_REPORT_COLUMN_KEYS = COLUMNS.map((c) => c.key);

/** The ticked columns, widened in proportion so they still fill the page width. */
function pickColumns(keys?: string[]): Column[] {
  const picked = keys?.length ? COLUMNS.filter((c) => keys.includes(c.key)) : COLUMNS;
  const cols = picked.length ? picked : COLUMNS;
  const scale = PAGE_TABLE_WIDTH / cols.reduce((w, c) => w + c.width, 0);
  return cols.map((c) => ({ ...c, width: c.width * scale }));
}

export function buildSalesReportPdf(spec: SalesReportSpec): PDFKit.PDFDocument {
  const COLUMNS = pickColumns(spec.columns);
  const TABLE_WIDTH = PAGE_TABLE_WIDTH;
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 40, bufferPages: true });
  const left = doc.page.margins.left;
  const bottom = doc.page.height - doc.page.margins.bottom - 20;

  const drawPageHeader = () => {
    drawReportHeader(doc, {
      businessName: spec.companyName,
      logo: spec.logo,
      businessAddress: spec.branchAddress || spec.branchName,
      title: 'Sales Report',
      left: [spec.branchCode, spec.branchName],
      dateRange: { from: spec.startDate, to: spec.endDate },
    });
  };
  drawPageHeader();
  doc.fontSize(9).font('Helvetica').fillColor('#000');
  for (const line of spec.filters) doc.text(line, left, doc.y);
  doc.fillColor('#555').text(`Generated: ${spec.generatedAt.toLocaleString('en-GB')}`, left, doc.y);
  doc.moveDown(0.6);

  const { summary } = spec;
  const cards: Array<[string, string]> = [
    ['Orders', String(summary.orders)],
    ['Gross Sale', money(summary.gross)],
    ['Sale Return', money(summary.returned)],
    ['Net Sale / Payable', money(summary.net)],
    ['Paid', money(summary.paid)],
    ['Remaining Bal', money(summary.remaining)],
  ];
  const cardWidth = TABLE_WIDTH / cards.length;
  const cardsTop = doc.y;
  cards.forEach(([label, value], i) => {
    const x = left + i * cardWidth;
    doc
      .rect(x + 2, cardsTop, cardWidth - 4, 38)
      .lineWidth(0.5)
      .strokeColor('#ccc')
      .stroke();
    doc
      .fillColor('#666')
      .font('Helvetica')
      .fontSize(7)
      .text(label.toUpperCase(), x + 8, cardsTop + 6, { width: cardWidth - 16, lineBreak: false });
    doc
      .fillColor('#000')
      .font('Helvetica-Bold')
      .fontSize(12)
      .text(value, x + 8, cardsTop + 18, { width: cardWidth - 16, lineBreak: false });
  });
  doc.y = cardsTop + 50;

  const drawHeader = () => {
    const y = doc.y;
    doc.rect(left, y - 2, TABLE_WIDTH, 16).fill(pdfTint());
    doc.fillColor('#000').font('Helvetica-Bold').fontSize(8);
    let x = left;
    for (const c of COLUMNS) {
      doc.text(c.header, x + 2 + (c.pad ?? 0), y + 2, { width: c.width - 4 - (c.pad ?? 0), align: c.align, lineBreak: false });
      x += c.width;
    }
    doc.y = y + 18;
  };

  const drawRow = (values: string[], bold = false) => {
    if (doc.y > bottom) {
      doc.addPage();
      drawPageHeader();
      drawHeader();
    }
    const y = doc.y;
    doc
      .fillColor('#000')
      .font(bold ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(8);
    // A wrapped cell (remarks) makes its row taller: up to three lines.
    const lineHeight = doc.currentLineHeight();
    const rowHeight = Math.max(
      14,
      ...COLUMNS.map((c, i) =>
        c.wrap ? Math.min(doc.heightOfString(values[i] ?? '', { width: c.width - 4 }), lineHeight * 3) + 6 : 0,
      ),
    );
    let x = left;
    COLUMNS.forEach((c, i) => {
      const w = c.width - 4 - (c.pad ?? 0);
      // A long value is cut with an ellipsis on one line; pdfkit's own ellipsis would wrap it over the row below.
      doc.text(c.wrap ? (values[i] ?? '') : fitText(doc, values[i] ?? '', w), x + 2 + (c.pad ?? 0), y, {
        width: w,
        align: c.align,
        ...(c.wrap ? { height: lineHeight * 3, ellipsis: true } : { lineBreak: false }),
      });
      x += c.width;
    });
    doc.y = y + rowHeight;
    doc
      .moveTo(left, doc.y - 2)
      .lineTo(left + TABLE_WIDTH, doc.y - 2)
      .strokeColor('#e5e5e5')
      .lineWidth(0.5)
      .stroke();
  };

  drawHeader();
  if (spec.rows.length === 0) {
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#555')
      .text('No sales match the selected filters.', left, doc.y + 6);
  }
  for (const s of spec.rows) drawRow(COLUMNS.map((c) => c.value(s)));
  if (spec.rows.length > 0) {
    const totals: Record<string, string> = {
      grandTotal: money(summary.gross),
      saleReturn: money(summary.returned),
      netSale: money(summary.net),
      paid: money(summary.paid),
      remaining: money(summary.remaining),
    };
    // "Totals" goes in the first column, unless that column is itself an amount.
    drawRow(
      COLUMNS.map((c, i) => totals[c.key] ?? (i === 0 ? 'Totals' : '')),
      true,
    );
  }
  if (spec.truncatedNote) {
    doc
      .moveDown(0.6)
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#a00')
      .text(spec.truncatedNote, left, doc.y, { width: TABLE_WIDTH });
  }

  drawPageFooters(doc, { preparedBy: spec.printedBy, printedAt: spec.generatedAt });
  return doc;
}
