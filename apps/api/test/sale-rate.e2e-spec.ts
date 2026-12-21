import { auth, bootstrap, TenantCtx, TestEnv } from './helpers/bootstrap';
import { CUSTOMER_LOCATION } from './helpers/customer';

/** The branch's sale rate: Highest TP (default) or Batch Wise, with three batches of one product at TP 50, 90 and 100. */
let env: TestEnv;
const api = () => env.api();
const EXPIRY = (days: number) => new Date(Date.now() + days * 86400_000).toISOString();
const rows = (body: any): any[] => (Array.isArray(body) ? body : body.items ?? body.data ?? body.rows ?? []);
const day = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);

async function call(method: 'post' | 'get' | 'patch', t: TenantCtx, path: string, body?: object, status = 201) {
  const res = await (api() as any)[method](`/api/${path}`).set(auth(t)).send(body);
  if (res.status !== status) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

describe('Sale rate (e2e)', () => {
  let A: TenantCtx;
  let branchId: string;
  let productId: string;
  let customerId: string;
  const batchId: Record<string, string> = {};

  const sale = (item: object, status = 201) =>
    call('post', A, 'sales', { branchId, customerId, paymentMethod: 'CASH', paymentStatus: 'UNPAID', items: [{ productId, ...item }] }, status);
  const priceOf = (s: any, i = 0) => s.items[i].unitPrice;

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
    // Received 10 at TP 50, 10 at TP 90, 12 at TP 100; the last purchase sets the product TP to 100.
    for (const [no, tp, qty, days] of [['4568uy', 50, 10, 30], ['121213', 90, 10, 60], ['125dx779', 100, 12, 90]] as const) {
      await call('post', A, 'purchases', { vendorId, branchId, paymentStatus: 'UNPAID', items: [{ productId, batchNumber: no, expiryDate: EXPIRY(days), quantity: qty, purchasePrice: tp, sellingPrice: tp }] });
    }
    const batches = rows(await call('get', A, `inventory/${productId}/batches?branchId=${branchId}`, undefined, 200));
    for (const b of batches) batchId[b.batchNumber] = b.id;
  }, 240_000);

  afterAll(async () => {
    await env?.close();
  });

  it('defaults to Highest TP Sale and prices a line with no price at the highest TP in stock', async () => {
    const s = await sale({ quantity: 1, manualAllocations: [{ batchId: batchId['4568uy'], quantity: 1 }] });
    expect(priceOf(s)).toBe(100);
    const branch = (await call('get', A, 'branches', undefined, 200)).find((b: any) => b.id === branchId);
    expect(branch.saleRateMode).toBe('HIGHEST_TP');
  });

  it('Batch Wise prices each batch at its own TP and floors it at that batch CP', async () => {
    await call('patch', A, `branches/${branchId}/sale-rate`, { mode: 'BATCH_WISE' }, 200);
    expect(priceOf(await sale({ quantity: 1, manualAllocations: [{ batchId: batchId['4568uy'], quantity: 1 }] }))).toBe(50);
    expect(priceOf(await sale({ quantity: 1, manualAllocations: [{ batchId: batchId['121213'], quantity: 1 }] }))).toBe(90);
    expect(priceOf(await sale({ quantity: 1, manualAllocations: [{ batchId: batchId['125dx779'], quantity: 1 }] }))).toBe(100);
    // Batch 4568uy costs 42.50: 40 is below its floor, 44 is fine (it would be refused at the product CP of 85).
    await sale({ quantity: 1, unitPrice: 40, manualAllocations: [{ batchId: batchId['4568uy'], quantity: 1 }] }, 400);
    expect(priceOf(await sale({ quantity: 1, unitPrice: 44, manualAllocations: [{ batchId: batchId['4568uy'], quantity: 1 }] }))).toBe(44);
  });

  it('SSR shows each batch TP, the highest TP on the product, and values closing stock per batch when Batch Wise', async () => {
    const ssr = await call('get', A, `reports/ssr?view=product&branchId=${branchId}&from=${day}&to=${day}`, undefined, 200);
    const row = ssr.rows.find((r: any) => r.label === 'Denacort');
    expect(row.rate).toBe(100);
    const byLabel = Object.fromEntries((row.batches ?? []).map((b: any) => [b.label, b]));
    expect(byLabel['4568uy'].rate).toBe(50);
    expect(byLabel['121213'].rate).toBe(90);
    expect(byLabel['125dx779'].rate).toBe(100);
    // Batch Wise: closing stock (TP) is quantity x that batch's own TP
    expect(byLabel['4568uy'].closingValue).toBeCloseTo(byLabel['4568uy'].closingQty * 50, 2);
    expect(byLabel['121213'].closingValue).toBeCloseTo(byLabel['121213'].closingQty * 90, 2);
  });

  it('back on Highest TP Sale a line with no price takes the highest TP in stock again', async () => {
    await call('patch', A, `branches/${branchId}/sale-rate`, { mode: 'HIGHEST_TP' }, 200);
    expect(priceOf(await sale({ quantity: 1, manualAllocations: [{ batchId: batchId['4568uy'], quantity: 1 }] }))).toBe(100);
  });
});
