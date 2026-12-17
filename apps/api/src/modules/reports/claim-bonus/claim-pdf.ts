import PDFDocument from 'pdfkit';
import type { BonusClaimDetail } from '@medicore/shared-types';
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
  { key: 'date', head: 'Date', width: 52, align: 'left' },
  { key: 'inv', head: 'Invoice #', width: 46, align: 'left' },
  { key: 'customer', head: 'Customer', width: 110, align: 'left' },
  { key: 'product', head: 'Product / Packing', width: 138, align: 'left' },
  { key: 'batch', head: 'Batch #', width: 64, align: 'left' },
  { key: 'expiry', head: 'Expiry', width: 50, align: 'left' },
  { key: 'qty', head: 'Bonus qty', width: 42, align: 'right' },
  { key: 'cp', head: 'CP', width: 42, align: 'right', cost: true },
  { key: 'vcp', head: 'Value at CP', width: 60, align: 'right', cost: true },
  { key: 'tp', head: 'TP', width: 42, align: 'right', cost: true },
  { key: 'vtp', head: 'Value at TP', width: 60, align: 'right', cost: true },
  { key: 'vendor', head: 'Vendor', width: 80, align: 'left' },
];

/** One claim, to send to the manufacturer: its header and the bonus lines it covers. */
export function buildClaimPdf(claim: BonusClaimDetail, meta: { companyName: string; logo?: Buffer; printedBy: string }): PDFKit.PDFDocument {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: MARGIN, bufferPages: true });
  const cols = COLS.filter((c) => claim.canViewCost || !c.cost);
  const xs: number[] = [];
  cols.reduce((x, c) => (xs.push(x), x + c.width), MARGIN);
  const tableWidth = cols.reduce((w, c) => w + c.width, 0);
  const at = (key: string) => cols.findIndex((c) => c.key === key);
  const bottom = () => doc.page.height - MARGIN - 34;

  const text = (value: string, i: number, y: number) =>
    doc.text(fitText(doc, value, cols[i].width - 4), xs[i] + 2, y, { width: cols[i].width - 4, height: ROW, align: cols[i].align, lineBreak: false });
  const rule = (y: number, color = LIGHT) => doc.moveTo(MARGIN, y).lineTo(MARGIN + tableWidth, y).strokeColor(color).lineWidth(0.6).stroke();

  const startPage = () => {
    const top = drawReportHeader(doc, {
      businessName: meta.companyName,
      logo: meta.logo,
      title: `Bonus Claim #${claim.claimNumber}`,
      left: [`Manufacturer: ${claim.manufacturerName}`, claim.note ? `Note: ${claim.note}` : undefined],
      date: claim.createdAt,
    });
    const y = top + 4;
    rule(y - 2, GREY);
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#000');
    cols.forEach((c, i) => text(c.head, i, y));
    rule(y + ROW, GREY);
    return y + ROW + 4;
  };

  let y = startPage();
  const value = (n?: number) => (n === undefined ? '' : moneyAmount(n));
  for (const r of claim.items) {
    if (y + ROW > bottom()) {
      doc.addPage();
      y = startPage();
    }
    doc.font('Helvetica').fontSize(7.5).fillColor('#000');
    const cells: Record<string, string> = {
      date: r.saleDate ? day(r.saleDate) : '',
      inv: r.invoiceNumber,
      customer: r.customerName ?? '',
      product: r.packing ? `${r.productName} (${r.packing})` : r.productName,
      batch: r.batchNumber,
      expiry: short(r.expiry),
      qty: String(r.quantity),
      cp: value(r.cp),
      vcp: value(r.valueCp),
      tp: value(r.tp),
      vtp: value(r.valueTp),
      vendor: r.vendors.join(', '),
    };
    cols.forEach((c, i) => text(cells[c.key], i, y));
    y += ROW;
  }

  if (y + ROW * 2 > bottom()) {
    doc.addPage();
    y = startPage();
  }
  rule(y + 1, GREY);
  doc.font('Helvetica-Bold').fontSize(8).fillColor('#000');
  doc.text('Total', xs[0] + 2, y + 4, { lineBreak: false });
  text(String(claim.quantity), at('qty'), y + 4);
  if (claim.canViewCost) {
    text(value(claim.valueCp), at('vcp'), y + 4);
    text(value(claim.valueTp), at('vtp'), y + 4);
  }

  drawPageFooters(doc, { preparedBy: meta.printedBy, printedAt: new Date() });
  return doc;
}
