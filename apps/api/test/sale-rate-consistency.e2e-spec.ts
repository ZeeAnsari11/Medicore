import { auth, bootstrap, TenantCtx, TestEnv } from './helpers/bootstrap';
import { CUSTOMER_LOCATION } from './helpers/customer';

/**
 * Sale rate = Batch Wise / Highest TP, checked at every place it touches: the sale price, the DP / CP floor for an order
 * booker and an admin, pending-order price edits, invoice totals, SSR and the Profit & Loss / Balance Sheet agreement.
 * Product: 3 batches received at TP 50, 90, 100 (CP 42.50, 76.50, 85.00; DP 45.05, 81.09, 90.10).
 */
let env: TestEnv;
const api = () => env.api();
const EXPIRY = (days: number) => new Date(Date.now() + days * 86400_000).toISOString();
const rows = (body: any): any[] => (Array.isArray(body) ? body : body.items ?? body.data ?? body.rows ?? []);
const day = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
const r2 = (n: number) => Math.round(n * 100) / 100;

async function call(method: 'post' | 'get' | 'patch' | 'put', t: { token: string; branchId?: string }, path: string, body?: object, status = 201) {
  const res = await (api() as any)[method](`/api/${path}`).set(auth(t)).send(body);
  if (res.status !== status) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

describe('Sale rate consistency (e2e)', () => {
  let A: TenantCtx;
  let booker: { token: string; branchId: string };
  let processor: { token: string; branchId: string };
  let branchId: string;
  let productId: string;
  let customerId: string;
  const batch: Record<string, string> = {};
  const NAMES = ['LOW', 'MID', 'TOP'] as const;

  const setMode = (mode: 'HIGHEST_TP' | 'BATCH_WISE') => call('patch', A, `branches/${branchId}/sale-rate`, { mode }, 200);
  const line = (b: (typeof NAMES)[number], extra: object = {}) => ({ productId, quantity: 1, manualAllocations: [{ batchId: batch[b], quantity: 1 }], ...extra });
  const sale = (t: { token: string; branchId?: string }, items: object[], status = 201, extra: object = {}) =>
    call('post', t, 'sales', { branchId, customerId, paymentMethod: 'CASH', paymentStatus: 'UNPAID', items, ...extra }, status);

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

    // An order booker: a plain user whose sales wait as pending orders and who may not go below DP.
    const role = await call('post', A, 'roles', {
      name: 'Booker', allowedModules: ['sales:create', 'sales:read', 'customers:read', 'products:read', 'inventory:read', 'pending_orders:read'],
    });
    const created = await call('post', A, 'users', {
      username: 'booker1', fullName: 'Booker One', territory: 'North', city: 'Kasur', address: '1 Mall Road', branchId, tenantRole: 'TENANT_USER', roleId: role.id,
    });
    const login = await (api() as any).post('/api/auth/login').send({ username: 'booker1', password: created.temporaryPassword });
    booker = { token: login.body.accessToken, branchId };

    // A non-admin who processes orders: their price edits are held to DP, not CP.
    const procRole = await call('post', A, 'roles', { name: 'Processor', allowedModules: ['process_orders:read', 'sales:read'] });
    const proc = await call('post', A, 'users', {
      username: 'proc1', fullName: 'Proc One', territory: 'North', city: 'Kasur', address: '2 Mall Road', branchId, tenantRole: 'TENANT_USER', roleId: procRole.id,
    });
    const procLogin = await (api() as any).post('/api/auth/login').send({ username: 'proc1', password: proc.temporaryPassword });
    processor = { token: procLogin.body.accessToken, branchId };
  }, 240_000);

  afterAll(async () => {
    await env?.close();
  });

  it('Highest TP Sale: every batch sells at 100, whichever batch is drawn', async () => {
    await setMode('HIGHEST_TP');
    for (const n of NAMES) expect((await sale(A, [line(n)])).items[0].unitPrice).toBe(100);
  });

  it('Batch Wise: an admin is floored at each batch CP (42.50 / 76.50 / 85.00), exactly at the floor passes', async () => {
    await setMode('BATCH_WISE');
    const floors: Record<string, number> = { LOW: 42.5, MID: 76.5, TOP: 85 };
    for (const n of NAMES) {
      await sale(A, [line(n, { unitPrice: floors[n] - 0.01 })], 400);
      expect((await sale(A, [line(n, { unitPrice: floors[n] })])).items[0].unitPrice).toBe(floors[n]);
    }
  });

  it('Batch Wise: a discount counts, the discounted price is held to the batch CP', async () => {
    await sale(A, [line('LOW', { unitPrice: 50, discountPercent: 20 })], 400); // 40 < 42.50
    expect((await sale(A, [line('LOW', { unitPrice: 50, discountPercent: 10 })])).items[0].unitPrice).toBe(50); // 45 >= 42.50
  });

  it('Highest TP Sale: the floor is the product CP for every batch (85), not the batch CP', async () => {
    await setMode('HIGHEST_TP');
    for (const n of NAMES) {
      await sale(A, [line(n, { unitPrice: 84.99 })], 400);
      await sale(A, [line(n, { unitPrice: 85 })]);
    }
  });

  it('an order booker is floored at the batch DP (CP + 6%) when Batch Wise, the product DP (90.10) otherwise', async () => {
    await setMode('BATCH_WISE');
    await sale(booker, [line('LOW', { unitPrice: 45 })], 400); // DP 45.05
    expect((await sale(booker, [line('LOW', { unitPrice: 45.05 })])).items[0].unitPrice).toBe(45.05);
    await sale(booker, [line('MID', { unitPrice: 81 })], 400); // DP 81.09
    await sale(booker, [line('MID', { unitPrice: 81.09 })]);
    await setMode('HIGHEST_TP');
    await sale(booker, [line('LOW', { unitPrice: 90 })], 400); // product DP 90.10
    await sale(booker, [line('LOW', { unitPrice: 90.1 })]);
  });

  it('a pending order price edit follows the same floor: batch CP when Batch Wise, product CP otherwise', async () => {
    await setMode('BATCH_WISE');
    const order = await sale(booker, [line('LOW', { unitPrice: 50 })]);
    expect(order.status).toBe('PENDING');
    const edit = (unitPrice: number, status: number) => call('patch', A, `sales/orders/${order.id}/prices`, { branchId, lines: [{ index: 0, unitPrice }] }, status);
    await edit(42, 400);
    await edit(43, 200);
    await setMode('HIGHEST_TP');
    await edit(60, 400); // product CP 85
    await edit(85, 200);
  });

  it('Process Orders price edit by a non-admin is held to DP: batch DP when Batch Wise, product DP otherwise', async () => {
    await setMode('BATCH_WISE');
    const order = await sale(booker, [line('LOW', { unitPrice: 50 })]);
    const edit = (unitPrice: number, status: number) => call('patch', processor, `sales/orders/${order.id}/prices`, { branchId, lines: [{ index: 0, unitPrice }] }, status);
    await edit(45, 400); // batch DP 45.05
    await edit(45.05, 200);
    await setMode('HIGHEST_TP');
    await edit(80, 400); // product DP 90.10
    await edit(90.1, 200);
  });

  it('a multi-batch invoice prices every batch at its own TP and the total is the sum of the lines', async () => {
    await setMode('BATCH_WISE');
    const s = await sale(A, [line('LOW', { quantity: 3, manualAllocations: [{ batchId: batch.LOW, quantity: 3 }] }), line('MID', { quantity: 2, manualAllocations: [{ batchId: batch.MID, quantity: 2 }] }), line('TOP', { quantity: 4, manualAllocations: [{ batchId: batch.TOP, quantity: 4 }] })]);
    expect(s.items.map((i: any) => i.unitPrice)).toEqual([50, 90, 100]);
    expect(s.items.map((i: any) => i.lineTotal)).toEqual([150, 180, 400]);
    expect(s.grandTotal).toBe(730);
  });

  it('a mode switch never changes invoices already made', async () => {
    const before = (await call('get', A, `sales?branchId=${branchId}&limit=100`, undefined, 200)) as any;
    const snapshot = rows(before).map((s: any) => [s.id, s.grandTotal]);
    await setMode('HIGHEST_TP');
    await setMode('BATCH_WISE');
    const after = rows((await call('get', A, `sales?branchId=${branchId}&limit=100`, undefined, 200)) as any).map((s: any) => [s.id, s.grandTotal]);
    expect(after).toEqual(snapshot);
  });

  it('SSR: Rate (TP) is the highest in-stock TP, batch rows show their own, closing stock follows the mode', async () => {
    const ssr = async () => {
      const r = await call('get', A, `reports/ssr?view=product&branchId=${branchId}&from=${day}&to=${day}`, undefined, 200);
      const row = r.rows.find((x: any) => x.label === 'Denacort');
      return { row, byLabel: Object.fromEntries((row.batches ?? []).map((b: any) => [b.label, b])) as Record<string, any> };
    };
    await setMode('BATCH_WISE');
    let { row, byLabel } = await ssr();
    expect(row.rate).toBe(100);
    expect([byLabel.LOW.rate, byLabel.MID.rate, byLabel.TOP.rate]).toEqual([50, 90, 100]);
    for (const n of NAMES) expect(byLabel[n].closingValue).toBeCloseTo(byLabel[n].closingQty * byLabel[n].rate, 2);
    expect(row.closingValue).toBeCloseTo(NAMES.reduce((s, n) => s + byLabel[n].closingValue, 0), 2);

    await setMode('HIGHEST_TP');
    ({ row, byLabel } = await ssr());
    expect(row.rate).toBe(100);
    expect(row.closingValue).toBeCloseTo(row.closingQty * 100, 2);
    expect([byLabel.LOW.rate, byLabel.MID.rate, byLabel.TOP.rate]).toEqual([50, 90, 100]); // a batch always shows its own TP
  });

  it('Profit & Loss equals the Balance Sheet net income after sales under both modes', async () => {
    for (const mode of ['BATCH_WISE', 'HIGHEST_TP'] as const) {
      await setMode(mode);
      await sale(A, [line('MID', { unitPrice: 91.37, discountPercent: 3.5 })], 201, { paymentStatus: 'PAID' });
      const pl = await call('get', A, `reports/profit-statement?from=2020-01-01&to=${day}&branchId=${branchId}`, undefined, 200);
      const bs = await call('get', A, `accounting/reports/balance-sheet?branchId=${branchId}&asOfDate=${day}`, undefined, 200);
      expect(r2(pl.netProfit - bs.netIncome)).toBe(0);
    }
  });
});
