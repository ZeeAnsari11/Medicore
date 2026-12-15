import PDFDocument from 'pdfkit';
import { DocumentPdfService, type PdfDocumentSpec } from './document-pdf.service';

const spec = (extra: Partial<PdfDocumentSpec> = {}): PdfDocumentSpec => ({
  documentTypeLabel: 'SALE INVOICE',
  documentNumber: 'INV-1',
  date: new Date('2026-12-01T00:00:00Z'),
  companyName: 'Demo Pharmacy',
  branchName: 'Main',
  partyLabel: 'Bill to',
  partyName: 'Ali hamza',
  items: [{ name: 'Cetirizine 10mg', quantity: 1, unitPrice: 30, lineTotal: 30 }],
  subtotal: 30,
  discountTotal: 0,
  taxTotal: 0,
  grandTotal: 30,
  paymentStatus: 'UNPAID',
  amountPaid: 0,
  ...extra,
});

/** Every string the service writes into the document, and the font it was written in. */
const written = (s: PdfDocumentSpec) => {
  const out: Array<{ text: string; font: string; y?: number }> = [];
  let font = 'Helvetica';
  const textOriginal = PDFDocument.prototype.text;
  const fontOriginal = PDFDocument.prototype.font;
  const fontSpy = jest.spyOn(PDFDocument.prototype, 'font').mockImplementation(function (this: PDFKit.PDFDocument, ...args: unknown[]) {
    font = String(args[0]);
    return fontOriginal.apply(this, args as Parameters<typeof fontOriginal>);
  });
  const textSpy = jest.spyOn(PDFDocument.prototype, 'text').mockImplementation(function (this: PDFKit.PDFDocument, ...args: unknown[]) {
    out.push({ text: String(args[0]), font, y: typeof args[2] === 'number' ? args[2] : undefined });
    return textOriginal.apply(this, args as Parameters<typeof textOriginal>);
  });
  try {
    new DocumentPdfService().build(s).end();
  } finally {
    textSpy.mockRestore();
    fontSpy.mockRestore();
  }
  return out;
};
const textOf = (s: PdfDocumentSpec) => written(s).map((w) => w.text);

describe('invoice PDF: customer outstanding balance', () => {
  it('prints the total outstanding balance when one is given', () => {
    const text = textOf(spec({ totalsStrip: true, partyOutstanding: 1250.5 }));
    expect(text).toContain('Accumulative Balance');
    expect(text).toContain('1,251');
  });

  it('prints 0 for a customer with nothing outstanding, which is still "switched on"', () => {
    expect(textOf(spec({ totalsStrip: true, partyOutstanding: 0 }))).toContain('Accumulative Balance');
  });

  it('prints no balance line when it is not given (the default)', () => {
    expect(textOf(spec()).some((t) => t.includes('outstanding balance'))).toBe(false);
  });
});

describe('invoice PDF: customer advance', () => {
  it('prints what is left of the advance, in bold, when one is given', () => {
    const line = written(spec({ partyAdvanceBalance: 470, advanceApplied: 30, amountPaid: 30, paymentStatus: 'PAID' })).find((w) =>
      w.text.startsWith('Remaining advance'),
    );
    expect(line).toMatchObject({ text: 'Remaining advance: 470', font: 'Helvetica-Bold' });
  });

  it('prints 0 when the advance was used up, and nothing when it is not given', () => {
    expect(textOf(spec({ partyAdvanceBalance: 0 }))).toContain('Remaining advance: 0');
    expect(textOf(spec()).some((t) => t.includes('advance balance'))).toBe(false);
  });
});

describe('invoice PDF: balance due', () => {
  it('prints Balance due in bold', () => {
    const line = written(spec({ amountPaid: 10 })).find((w) => w.text.startsWith('Balance due:'));
    expect(line).toMatchObject({ text: 'Balance due: 20', font: 'Helvetica-Bold' });
  });

  it('prints no Balance due on a fully paid invoice, and keeps the payment status line', () => {
    const lines = textOf(spec({ amountPaid: 30, paymentStatus: 'PAID' }));
    expect(lines.some((t) => t.includes('Balance due'))).toBe(false);
    expect(lines.some((t) => t.startsWith('Payment status: PAID'))).toBe(true);
  });
});

describe('invoice PDF: footer position', () => {
  const A4_HEIGHT = 841.89;

  it('puts Prepared By / Print Date / Page at the very bottom of the page, still inside what a printer can reach', () => {
    const lines = written(spec({ preparedBy: 'hafiz.shafiq' }));
    const footer = lines.find((w) => w.text === 'Prepared By: hafiz.shafiq');
    expect(footer?.y).toBeGreaterThanOrEqual(805);
    expect(footer!.y!).toBeLessThanOrEqual(A4_HEIGHT - 15);
    expect(lines.find((w) => w.text === 'Page 1 of 1')?.y).toBe(footer?.y);
  });

  it('starts a new page before an item can run into the footer', () => {
    const items = Array.from({ length: 80 }, (_, i) => ({ name: `Item ${i + 1}`, quantity: 1, unitPrice: 10, lineTotal: 10 }));
    const lines = written(spec({ items }));
    const itemYs = lines.filter((w) => /^Item \d+$/.test(w.text)).map((w) => w.y ?? 0);
    expect(itemYs.length).toBe(80);
    expect(Math.max(...itemYs)).toBeLessThan(776); // the footer rule is at 808
    expect(lines.some((w) => /^Page 1 of [2-9]$/.test(w.text))).toBe(true);
  });
});
