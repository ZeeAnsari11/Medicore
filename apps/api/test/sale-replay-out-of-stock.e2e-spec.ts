import { auth, bootstrap, TenantCtx, TestEnv } from './helpers/bootstrap';
import { CUSTOMER_LOCATION } from './helpers/customer';

/** An order booked offline keeps its in-stock lines when another line ran out meanwhile; online bookings stay strict. */
let env: TestEnv;
const api = () => env.api();
const EXPIRY = new Date(Date.now() + 200 * 86400_000).toISOString();

async function call(method: 'post' | 'get', t: { token: string; branchId?: string }, path: string, body?: object, status = 201, extra: Record<string, string> = {}) {
  const res = await (api() as any)[method](`/api/${path}`).set({ ...auth(t), ...extra }).send(body);
  if (res.status !== status) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

describe('Offline order with an out-of-stock line (e2e)', () => {
  let A: TenantCtx;
  let booker: { token: string; branchId: string };
  let branchId: string;
  let customerId: string;
  let plenty: string;
  let scarce: string;
  let vendorId: string;

  beforeAll(async () => {
    env = await bootstrap();
    A = env.A;
    branchId = (await call('post', A, 'branches', { name: 'Main', code: 'MAIN' })).id;
    A.branchId = branchId;
    const mfr = (await call('post', A, 'manufacturers', { name: 'Pfizer', branchId })).id;
    vendorId = (await call('post', A, 'vendors', { company: 'Vendor', branchId })).id;
    const product = async (name: string, qty: number) => {
      const id = (await call('post', A, 'products', { name, genericName: name, manufacturerId: mfr, unit: 'Strip', tp: 100, cp: 85, rp: 100, barcode: name, branchId })).id;
      await call('post', A, 'vendor-products', { vendorId, productId: id, purchasePrice: 10 });
      await call('post', A, 'purchases', { vendorId, branchId, paymentStatus: 'UNPAID', items: [{ productId: id, batchNumber: 'B1', expiryDate: EXPIRY, quantity: qty, purchasePrice: 85, sellingPrice: 100 }] });
      return id as string;
    };
    plenty = await product('Plenty', 100);
    scarce = await product('Scarce', 5);
    customerId = (await call('post', A, 'customers', { ...CUSTOMER_LOCATION, name: 'Acme', phone: '0300', branchId })).id;
    const role = await call('post', A, 'roles', {
      name: 'Booker', allowedModules: ['sales:create', 'sales:read', 'customers:read', 'products:read', 'inventory:read', 'pending_orders:read'],
    });
    const created = await call('post', A, 'users', { username: 'booker1', fullName: 'Booker One', territory: 'North', city: 'Kasur', address: '1 Mall Road', branchId, tenantRole: 'TENANT_USER', roleId: role.id });
    const login = await (api() as any).post('/api/auth/login').send({ username: 'booker1', password: created.temporaryPassword });
    booker = { token: login.body.accessToken, branchId };
  }, 240_000);

  afterAll(async () => {
    await env?.close();
  });

  const order = (t: { token: string; branchId?: string }, status: number, extra: Record<string, string> = {}) =>
    call('post', t, 'sales', {
      branchId, customerId, paymentMethod: 'CASH', paymentStatus: 'UNPAID',
      items: [{ productId: plenty, quantity: 10 }, { productId: scarce, quantity: 5 }, { productId: plenty, quantity: 2 }],
    }, status, extra);
  const stockOf = async (id: string) => (await call('get', A, `inventory/${id}/batches?branchId=${branchId}`, undefined, 200)).map?.((b: any) => b.quantity)?.[0] ?? 0;

  it('an online booking with a short line is still refused whole', async () => {
    await order(booker, 201); // takes all 5 Scarce
    await order(booker, 400);
  });

  it('the same order booked offline is kept: the short line is marked, nothing is taken for it, the rest deduct', async () => {
    const before = await stockOf(plenty);
    const placed = await order(booker, 201, { 'X-Queued-Offline': '1' });
    expect(placed.status).toBe('PENDING');
    expect(placed.items.map((i: any) => !!i.outOfStock)).toEqual([false, true, false]);
    expect(await stockOf(plenty)).toBe(before - 12);
    const rows = await call('get', A, `sales/orders/mine?branchId=${branchId}`, undefined, 200);
    expect(rows.find((r: any) => r.id === placed.id).outOfStockCount).toBe(1);

    // Cannot be confirmed while the line is there.
    await call('post', A, 'sales/orders/confirm', { branchId, saleIds: [placed.id] }, 409);

    // Deleting it re-totals the order (10 + 2 units at 100) and lets it be confirmed.
    const after = await call('post', A, `sales/orders/${placed.id}/remove-items`, { branchId, indexes: [1] }, 200);
    expect(after.items).toHaveLength(2);
    expect(after.grandTotal).toBe(1200);
    await call('post', A, 'sales/orders/confirm', { branchId, saleIds: [placed.id] }, 200);
  });

  it('a line that is only partly short shows what is left; lowering its quantity to that clears the flag and takes the stock', async () => {
    const placed = await call('post', A, 'sales', { branchId, customerId, paymentMethod: 'CASH', paymentStatus: 'UNPAID', items: [{ productId: scarce, quantity: 5 }] }, 201, { 'X-Queued-Offline': '1' }).catch(() => null);
    expect(placed).toBeNull(); // an admin booking online is still strict (nothing left: the first tests took all 5)
    await call('post', booker, 'sales', { branchId, customerId, paymentMethod: 'CASH', paymentStatus: 'UNPAID', items: [{ productId: plenty, quantity: 1 }, { productId: scarce, quantity: 5 }] }, 201, { 'X-Queued-Offline': '1' }).then(async (order) => {
      expect(order.items[1].outOfStock).toBe(true);
      await call('post', A, 'purchases', { vendorId, branchId, paymentStatus: 'UNPAID', items: [{ productId: scarce, batchNumber: 'B2', expiryDate: EXPIRY, quantity: 3, purchasePrice: 85, sellingPrice: 100 }] });
      const seen = await call('get', A, `sales/${order.id}?branchId=${branchId}`, undefined, 200);
      expect(seen.items[1].availableQuantity).toBe(3);
      await call('post', A, `sales/orders/${order.id}/fix-quantity`, { branchId, index: 1, quantity: 4 }, 400); // only 3 left
      const fixed = await call('post', A, `sales/orders/${order.id}/fix-quantity`, { branchId, index: 1, quantity: 3 }, 200);
      expect(fixed.items[1].outOfStock).toBeFalsy();
      expect(fixed.items[1].quantity).toBe(3);
      expect(fixed.grandTotal).toBe(400);
      await call('post', A, 'sales/orders/confirm', { branchId, saleIds: [order.id] }, 200);
    });
  });
});
