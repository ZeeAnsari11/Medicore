import type { ClaimBonusReport } from '@medicore/shared-types';
import { buildClaimBonusPdf } from './claim-bonus-pdf';

const render = (doc: PDFKit.PDFDocument) =>
  new Promise<Buffer>((resolve) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.end();
  });

const report = (over: Partial<ClaimBonusReport> = {}): ClaimBonusReport => ({
  header: { companyName: 'Demo Pharma', branchName: 'Main', from: '2026-12-01', to: '2026-12-03', printedBy: 'admin', printedAt: '2026-12-03T10:00:00.000Z', status: 'unclaimed' },
  canViewCost: true,
  rows: [
    {
      key: 's1|p1|b1',
      saleId: 's1',
      invoiceNumber: '0001',
      saleDate: '2026-12-02T08:00:00.000Z',
      customerName: 'Demo Customer',
      manufacturerId: 'm1',
      manufacturerName: 'XYZ',
      productId: 'p1',
      productName: 'Panadol',
      packing: '10x10',
      batchId: 'b1',
      batchNumber: 'B-1',
      expiry: '2027-12-31T00:00:00.000Z',
      quantity: 10,
      given: 10,
      covered: 0,
      cp: 5,
      tp: 8,
      valueCp: 50,
      valueTp: 80,
      vendors: ['Vendor A'],
      claimed: false,
    },
  ],
  groups: [{ manufacturerId: 'm1', manufacturerName: 'XYZ', quantity: 10, valueCp: 50, valueTp: 80, products: [] }],
  totals: { quantity: 10, valueCp: 50, valueTp: 80 },
  ...over,
});

describe('buildClaimBonusPdf', () => {
  it('renders a PDF with the values', async () => {
    const pdf = await render(buildClaimBonusPdf(report()));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('renders without the cost columns and with no rows', async () => {
    const pdf = await render(buildClaimBonusPdf(report({ canViewCost: false, rows: [], groups: [], totals: { quantity: 0 } })));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
