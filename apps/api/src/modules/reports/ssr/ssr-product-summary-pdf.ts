import PDFDocument from 'pdfkit';
import { fitText } from '../../../common/pdf/fit-text';
import { drawPageFooters, drawReportHeader } from '../../../common/pdf/report-header';
import { moneyAmount } from '../../../common/money/whole-amount';

export interface ProductSummaryInvoice {
  invoiceNumber: string;
  date: string;
  customerName: string;
  voided: boolean;
  unitsSold: number;
  value: number;
  unitsReturned: number;
  returnsValue: number;
  batches: Array<{ batchNumber: string; quantity: number }>;
}

export interface ProductSummarySection {
  label: string;
  pack?: string;
  invoices: ProductSummaryInvoice[];
}

export interface ProductSummaryInput {
  businessName: string;
  businessAddress?: string;
  branchName?: string;
  from: string;
  to: string;
  preparedBy?: string;
  logo?: Buffer;
  products: ProductSummarySection[];
}

const M = 28;
const GREY = '#555555';
// Column widths (pt) add up to the A4 portrait text width of 539.
const W = { inv: 44, date: 58, customer: 150, batch: 120, units: 44, value: 66, returned: 57 };
const X = (() => {
  let x = M;
  const out = {} as Record<keyof typeof W, number>;
  for (const k of Object.keys(W) as Array<keyof typeof W>) {
    out[k] = x;
    x += W[k];
  }
  return out;
})();
const ROW = 11;
const num = (n: number) => String(Math.round(n * 100) / 100);

/** "Product Summary" of the SSR: each picked product with the invoices it was sold on (invoice, date, customer, batch, units, value, returned). */
export function buildSsrProductSummaryPdf(input: ProductSummaryInput): PDFKit.PDFDocument {
  const doc = new PDFDocument({ size: 'A4', layout: 'portrait', margin: M, bufferPages: true });
  const right = X.returned + W.returned;
  const cell = (text: string, x: number, y: number, width: number, align: 'left' | 'right' = 'left') =>
    doc.text(fitText(doc, text, width), x, y, { width, height: ROW, align, lineBreak: false });
  const rule = (y: number, color = '#bdbdbd') => doc.moveTo(M, y).lineTo(right, y).strokeColor(color).lineWidth(0.6).stroke();
  const bottom = () => doc.page.height - M - 34;

  const columnHeads = (y: number) => {
    rule(y - 2, GREY);
    doc.font('Helvetica').fontSize(7).fillColor(GREY);
    cell('Invoice', X.inv, y, W.inv);
    cell('Date', X.date, y, W.date);
    cell('Customer', X.customer, y, W.customer);
    cell('Batch', X.batch, y, W.batch);
    cell('Units', X.units, y, W.units, 'right');
    cell('Value', X.value, y, W.value, 'right');
    cell('Returned', X.returned, y, W.returned, 'right');
    rule(y + 10, GREY);
    return y + 14;
  };
  const startPage = () =>
    columnHeads(
      drawReportHeader(doc, {
        businessName: input.businessName,
        businessAddress: input.businessAddress,
        logo: input.logo,
        title: 'Product Summary',
        left: [input.branchName],
        dateRange: { from: input.from, to: input.to },
        tight: true,
      }) + 6,
    );

  let y = startPage();
  const ensure = (need: number) => {
    if (y + need > bottom()) {
      doc.addPage();
      y = startPage();
    }
  };

  if (input.products.length === 0) doc.font('Helvetica').fontSize(10).fillColor(GREY).text('No sales match these filters.', M, y + 10, { lineBreak: false });

  let units = 0;
  let value = 0;
  let returnedValue = 0;
  for (const p of input.products) {
    ensure(ROW * 4);
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#000');
    cell(p.pack ? `${p.label}  ·  ${p.pack}` : p.label, M, y, right - M);
    y += ROW + 3;

    let pu = 0;
    let pv = 0;
    let prv = 0;
    if (p.invoices.length === 0) {
      doc.font('Helvetica').fontSize(7.5).fillColor(GREY);
      cell('No invoices.', M, y, 200);
      y += ROW;
    }
    for (const i of p.invoices) {
      ensure(ROW);
      doc.font('Helvetica').fontSize(7.5).fillColor(i.voided ? GREY : '#000');
      cell(i.voided ? `${i.invoiceNumber} (void)` : i.invoiceNumber, X.inv, y, W.inv);
      cell(new Date(i.date).toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi' }), X.date, y, W.date);
      cell(i.customerName, X.customer, y, W.customer);
      cell(i.batches.length ? i.batches.map((b) => `${b.batchNumber} (${num(b.quantity)})`).join(', ') : '-', X.batch, y, W.batch);
      cell(num(i.unitsSold), X.units, y, W.units, 'right');
      cell(moneyAmount(i.value), X.value, y, W.value, 'right');
      cell(i.unitsReturned ? `${num(i.unitsReturned)} (${moneyAmount(i.returnsValue)})` : '-', X.returned, y, W.returned, 'right');
      y += ROW;
      if (!i.voided) {
        pu += i.unitsSold;
        pv += i.value;
        prv += i.returnsValue;
      }
    }

    ensure(ROW + 6);
    rule(y + 1);
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#000');
    cell('Total', X.inv, y + 3, 100);
    cell(num(pu), X.units, y + 3, W.units, 'right');
    cell(moneyAmount(pv), X.value, y + 3, W.value, 'right');
    cell(prv ? moneyAmount(prv) : '', X.returned, y + 3, W.returned, 'right');
    // What the product really sold for: value less what came back.
    y += ROW + 3;
    ensure(ROW);
    cell('Net (Value - Returned)', X.inv, y + 3, 200);
    cell(moneyAmount(pv - prv), X.value, y + 3, W.value, 'right');
    y += ROW + 12;
    units += pu;
    value += pv;
    returnedValue += prv;
  }

  if (input.products.length > 1) {
    ensure(ROW * 2);
    rule(y, GREY);
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#000');
    cell('Grand Total', X.inv, y + 3, 150);
    cell(num(units), X.units, y + 3, W.units, 'right');
    cell(moneyAmount(value), X.value, y + 3, W.value, 'right');
    cell(returnedValue ? moneyAmount(returnedValue) : '', X.returned, y + 3, W.returned, 'right');
    ensure(ROW * 2);
    y += ROW + 3;
    cell('Net (Value - Returned)', X.inv, y + 3, 200);
    cell(moneyAmount(value - returnedValue), X.value, y + 3, W.value, 'right');
  }

  drawPageFooters(doc, { preparedBy: input.preparedBy, printedAt: new Date() });
  return doc;
}
