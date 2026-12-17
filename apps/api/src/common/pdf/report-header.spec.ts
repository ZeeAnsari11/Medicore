import PDFDocument from 'pdfkit';
import { dateRangeText, drawReportHeader, headerDate } from './report-header';

const spec = {
  businessName: 'Pharma X Distributors',
  businessAddress: '33-Munir Shaheed Colony, Kasur',
  title: 'Ledger',
  left: ['103000000100767', 'ZAM ZAM PHRAMACY', 'NEAR MELAD GATE SHAHBAZ KAHN'],
  dateRange: { from: '2026-08-02', to: '2026-11-17' },
  rightLine: 'KASUR',
};

const finish = (doc: PDFKit.PDFDocument) =>
  new Promise<Buffer>((resolve) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.end();
  });

describe('report header', () => {
  it('formats dates as "02 Aug, 2026" and ranges with a ">"', () => {
    expect(headerDate('2026-08-02')).toBe('02 Aug, 2026');
    expect(dateRangeText({ from: '2026-08-02', to: '2026-11-17' })).toBe('02 Aug, 2026  >  17 Nov, 2026');
    expect(dateRangeText({ to: '2026-11-17' })).toBe('Up to 17 Nov, 2026');
    expect(dateRangeText({ from: '2026-12-01', to: '2026-12-01' })).toBe('01 Dec, 2026');
    expect(dateRangeText(undefined)).toBe('');
  });

  it('draws every line and returns a y below the rule', async () => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true });
    const text = jest.spyOn(doc, 'text');
    const y = drawReportHeader(doc, spec);
    const drawn = text.mock.calls.map((c) => c[0]);
    expect(drawn).toEqual(expect.arrayContaining([...spec.left, 'Ledger', 'KASUR', '02 Aug, 2026  >  17 Nov, 2026']));
    expect(y).toBeGreaterThan(doc.page.margins.top + 100);
    expect(y).toBeLessThan(doc.page.height / 2);
    const pdf = await finish(doc);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('has no page number in the header (it is in the footer), and shows the date range once on the right', () => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true });
    const text = jest.spyOn(doc, 'text');
    drawReportHeader(doc, spec);
    const drawn = text.mock.calls.map((c) => String(c[0]));
    expect(drawn.some((t) => /^Page \d/.test(t))).toBe(false);
    expect(drawn.filter((t) => t.includes('02 Aug, 2026'))).toHaveLength(1);
  });

  it('puts the date range on the first right-hand line and the city under it', () => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true });
    const text = jest.spyOn(doc, 'text');
    drawReportHeader(doc, spec);
    const at = (t: string) => (text.mock.calls.find((c) => c[0] === t) as unknown as unknown[])[2] as number;
    expect(at('KASUR') - at('02 Aug, 2026  >  17 Nov, 2026')).toBe(15);
  });

  it('keeps going without a party block, address or city', () => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true });
    expect(() => drawReportHeader(doc, { businessName: 'X', title: 'Sales Report' })).not.toThrow();
  });

  // A 1x1 PNG.
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

  it('draws the branch logo and keeps the header below it', async () => {
    const plain = new PDFDocument({ size: 'A4', margin: 50 });
    const withLogo = new PDFDocument({ size: 'A4', margin: 50 });
    const yPlain = drawReportHeader(plain, spec);
    const yLogo = drawReportHeader(withLogo, { ...spec, logo: PNG });
    const [a, b] = [await finish(plain), await finish(withLogo)];
    expect(yLogo).toBeGreaterThanOrEqual(yPlain);
    expect(b.includes(Buffer.from('/Subtype /Image'))).toBe(true);
    expect(a.includes(Buffer.from('/Subtype /Image'))).toBe(false);
  });

  it('skips a logo that is not an image instead of failing the report', async () => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    expect(() => drawReportHeader(doc, { ...spec, logo: Buffer.from('not an image') })).not.toThrow();
    await finish(doc);
  });
});
