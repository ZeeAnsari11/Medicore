import PDFDocument from 'pdfkit';
import type { Expense, Sale, SupplyReportHeader } from '@medicore/shared-types';
import { buildExpenseLedgerPdf } from '../../modules/accounting/expense-ledger-pdf';
import { LedgerExportService } from '../../modules/accounting/ledger-export.service';
import { buildProfitStatementPdf } from '../../modules/reports/profit/profit-statement-pdf';
import { stampPages } from '../../modules/reports/supply/supply-pdf-common';
import { buildSalesReportPdf } from '../../modules/sales/sales-report-pdf';
import { drawPageFooters, FOOTER_RULE_FROM_BOTTOM, FOOTER_TEXT_FROM_BOTTOM } from './report-header';

interface Written {
  text: string;
  y?: number;
  pageHeight: number;
}

/** Every string a build writes, with the y it was written at and the height of the page it landed on. */
const capture = (build: () => PDFKit.PDFDocument): Written[] => {
  const out: Written[] = [];
  const original = PDFDocument.prototype.text;
  const spy = jest.spyOn(PDFDocument.prototype, 'text').mockImplementation(function (this: PDFKit.PDFDocument, ...args: unknown[]) {
    out.push({ text: String(args[0]), y: typeof args[2] === 'number' ? args[2] : undefined, pageHeight: this.page.height });
    return original.apply(this, args as Parameters<typeof original>);
  });
  try {
    build().end();
  } finally {
    spy.mockRestore();
  }
  return out;
};

/** The three footer pieces of every page, in the order they were drawn. */
const footerOf = (written: Written[], preparedBy: string) => ({
  prepared: written.filter((w) => w.text === `Prepared By: ${preparedBy}`),
  printDate: written.filter((w) => /^Print Date: \d{2}-[A-Z][a-z]{2}-\d{4}$/.test(w.text)),
  pages: written.filter((w) => /^Page \d+ of \d+$/.test(w.text) && w.y !== undefined && w.y > w.pageHeight - 60),
});

const expectFooter = (written: Written[], preparedBy: string, pageCount = 1) => {
  const f = footerOf(written, preparedBy);
  expect(f.prepared).toHaveLength(pageCount);
  expect(f.printDate).toHaveLength(pageCount);
  expect(f.pages).toHaveLength(pageCount);
  // At the very bottom of the page, in the same place on every page.
  for (const w of [...f.prepared, ...f.printDate, ...f.pages]) {
    expect(w.y).toBe(w.pageHeight - FOOTER_TEXT_FROM_BOTTOM);
  }
  expect(f.pages.map((w) => w.text)).toContain(`Page ${pageCount} of ${pageCount}`);
};

describe('drawPageFooters', () => {
  it('puts the footer at the bottom of every page, portrait or landscape, with Page i of n', () => {
    for (const layout of ['portrait', 'landscape'] as const) {
      const written = capture(() => {
        const doc = new PDFDocument({ size: 'A4', layout, margin: 40, bufferPages: true });
        doc.text('first page');
        doc.addPage().text('second page');
        drawPageFooters(doc, { preparedBy: 'hafiz.shafiq', printedAt: new Date('2026-12-01T10:00:00Z') });
        return doc;
      });
      expectFooter(written, 'hafiz.shafiq', 2);
      expect(written.map((w) => w.text)).toContain('Print Date: 01-Dec-2026');
      expect(written.map((w) => w.text)).toContain('Page 1 of 2');
      // Clear of the bottom edge by the same distance whatever the page size.
      const prepared = written.find((w) => w.text.startsWith('Prepared By'))!;
      expect(prepared.pageHeight - prepared.y!).toBe(FOOTER_TEXT_FROM_BOTTOM);
      expect(FOOTER_TEXT_FROM_BOTTOM).toBeLessThan(FOOTER_RULE_FROM_BOTTOM);
    }
  });

  it('leaves "Prepared By" empty rather than printing "undefined" when nobody is known', () => {
    const written = capture(() => {
      const doc = new PDFDocument({ size: 'A4', bufferPages: true });
      doc.text('x');
      drawPageFooters(doc, {});
      return doc;
    });
    expect(written.some((w) => w.text.includes('undefined'))).toBe(false);
  });
});

