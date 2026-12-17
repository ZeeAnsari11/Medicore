import { fitText } from '../../../common/pdf/fit-text';
import type { SupplyLedgerReport } from '@medicore/shared-types';
import { GREY, MARGIN, bottomOf, dayLabel, drawFilters, letterhead, money, newDocument, rule, stampPages } from './supply-pdf-common';

// Column widths (pt) add up to the A4 portrait text width of 539. Rate sits right before the amounts: Rate, Gross, Discount, Tax, Net.
const W = { inv: 36, name: 103, pack: 46, batch: 52, exp: 36, qty: 24, bonus: 28, rate: 40, gross: 46, disc: 36, tax: 36, net: 56 };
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

const cell = (doc: PDFKit.PDFDocument, text: string, x: number, y: number, width: number, align: 'left' | 'right' | 'center' = 'left') =>
  doc.text(fitText(doc, text, width), x, y, { width, height: ROW, align, lineBreak: false });

const expiry = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }).replace(' ', '-') : '';

/** "Supply Ledger": letterhead, one section per order booker, each invoice a header row followed by its lines. */
export function buildSupplyLedgerPdf(report: SupplyLedgerReport, logo?: Buffer): PDFKit.PDFDocument {
  const doc = newDocument();
  const h = report.header;

  const columnHeads = (y: number) => {
    rule(doc, y - 2, GREY);
    doc.font('Helvetica').fontSize(7).fillColor(GREY);
    const top = ['Invoice', 'Customer', 'Territory', '', 'Phone', '', '', '', 'Gross', 'Discount', 'Sale Tax', 'Net'];
    const bottom = ['Number', 'Description', 'Packing', 'Batch #', 'Exp.', 'Qty', 'Bonus', 'Rate', 'Amount', 'Amount', 'Amount', 'Amount'];
    (Object.keys(W) as Array<keyof typeof W>).forEach((k, i) => {
      const right = i >= 5;
      cell(doc, top[i], X[k], y, W[k], right ? 'right' : 'left');
      cell(doc, bottom[i], X[k], y + 8, W[k], right ? 'right' : 'left');
    });
    rule(doc, y + 18, GREY);
    return y + 22;
  };

  const startPage = (): number => {
    const top = letterhead(doc, h, 'Supply Ledger', logo);
    doc.font('Helvetica').fontSize(8).fillColor('#000');
    const range = h.voucherFrom ? `Sale Invoice #: ${h.voucherFrom}     To Sale Invoice #: ${h.voucherTo}` : 'Sale Invoice #: —';
    doc.text(range, MARGIN, top, { lineBreak: false });
    doc.text(`From Date: ${dayLabel(h.from)}     To Date: ${dayLabel(h.to)}`, MARGIN, top + 11, { lineBreak: false });
    doc.text(`From Area: ${h.areaFrom ?? '—'}     To Area: ${h.areaTo ?? '—'}`, MARGIN + 250, top + 11, { lineBreak: false });
    return columnHeads(drawFilters(doc, h, top + 22) + 6);
  };

  let y = startPage();
  const ensure = (need: number) => {
    if (y + need > bottomOf(doc)) {
      doc.addPage();
      y = startPage();
    }
  };

  if (report.cities.length === 0) {
    doc.font('Helvetica').fontSize(10).fillColor(GREY).text('No supplies match these filters.', MARGIN, y + 10, { lineBreak: false });
  }

  for (const city of report.cities) {
    // The heading is kept with its first invoice.
    ensure(ROW * 5);
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#000');
    cell(doc, `City: ${city.city}`, MARGIN, y, 400);
    y += ROW + 4;

    for (const inv of city.invoices) {
      // The header row never sits alone at the bottom of a page: keep it with its first line.
      ensure(ROW * 2 + 4);
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#000');
      cell(doc, `R ${inv.invoiceNumber}`, X.inv, y, W.inv);
      cell(doc, inv.customerName, X.name, y, W.name);
      cell(doc, inv.territory, X.pack, y, W.pack + W.batch);
      cell(doc, inv.phone ?? '', X.exp, y, W.exp + W.qty);
      cell(doc, money(inv.gross), X.gross, y, W.gross, 'right');
      cell(doc, money(inv.discount), X.disc, y, W.disc, 'right');
      cell(doc, money(inv.saleTax), X.tax, y, W.tax, 'right');
      cell(doc, money(inv.net), X.net, y, W.net, 'right');
      y += ROW + 1;

      doc.font('Helvetica').fontSize(7.5);
      inv.lines.forEach((l, i) => {
        ensure(ROW);
        // A line with a discount, a bonus or an unusual price is printed in bold.
        doc.font(l.discount || l.bonus || l.priceFlagged ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5).fillColor('#000');
        cell(doc, String(i + 1), X.inv, y, W.inv - 6, 'right');
        cell(doc, l.productName, X.name, y, W.name);
        cell(doc, l.packing ?? '', X.pack, y, W.pack);
        cell(doc, l.batchNumber ?? '', X.batch, y, W.batch);
        cell(doc, expiry(l.expiry), X.exp, y, W.exp);
        cell(doc, String(l.quantity), X.qty, y, W.qty, 'right');
        cell(doc, l.bonus ? String(l.bonus) : '', X.bonus, y, W.bonus, 'right');
        cell(doc, money(l.rate), X.rate, y, W.rate, 'right');
        cell(doc, money(l.gross), X.gross, y, W.gross, 'right');
        cell(doc, l.discount ? money(l.discount) : '', X.disc, y, W.disc, 'right');
        cell(doc, l.saleTax ? money(l.saleTax) : '', X.tax, y, W.tax, 'right');
        cell(doc, money(l.net), X.net, y, W.net, 'right');
        y += ROW;
      });
      rule(doc, y + 1);
      y += 4;
    }

    ensure(ROW * 2);
    rule(doc, y, GREY);
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#000');
    cell(doc, `Sub Total: ${city.city}`, X.inv, y + 3, 250);
    cell(doc, money(city.gross), X.gross, y + 3, W.gross, 'right');
    cell(doc, money(city.discount), X.disc, y + 3, W.disc, 'right');
    cell(doc, money(city.saleTax), X.tax, y + 3, W.tax, 'right');
    cell(doc, money(city.net), X.net, y + 3, W.net, 'right');
    y += ROW + 12;
  }

  if (report.cities.length > 1) {
    ensure(ROW * 2);
    rule(doc, y, GREY);
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#000');
    cell(doc, 'Grand Total', X.inv, y + 3, 250);
    cell(doc, money(report.grand.gross), X.gross, y + 3, W.gross, 'right');
    cell(doc, money(report.grand.discount), X.disc, y + 3, W.disc, 'right');
    cell(doc, money(report.grand.saleTax), X.tax, y + 3, W.tax, 'right');
    cell(doc, money(report.grand.net), X.net, y + 3, W.net, 'right');
  }

  stampPages(doc, h);
  return doc;
}
