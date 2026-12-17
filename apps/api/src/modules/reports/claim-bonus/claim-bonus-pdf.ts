import PDFDocument from 'pdfkit';
import type { ClaimBonusReport } from '@medicore/shared-types';
import { fitText } from '../../../common/pdf/fit-text';
import { drawPageFooters, drawReportHeader } from '../../../common/pdf/report-header';
import { moneyAmount } from '../../../common/money/whole-amount';

const MARGIN = 28;
const ROW = 12;
const GREY = '#555555';
const LIGHT = '#bdbdbd';

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: '2-digit', year: 'numeric' });
const short = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }).replace(' ', '-') : '');

interface Col {
  key: string;
  head: string;
  width: number;
  align: 'left' | 'right';
  cost?: boolean;
}

// Landscape A4 with 28pt margins leaves 786pt.
const COLS: Col[] = [
  { key: 'date', head: 'Date', width: 50, align: 'left' },
  { key: 'inv', head: 'Invoice #', width: 40, align: 'left' },
  { key: 'customer', head: 'Customer', width: 100, align: 'left' },
  { key: 'product', head: 'Product / Packing', width: 124, align: 'left' },
  { key: 'batch', head: 'Batch #', width: 60, align: 'left' },
  { key: 'expiry', head: 'Expiry', width: 48, align: 'left' },
  { key: 'qty', head: 'Bonus qty', width: 38, align: 'right' },
  { key: 'cp', head: 'CP', width: 40, align: 'right', cost: true },
  { key: 'vcp', head: 'Value at CP', width: 56, align: 'right', cost: true },
  { key: 'tp', head: 'TP', width: 40, align: 'right', cost: true },
  { key: 'vtp', head: 'Value at TP', width: 56, align: 'right', cost: true },
  { key: 'vendor', head: 'Vendor', width: 90, align: 'left' },
  { key: 'claim', head: 'Claim #', width: 36, align: 'right' },
];

/** "Claim Bonus": bonus units given to customers, grouped by manufacturer, to send with a claim. */
export function buildClaimBonusPdf(report: ClaimBonusReport, logo?: Buffer): PDFKit.PDFDocument {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: MARGIN, bufferPages: true });
  const cols = COLS.filter((c) => report.canViewCost || !c.cost);
  const xs: number[] = [];
  cols.reduce((x, c) => (xs.push(x), x + c.width), MARGIN);
  const tableWidth = cols.reduce((w, c) => w + c.width, 0);
  const at = (key: string) => cols.findIndex((c) => c.key === key);
  const bottom = () => doc.page.height - MARGIN - 34;
  const h = report.header;

  const text = (value: string, i: number, y: number) =>
    doc.text(fitText(doc, value, cols[i].width - 4), xs[i] + 2, y, { width: cols[i].width - 4, height: ROW, align: cols[i].align, lineBreak: false });

  const rule = (y: number, color = LIGHT) => doc.moveTo(MARGIN, y).lineTo(MARGIN + tableWidth, y).strokeColor(color).lineWidth(0.6).stroke();

  const heads = (y: number) => {
    rule(y - 2, GREY);
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#000');
    cols.forEach((c, i) => text(c.head, i, y));
    rule(y + ROW, GREY);
    return y + ROW + 4;
  };

  const startPage = () => {
    const status = h.status === 'unclaimed' ? 'Unclaimed bonus' : h.status === 'claimed' ? 'Claimed bonus' : 'All bonus';
    const top = drawReportHeader(doc, {
      businessName: h.companyName,
      logo,
      title: 'Claim Bonus',
      left: [h.branchName, h.manufacturer ? `Manufacturer: ${h.manufacturer}` : 'All manufacturers', h.product ? `Product: ${h.product}` : undefined, status],
      dateRange: { from: new Date(`${h.from}T00:00:00+05:00`).toISOString(), to: new Date(`${h.to}T00:00:00+05:00`).toISOString() },
    });
    return heads(top + 4);
  };

  let y = startPage();
  const ensure = (need: number) => {
    if (y + need > bottom()) {
      doc.addPage();
      y = startPage();
    }
  };
  const value = (n?: number) => (n === undefined ? '' : moneyAmount(n));

  if (report.rows.length === 0) {
    doc.font('Helvetica').fontSize(10).fillColor(GREY).text('No bonus to claim for these filters.', MARGIN, y + 10, { lineBreak: false });
  }

  for (const group of report.groups) {
    ensure(ROW * 4);
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#000').text(group.manufacturerName, MARGIN, y, { lineBreak: false });
    y += ROW + 4;
    for (const r of report.rows.filter((row) => (row.manufacturerId ?? '') === (group.manufacturerId ?? ''))) {
      ensure(ROW);
      doc.font('Helvetica').fontSize(7.5).fillColor('#000');
      const cells: Record<string, string> = {
        date: day(r.saleDate),
        inv: r.invoiceNumber,
        customer: r.customerName ?? '',
        product: r.packing ? `${r.productName} (${r.packing})` : r.productName,
        batch: r.batchNumber,
        expiry: short(r.expiry),
        qty: String(r.quantity),
        cp: r.cp === undefined ? '' : moneyAmount(r.cp),
        vcp: value(r.valueCp),
        tp: r.tp === undefined ? '' : moneyAmount(r.tp),
        vtp: value(r.valueTp),
        vendor: r.vendors.join(', '),
        claim: r.claimNumber === undefined ? '' : String(r.claimNumber),
      };
      cols.forEach((c, i) => text(cells[c.key], i, y));
      y += ROW;
    }
    ensure(ROW * 2);
    rule(y + 1, GREY);
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#000');
    doc.text(`Total: ${group.manufacturerName}`, xs[0] + 2, y + 4, { lineBreak: false });
    text(String(group.quantity), at('qty'), y + 4);
    if (report.canViewCost) {
      text(value(group.valueCp), at('vcp'), y + 4);
      text(value(group.valueTp), at('vtp'), y + 4);
    }
    y += ROW + 14;
  }

  if (report.groups.length > 1) {
    ensure(ROW * 2);
    rule(y, GREY);
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#000');
    doc.text('Grand Total', xs[0] + 2, y + 4, { lineBreak: false });
    text(String(report.totals.quantity), at('qty'), y + 4);
    if (report.canViewCost) {
      text(value(report.totals.valueCp), at('vcp'), y + 4);
      text(value(report.totals.valueTp), at('vtp'), y + 4);
    }
  }

  drawPageFooters(doc, { preparedBy: h.printedBy, printedAt: new Date(h.printedAt) });
  return doc;
}
