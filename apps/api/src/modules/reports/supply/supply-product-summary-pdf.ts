import { fitText } from '../../../common/pdf/fit-text';
import type { SupplyProductSummaryReport } from '@medicore/shared-types';
import { GREY, MARGIN, bottomOf, drawFilters, letterhead, money, newDocument, rule, stampPages } from './supply-pdf-common';

// Column widths (pt) add up to the A4 portrait text width of 539.
const W = { inv: 34, date: 52, customer: 98, batch: 56, qty: 26, bonus: 28, rate: 40, gross: 50, disc: 42, wht: 42, net: 71 };
const X = (() => {
  let x = MARGIN;
  const out = {} as Record<keyof typeof W, number>;
  for (const k of Object.keys(W) as Array<keyof typeof W>) {
    out[k] = x;
    x += W[k];
  }
  return out;
})();
const ROW = 11;

const cell = (doc: PDFKit.PDFDocument, text: string, x: number, y: number, width: number, align: 'left' | 'right' = 'left') =>
  doc.text(fitText(doc, text, width), x, y, { width, height: ROW, align, lineBreak: false });

/** 27/12/2026, in the business time zone. */
const shortDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi' });

/** "Product Summary": every product sold, each with the invoices it was sold on (invoice, date, customer, batch, qty, bonus, rate, gross, net). */
export function buildSupplyProductSummaryPdf(report: SupplyProductSummaryReport, logo?: Buffer): PDFKit.PDFDocument {
  const doc = newDocument();
  const h = report.header;

  const columnHeads = (y: number) => {
    rule(doc, y - 2, GREY);
    doc.font('Helvetica').fontSize(7).fillColor(GREY);
    cell(doc, 'Invoice', X.inv, y, W.inv);
    cell(doc, 'Date', X.date, y, W.date);
    cell(doc, 'Customer', X.customer, y, W.customer);
    cell(doc, 'Batch', X.batch, y, W.batch);
    cell(doc, 'Qty', X.qty, y, W.qty, 'right');
    cell(doc, 'Bonus', X.bonus, y, W.bonus, 'right');
    cell(doc, 'Rate', X.rate, y, W.rate, 'right');
    cell(doc, 'Gross Amount', X.gross, y, W.gross, 'right');
    cell(doc, 'Discount', X.disc, y, W.disc, 'right');
    cell(doc, 'WHT', X.wht, y, W.wht, 'right');
    cell(doc, 'Net Amount', X.net, y, W.net, 'right');
    rule(doc, y + 10, GREY);
    return y + 14;
  };

  const startPage = (): number => {
    const top = letterhead(doc, h, 'Product Summary', logo);
    return columnHeads(drawFilters(doc, h, top) + 6);
  };

  let y = startPage();
  const ensure = (need: number) => {
    if (y + need > bottomOf(doc)) {
      doc.addPage();
      y = startPage();
    }
  };

  if (report.products.length === 0) {
    doc.font('Helvetica').fontSize(10).fillColor(GREY).text('No supplies match these filters.', MARGIN, y + 10, { lineBreak: false });
  }

  for (const p of report.products) {
    // The heading is kept with its first rows.
    ensure(ROW * 4);
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#000');
    cell(doc, p.packing ? `${p.productName}  ·  ${p.packing}` : p.productName, MARGIN, y, pageWidthOf());
    y += ROW + 3;

    doc.font('Helvetica').fontSize(7.5).fillColor('#000');
    for (const r of p.rows) {
      ensure(ROW);
      doc.font('Helvetica').fontSize(7.5).fillColor('#000');
      cell(doc, r.invoiceNumber, X.inv, y, W.inv);
      cell(doc, shortDay(r.saleDate), X.date, y, W.date);
      cell(doc, r.customerName, X.customer, y, W.customer);
      cell(doc, r.batchNumber ?? '', X.batch, y, W.batch);
      cell(doc, String(r.quantity), X.qty, y, W.qty, 'right');
      cell(doc, r.bonus ? String(r.bonus) : '', X.bonus, y, W.bonus, 'right');
      cell(doc, money(r.rate), X.rate, y, W.rate, 'right');
      cell(doc, money(r.gross), X.gross, y, W.gross, 'right');
      cell(doc, r.discount ? money(r.discount) : '', X.disc, y, W.disc, 'right');
      cell(doc, r.wht ? money(r.wht) : '', X.wht, y, W.wht, 'right');
      cell(doc, money(r.net), X.net, y, W.net, 'right');
      y += ROW;
    }

    ensure(ROW + 6);
    rule(doc, y + 1);
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#000');
    cell(doc, 'Total', X.inv, y + 3, 100);
    cell(doc, String(p.totals.quantity), X.qty, y + 3, W.qty, 'right');
    cell(doc, p.totals.bonus ? String(p.totals.bonus) : '', X.bonus, y + 3, W.bonus, 'right');
    cell(doc, money(p.totals.gross), X.gross, y + 3, W.gross, 'right');
    cell(doc, money(p.totals.discount), X.disc, y + 3, W.disc, 'right');
    cell(doc, money(p.totals.wht), X.wht, y + 3, W.wht, 'right');
    cell(doc, money(p.totals.net), X.net, y + 3, W.net, 'right');
    y += ROW + 12;
  }

  if (report.products.length > 1) {
    ensure(ROW * 2);
    rule(doc, y, GREY);
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#000');
    cell(doc, 'Grand Total', X.inv, y + 3, 150);
    cell(doc, String(report.grand.quantity), X.qty, y + 3, W.qty, 'right');
    cell(doc, report.grand.bonus ? String(report.grand.bonus) : '', X.bonus, y + 3, W.bonus, 'right');
    cell(doc, money(report.grand.gross), X.gross, y + 3, W.gross, 'right');
    cell(doc, money(report.grand.discount), X.disc, y + 3, W.disc, 'right');
    cell(doc, money(report.grand.wht), X.wht, y + 3, W.wht, 'right');
    cell(doc, money(report.grand.net), X.net, y + 3, W.net, 'right');
  }

  // Recap: units booked per product, in the same A-Z order.
  if (report.products.length > 0) {
    const right = X.net + W.net;
    const unitsCell = (text: string, at: number) => doc.text(text, MARGIN, at, { width: right - MARGIN, height: ROW, align: 'right', lineBreak: false });
    y += ROW + 8;
    ensure(ROW * 4);
    rule(doc, y, GREY);
    doc.font('Helvetica').fontSize(8).fillColor(GREY);
    cell(doc, 'Product', MARGIN, y + 3, 300);
    unitsCell('Units Booked', y + 3);
    rule(doc, y + 14, GREY);
    y += 18;
    for (const p of report.products) {
      ensure(ROW + 16);
      doc.font('Helvetica').fontSize(8.5).fillColor('#000');
      cell(doc, p.packing ? `${p.productName}  ·  ${p.packing}` : p.productName, MARGIN, y, 400);
      unitsCell(String(p.totals.quantity), y);
      y += ROW + 1;
    }
    ensure(ROW + 8);
    rule(doc, y + 1, GREY);
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#000');
    cell(doc, 'Total Booked', MARGIN, y + 4, 300);
    unitsCell(String(report.grand.quantity), y + 4);
  }

  stampPages(doc, h);
  return doc;

  function pageWidthOf() {
    return doc.page.width - MARGIN * 2;
  }
}
