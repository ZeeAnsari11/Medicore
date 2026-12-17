import PDFDocument from 'pdfkit';
import type { ClaimDiscountReport, DiscountClaimDetail } from '@medicore/shared-types';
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
}

// Landscape A4 with 28pt margins leaves 786pt.
const COLS: Col[] = [
  { key: 'date', head: 'Date', width: 54, align: 'left' },
  { key: 'inv', head: 'Invoice #', width: 46, align: 'left' },
  { key: 'customer', head: 'Customer', width: 116, align: 'left' },
  { key: 'product', head: 'Product / Packing', width: 150, align: 'left' },
  { key: 'batch', head: 'Batch #', width: 66, align: 'left' },
  { key: 'expiry', head: 'Expiry', width: 52, align: 'left' },
  { key: 'qty', head: 'Qty', width: 40, align: 'right' },
  { key: 'pct', head: 'Disc %', width: 44, align: 'right' },
  { key: 'amount', head: 'Discount', width: 62, align: 'right' },
  { key: 'vendor', head: 'Vendor', width: 100, align: 'left' },
  { key: 'claim', head: 'Claim #', width: 40, align: 'right' },
];

interface Line {
  saleDate?: string;
  invoiceNumber: string;
  customerName?: string;
  productName: string;
  packing?: string;
  batchNumber: string;
  expiry?: string;
  quantity: number;
  discountPercent?: number;
  amount: number;
  vendors: string[];
  claimNumber?: number;
}

/** Shared table drawing for the report and for one claim. `groups` are printed with a heading and a total each. */
function draw(
  title: string,
  header: { companyName: string; logo?: Buffer; left: Array<string | undefined>; date?: string; dateRange?: { from: string; to: string }; printedBy: string; printedAt: Date },
  groups: Array<{ name?: string; lines: Line[]; quantity: number; amount: number }>,
  grand: { label: string; quantity: number; amount: number } | null,
  showClaim: boolean,
  emptyText: string,
): PDFKit.PDFDocument {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: MARGIN, bufferPages: true });
  const cols = COLS.filter((c) => showClaim || c.key !== 'claim');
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
      businessName: header.companyName,
      logo: header.logo,
      title,
      left: header.left,
      ...(header.date ? { date: header.date } : { dateRange: header.dateRange ? { from: new Date(`${header.dateRange.from}T00:00:00+05:00`).toISOString(), to: new Date(`${header.dateRange.to}T00:00:00+05:00`).toISOString() } : undefined }),
    });
    const y = top + 4;
    rule(y - 2, GREY);
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#000');
    cols.forEach((c, i) => text(c.head, i, y));
    rule(y + ROW, GREY);
    return y + ROW + 4;
  };

  let y = startPage();
  const ensure = (need: number) => {
    if (y + need > bottom()) {
      doc.addPage();
      y = startPage();
    }
  };

  if (groups.every((g) => g.lines.length === 0)) {
    doc.font('Helvetica').fontSize(10).fillColor(GREY).text(emptyText, MARGIN, y + 10, { lineBreak: false });
  }

  for (const group of groups) {
    if (group.lines.length === 0) continue;
    if (group.name) {
      ensure(ROW * 4);
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#000').text(group.name, MARGIN, y, { lineBreak: false });
      y += ROW + 4;
    }
    for (const r of group.lines) {
      ensure(ROW);
      doc.font('Helvetica').fontSize(7.5).fillColor('#000');
      const cells: Record<string, string> = {
        date: r.saleDate ? day(r.saleDate) : '',
        inv: r.invoiceNumber,
        customer: r.customerName ?? '',
        product: r.packing ? `${r.productName} (${r.packing})` : r.productName,
        batch: r.batchNumber,
        expiry: short(r.expiry),
        qty: String(r.quantity),
        pct: r.discountPercent === undefined ? '' : String(r.discountPercent),
        amount: moneyAmount(r.amount),
        vendor: r.vendors.join(', '),
        claim: r.claimNumber === undefined ? '' : String(r.claimNumber),
      };
      cols.forEach((c, i) => text(cells[c.key], i, y));
      y += ROW;
    }
    ensure(ROW * 2);
    rule(y + 1, GREY);
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#000');
    doc.text(group.name ? `Total: ${group.name}` : 'Total', xs[0] + 2, y + 4, { lineBreak: false });
    text(String(group.quantity), at('qty'), y + 4);
    text(moneyAmount(group.amount), at('amount'), y + 4);
    y += ROW + 14;
  }

  if (grand) {
    ensure(ROW * 2);
    rule(y, GREY);
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#000');
    doc.text(grand.label, xs[0] + 2, y + 4, { lineBreak: false });
    text(String(grand.quantity), at('qty'), y + 4);
    text(moneyAmount(grand.amount), at('amount'), y + 4);
  }

  drawPageFooters(doc, { preparedBy: header.printedBy, printedAt: header.printedAt });
  return doc;
}

/** "Claim Discount": the discount given to customers, grouped by manufacturer, to send with a claim. */
export function buildClaimDiscountPdf(report: ClaimDiscountReport, logo?: Buffer): PDFKit.PDFDocument {
  const h = report.header;
  const status = h.status === 'unclaimed' ? 'Unclaimed discount' : h.status === 'claimed' ? 'Claimed discount' : 'All discount';
  const groups = report.groups.map((g) => ({
    name: g.manufacturerName,
    lines: report.rows.filter((r) => (r.manufacturerId ?? '') === (g.manufacturerId ?? '')),
    quantity: g.quantity,
    amount: g.amount,
  }));
  return draw(
    'Claim Discount',
    {
      companyName: h.companyName,
      logo,
      left: [h.branchName, h.manufacturer ? `Manufacturer: ${h.manufacturer}` : 'All manufacturers', h.product ? `Product: ${h.product}` : undefined, status],
      dateRange: { from: h.from, to: h.to },
      printedBy: h.printedBy,
      printedAt: new Date(h.printedAt),
    },
    groups,
    report.groups.length > 1 ? { label: 'Grand Total', ...report.totals } : null,
    true,
    'No discount to claim for these filters.',
  );
}

/** One claim, to send to the manufacturer: its header and the discount lines it covers. */
export function buildDiscountClaimPdf(claim: DiscountClaimDetail, meta: { companyName: string; logo?: Buffer; printedBy: string }): PDFKit.PDFDocument {
  return draw(
    `Discount Claim #${claim.claimNumber}`,
    {
      companyName: meta.companyName,
      logo: meta.logo,
      left: [`Manufacturer: ${claim.manufacturerName}`, claim.note ? `Note: ${claim.note}` : undefined],
      date: claim.createdAt,
      printedBy: meta.printedBy,
      printedAt: new Date(),
    },
    [{ lines: claim.items, quantity: claim.quantity, amount: claim.amount }],
    null,
    false,
    'This claim has no lines you can see.',
  );
}
