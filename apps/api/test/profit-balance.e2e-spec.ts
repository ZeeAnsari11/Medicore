import { auth, bootstrap, TenantCtx, TestEnv } from './helpers/bootstrap';
import { CUSTOMER_LOCATION } from './helpers/customer';

/**
 * The Profit & Loss statement and the Balance Sheet must report the same profit for the same data, whatever the amounts
 * look like (whole, fractional, discounted, taxed, bonus units, returns, expenses). The scenarios build up one tenant,
 * and after each one the two reports are compared to the paisa.
 */
let env: TestEnv;
const api = () => env.api();
const EXPIRY = new Date(Date.now() + 400 * 86400_000).toISOString();
const rows = (body: any): any[] => (Array.isArray(body) ? body : body.items ?? body.data ?? body.rows ?? []);
const day = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
const r2 = (n: number) => Math.round(n * 100) / 100;

async function post(t: TenantCtx, path: string, body: object, status = 201) {
  const res = await api().post(`/api/${path}`).set(auth(t)).send(body);
  if (res.status !== status) throw new Error(`POST ${path} -> ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}
async function get(t: TenantCtx, path: string, status = 200) {
  const res = await api().get(`/api/${path}`).set(auth(t));
  if (res.status !== status) throw new Error(`GET ${path} -> ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

describe('Profit & Loss equals Balance Sheet net income (e2e)', () => {
  let A: TenantCtx;
  let branchId: string;
  let vendorId: string;
  let customerId: string;
  let mfrId: string;
  let cashAccountId: string;
  let expenseAccountId: string;
  let n = 0;
  const table: Array<{ scenario: string; pnl: number; balanceSheet: number; gap: number }> = [];

  const product = async (name: string) => {
    const id = (await post(A, 'products', { name: `${name} ${++n}`, genericName: name, manufacturerId: mfrId, unit: 'Strip', tp: 100, cp: 85, rp: 100, barcode: `SKU-${n}`, branchId })).id;
    await post(A, 'vendor-products', { vendorId, productId: id, purchasePrice: 10 });
    return id;
  };
  const purchase = (productId: string, extra: object, item: object, status = 201) =>
    post(A, 'purchases', {
      vendorId, branchId, paymentStatus: 'UNPAID',
      items: [{ productId, batchNumber: `B-${++n}`, expiryDate: EXPIRY, sellingPrice: 100, ...item }],
      ...extra,
    }, status);
  const sale = (productId: string, item: object, extra: object = {}) =>
    post(A, 'sales', {
      branchId, customerId, paymentMethod: 'CASH', paymentStatus: 'UNPAID',
      items: [{ productId, ...item }],
      ...extra,
    });
  const batchOf = async (productId: string) => rows(await get(A, `inventory/${productId}/batches?branchId=${branchId}`))[0].id as string;

  /** Both reports for the whole life of the tenant, to today. */
  const compare = async (scenario: string) => {
    const pl = await get(A, `reports/profit-statement?from=2020-01-01&to=${day}&branchId=${branchId}`);
    const bs = await get(A, `accounting/reports/balance-sheet?branchId=${branchId}&asOfDate=${day}`);
    const gap = r2(pl.netProfit - bs.netIncome);
    table.push({ scenario, pnl: pl.netProfit, balanceSheet: bs.netIncome, gap });
    return { pl, bs, gap };
  };

  beforeAll(async () => {
    env = await bootstrap();
    A = env.A;
    branchId = (await post(A, 'branches', { name: 'Main', code: 'MAIN' })).id;
    A.branchId = branchId;
    mfrId = (await post(A, 'manufacturers', { name: 'Pfizer', branchId })).id;
    vendorId = (await post(A, 'vendors', { company: 'Vendor One', branchId })).id;
    customerId = (await post(A, 'customers', { ...CUSTOMER_LOCATION, name: 'Acme Clinic', phone: '0300', branchId })).id;
    const accounts = rows(await get(A, 'accounting/accounts'));
    cashAccountId = accounts.find((a: any) => a.systemKey === 'CASH').id;
    expenseAccountId = accounts.find((a: any) => a.type === 'EXPENSE' && a.systemKey !== 'COGS').id;
  }, 240_000);

  afterAll(async () => {
    // eslint-disable-next-line no-console
    console.table(table);
    await env?.close();
  });

  it('empty books', async () => {
    expect((await compare('empty')).gap).toBe(0);
  });

  it('whole-number purchase and sale', async () => {
    const p = await product('Whole');
    await purchase(p, {}, { quantity: 10, purchasePrice: 100 }); // 10 x 100 less 15% = 850
    await sale(p, { quantity: 4, unitPrice: 150 }); // 600
    expect((await compare('whole purchase + whole sale')).gap).toBe(0);
  });

  it('fractional purchase: TP 425 x 10, no Disc % (branch 15%) = 3,612.50, invoice 3,613', async () => {
    const p = await product('Frac');
    await purchase(p, {}, { quantity: 10, purchasePrice: 425 });
    expect((await compare('purchase TP 425 x 10 @15%')).gap).toBe(0);
  });

  it('fractional sale: 3 x 425.70 with 8% discount = 1,174.93, invoice 1,175', async () => {
    const p = await product('FracSale');
    await purchase(p, {}, { quantity: 20, purchasePrice: 300 });
    await sale(p, { quantity: 3, unitPrice: 425.7, discountPercent: 8 });
    expect((await compare('sale 3 x 425.70 -8%')).gap).toBe(0);
  });

  it('purchase with its own Disc % and bonus units', async () => {
    const p = await product('Bonus');
    await purchase(p, {}, { quantity: 7, bonusQuantity: 2, purchasePrice: 333.33, discountPercent: 8 });
    expect((await compare('purchase 7+2 bonus @333.33 -8%')).gap).toBe(0);
  });

  it('purchase with tax', async () => {
    const p = await product('TaxBuy');
    await purchase(p, {}, { quantity: 9, purchasePrice: 127.45, discountPercent: 5, taxPercent: 5 });
    expect((await compare('purchase with 5% tax')).gap).toBe(0);
  });

  it('sale with tax and bonus units', async () => {
    const p = await product('TaxSell');
    await purchase(p, {}, { quantity: 50, purchasePrice: 200 });
    await sale(p, { quantity: 7, bonusQuantity: 1, unitPrice: 233.33, discountPercent: 3.5, taxPercent: 17 });
    expect((await compare('sale with tax + bonus')).gap).toBe(0);
  });

  it('partially paid sale and a walk-in cash sale', async () => {
    const p = await product('Paid');
    await purchase(p, {}, { quantity: 30, purchasePrice: 99.99 });
    await sale(p, { quantity: 5, unitPrice: 119.37 }, { amountPaid: 300, paymentStatus: 'PARTIAL' });
    await sale(p, { quantity: 2, unitPrice: 119.37 }, { paymentStatus: 'PAID' });
    expect((await compare('partial paid + fully paid')).gap).toBe(0);
  });

  it('sale return (partial) of a fractional sale', async () => {
    const p = await product('Ret');
    await purchase(p, {}, { quantity: 20, purchasePrice: 310.5 });
    const s = await sale(p, { quantity: 6, unitPrice: 377.77, discountPercent: 7 });
    await post(A, 'accounting/returns/sale', {
      saleId: s.id, branchId,
      items: [{ productId: p, batchAllocations: [{ batchId: await batchOf(p), quantity: 2 }] }],
      settlement: { mode: 'ADJUST' },
    });
    expect((await compare('partial sale return')).gap).toBe(0);
  });

  it('purchase return', async () => {
    const p = await product('PRet');
    const pur = await purchase(p, {}, { quantity: 12, purchasePrice: 211.11 });
    await post(A, 'accounting/returns/purchase', {
      purchaseId: pur.id, branchId,
      items: [{ productId: p, batchId: await batchOf(p), quantity: 3 }],
    });
    expect((await compare('purchase return')).gap).toBe(0);
  });

  it('expense with decimals', async () => {
    await post(A, 'accounting/expenses', {
      branchId, amount: 1234.56, paymentMethod: 'CASH', paymentAccountId: cashAccountId, expenseAccountId, description: 'rent',
    });
    expect((await compare('expense 1,234.56')).gap).toBe(0);
  });

  it('stock adjustment (add and subtract)', async () => {
    const p = await product('Adj');
    const batchNumber = `OPEN-${++n}`;
    await post(A, 'inventory/adjustments', { branchId, productId: p, batchNumber, expiryDate: EXPIRY, operation: 'add', quantity: 40, purchasePrice: 12.34 });
    await post(A, 'inventory/adjustments', { branchId, productId: p, batchNumber, expiryDate: EXPIRY, operation: 'subtract', quantity: 3 });
    expect((await compare('stock adjustment')).gap).toBe(0);
  });

  it('many mixed invoices: gaps must not accumulate', async () => {
    const p = await product('Bulk');
    await purchase(p, {}, { quantity: 1000, purchasePrice: 87.37 });
    for (let i = 1; i <= 25; i++) {
      await sale(p, { quantity: (i % 7) + 1, unitPrice: r2(90 + i * 1.37), discountPercent: (i % 4) * 2.5 });
    }
    for (let i = 1; i <= 8; i++) {
      await purchase(await product(`Mix${i}`), {}, { quantity: i + 2, purchasePrice: r2(41.13 * i + 0.07), discountPercent: i % 2 ? 4 : undefined });
    }
    expect((await compare('25 sales + 8 purchases, mixed decimals')).gap).toBe(0);
  });
});