describe('every report PDF carries the footer', () => {
  const expense = {
    id: 'e1', expenseNumber: 1, tenantId: 't1', branchId: 'b1', expenseAccountId: 'a1', categoryId: 'c1', categoryName: 'Salary',
    amount: 100, expenseDate: '2026-11-02T00:00:00.000Z', paymentMethod: 'CASH', paymentAccountId: 'p1', paymentAccountName: 'Cash',
    description: 'x', journalEntryId: 'j1', createdBy: 'u1', deletedAt: null, createdAt: '', updatedAt: '',
  } as unknown as Expense;

  it('expense sheet', () => {
    const written = capture(() => buildExpenseLedgerPdf({ businessName: 'Demo', branchName: 'Main', expenses: [expense], printedBy: 'demo.admin' }));
    expectFooter(written, 'demo.admin');
  });

  it('sales report (landscape)', () => {
    const sale = { id: 's1', invoiceNumber: '0001', saleDate: '2026-11-18T00:00:00.000Z', customerName: 'Ali', grandTotal: 10, amountPaid: 0, paymentStatus: 'UNPAID' } as unknown as Sale;
    const written = capture(() =>
      buildSalesReportPdf({
        companyName: 'Demo', branchName: 'Main', filters: [], generatedAt: new Date('2026-12-01T10:00:00Z'), printedBy: 'demo.admin',
        summary: { orders: 1, gross: 10, returned: 0, net: 10, paid: 0, remaining: 10 }, rows: [sale],
      }),
    );
    expectFooter(written, 'demo.admin');
    expect(written.some((w) => w.text === 'Print Date: 01-Dec-2026')).toBe(true);
  });

  it('customer / vendor ledger and the all-parties ledger', () => {
    const exporter = new LedgerExportService();
    const gl = capture(() =>
      exporter.build({
        kind: 'PARTY', title: 'Customer Ledger', businessName: 'Demo', branchName: 'Main', printedBy: 'demo.admin', subjectLabel: 'Customer',
        subjectName: 'Ali', period: 'All dates', openingBalance: 0, rows: [], totalDebit: 0, totalCredit: 0, closingBalance: 0, closingLabel: 'Balance due',
      }),
    );
    expectFooter(gl, 'demo.admin');
    const parties = capture(() =>
      exporter.buildParties({
        title: 'All Customers Ledger', businessName: 'Demo', branchName: 'Main', printedBy: 'demo.admin', partyLabel: 'Customer', billedLabel: 'Total invoiced',
        settledLabel: 'Total received', accountLabel: 'Accounts Receivable', filterText: '', summary: [], rows: [],
      }),
    );
    expectFooter(parties, 'demo.admin');
  });

  it('profit statement stays one page and carries it', () => {
    const written = capture(() =>
      buildProfitStatementPdf(
        {
          from: '2026-11-01', to: '2026-11-23', businessName: 'Demo', excludeReturns: false, grossSales: 0, discount: 0, salesTax: 0, returns: 0,
          netSales: 0, openingStock: 0, purchases: 0, totalStock: 0, closingStock: 0, cogs: 0, grossProfit: 0, expenses: [], totalExpenses: 0, bonusClaimedCp: 0, bonusNotClaimedCp: 0, discountClaimed: 0, discountNotClaimed: 0, netProfit: 0,
        } as never,
        'demo.admin',
      ),
    );
    expectFooter(written, 'demo.admin');
  });

  it('supply ledger and summary (their shared stamp)', () => {
    const header = { companyName: 'Demo', branchName: 'Main', from: '2026-11-16', to: '2026-11-16', printedBy: 'admin', printedAt: '2026-11-16T10:00:00.000Z' } as unknown as SupplyReportHeader;
    const written = capture(() => {
      const doc = new PDFDocument({ size: 'A4', margin: 28, bufferPages: true });
      doc.text('body');
      stampPages(doc, header);
      return doc;
    });
    expectFooter(written, 'admin');
    expect(written.some((w) => w.text === 'Print Date: 16-Nov-2026')).toBe(true);
  });
});
