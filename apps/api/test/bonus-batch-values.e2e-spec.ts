import { auth, bootstrap, TenantCtx, TestEnv } from './helpers/bootstrap';
import { CUSTOMER_LOCATION } from './helpers/customer';

/**
 * Bonus (free) units are valued at the CP / TP of the batch they were drawn from, whatever the branch's Sale rate is:
 * Highest TP Sale prices a paid line at the highest TP, but the free units still carry their own batch's values.
 * Product: 3 batches received at TP 50, 90, 100 (CP 42.50, 76.50, 85.00).
 */
let env: TestEnv;
const api = () => env.api();
const EXPIRY = (days: number) => new Date(Date.now() + days * 86400_000).toISOString();
const rows = (body: any): any[] => (Array.isArray(body) ? body : body.items ?? body.data ?? body.rows ?? []);
const day = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);

async function call(method: 'post' | 'get' | 'patch', t: { token: string; branchId?: string }, path: string, body?: object, status = 201) {
  const res = await (api() as any)[method](`/api/${path}`).set(auth(t)).send(body);
  if (res.status !== status) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}
/** Every object in the report that is one bonus line (has a batch number and a TP). */
const lines = (node: any, out: any[] = []): any[] => {
  if (Array.isArray(node)) node.forEach((n) => lines(n, out));
  else if (node && typeof node === 'object') {
    if (node.batchNumber !== undefined && node.tp !== undefined) out.push(node);
    else Object.values(node).forEach((v) => lines(v, out));
  }
  return out;
};

describe('Bonus units are valued at their batch CP / TP in both Sale rate modes (e2e)', () => {
  let A: TenantCtx;
  let branchId: string;
  let productId: string;
  let customerId: string;
  const batch: Record<string, string> = {};
  const WANT: Record<string, { cp: number; tp: number }> = { LOW: { cp: 42.5, tp: 50 }, MID: { cp: 76.5, tp: 90 }, TOP: { cp: 85, tp: 100 } };

  beforeAll(async () => {
    env = await bootstrap();
    A = env.A;
    branchId = (await call('post', A, 'branches', { name: 'Main', code: 'MAIN' })).id;
    A.branchId = branchId;
    const mfr = (await call('post', A, 'manufacturers', { name: 'Pfizer', branchId })).id;
    const vendorId = (await call('post', A, 'vendors', { company: 'Vendor', branchId })).id;
    productId = (await call('post', A, 'products', { name: 'Denacort', genericName: 'Denacort', manufacturerId: mfr, unit: 'Strip', tp: 100, cp: 85, rp: 100, barcode: 'D-1', branchId })).id;
    await call('post', A, 'vendor-products', { vendorId, productId, purchasePrice: 10 });
    customerId = (await call('post', A, 'customers', { ...CUSTOMER_LOCATION, name: 'Acme', phone: '0300', branchId })).id;
    for (const [no, tp, days] of [['LOW', 50, 30], ['MID', 90, 60], ['TOP', 100, 90]] as const) {
      await call('post', A, 'purchases', { vendorId, branchId, paymentStatus: 'UNPAID', items: [{ productId, batchNumber: no, expiryDate: EXPIRY(days), quantity: 50, purchasePrice: tp, sellingPrice: tp }] });
    }
    for (const b of rows(await call('get', A, `inventory/${productId}/batches?branchId=${branchId}`, undefined, 200))) batch[b.batchNumber] = b.id;
  }, 240_000);

  afterAll(async () => {
    await env?.close();
  });

  for (const mode of ['HIGHEST_TP', 'BATCH_WISE'] as const) {
    it(`${mode}: each free unit shows its own batch CP and TP`, async () => {
      await call('patch', A, `branches/${branchId}/sale-rate`, { mode }, 200);
      const before = lines(await call('get', A, `reports/claim-bonus?from=2020-01-01&to=${day}&branchId=${branchId}&status=all`, undefined, 200)).length;
      for (const n of ['LOW', 'MID', 'TOP']) {
        await call('post', A, 'sales', {
          branchId, customerId, paymentMethod: 'CASH', paymentStatus: 'UNPAID',
          items: [{ productId, quantity: 1, bonusQuantity: 1, unitPrice: 100, manualAllocations: [{ batchId: batch[n], quantity: 1 }], bonusManualAllocations: [{ batchId: batch[n], quantity: 1 }] }],
        });
      }
      const found = lines(await call('get', A, `reports/claim-bonus?from=2020-01-01&to=${day}&branchId=${branchId}&status=all`, undefined, 200));
      expect(found.length).toBeGreaterThan(before);
      for (const l of found) {
        expect(l.cp).toBe(WANT[l.batchNumber].cp);
        expect(l.tp).toBe(WANT[l.batchNumber].tp);
        expect(l.valueCp).toBe(WANT[l.batchNumber].cp * l.quantity);
        expect(l.valueTp).toBe(WANT[l.batchNumber].tp * l.quantity);
      }
    });
  }

  it('after bonus sales in both modes: Profit & Loss = Balance Sheet, and SSR sales / cost agree with the Profit & Loss', async () => {
    const from = '2020-01-01';
    const pl = await call('get', A, `reports/profit-statement?from=${from}&to=${day}&branchId=${branchId}`, undefined, 200);
    const bs = await call('get', A, `accounting/reports/balance-sheet?branchId=${branchId}&asOfDate=${day}`, undefined, 200);
    expect(Math.round((pl.netProfit - bs.netIncome) * 100) / 100).toBe(0);

    const ssr = await call('get', A, `reports/ssr?from=${from}&to=${day}&branchId=${branchId}`, undefined, 200);
    expect(ssr.totals.netSales).toBe(pl.netSales);
    expect(ssr.totals.cogs).toBe(pl.cogs);
    // 3 free units per mode x 2 modes, each at its own batch CP: 2 x (42.50 + 76.50 + 85.00)
    expect(pl.bonusNotClaimedCp).toBe(408);
    expect(ssr.totals.bonus).toBe(6);
  });
});
