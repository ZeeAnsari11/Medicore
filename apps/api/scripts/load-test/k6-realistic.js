/**
 * Realistic load test: many tenants, each with its own data, reading AND writing at the same time.
 * Run it against a STAGING (or throw-away) API and database, never production.
 *
 *   k6 run -e API=http://localhost:4100/api -e PLATFORM_USER=... -e PLATFORM_PASS=... scripts/load-test/k6-realistic.js
 *
 * Needs a platform admin (PLATFORM_ADMIN_USERNAME / PLATFORM_ADMIN_PASSWORD on the API). Setup creates TENANTS tenants
 * (default 50), each with a branch, vendor, products, stock, customers and HISTORY_SALES past sales, all through the
 * API so the ledger, stock and balances are real. Then every virtual user works for one tenant: mostly reading the
 * main screens, some creating sales and customers, like a normal working day.
 *
 * Start the API with RATE_LIMIT_AUTH_PER_MINUTE=100000 (setup signs in many users from one IP); leave the tenant
 * limit at its default so the production limit is tested too.
 */
import http from 'k6/http';
import { check, sleep, fail } from 'k6';
import { Counter } from 'k6/metrics';

const API = __ENV.API || 'http://localhost:4100/api';
const TENANTS = parseInt(__ENV.TENANTS || '50', 10);
const PRODUCTS = parseInt(__ENV.PRODUCTS || '15', 10);
const CUSTOMERS = parseInt(__ENV.CUSTOMERS || '30', 10);
const HISTORY_SALES = parseInt(__ENV.HISTORY_SALES || '100', 10);
const PEAK_VUS = parseInt(__ENV.PEAK_VUS || '150', 10);
const RAMP = __ENV.RAMP || '1m';
const HOLD = __ENV.HOLD || '5m';
const RUN = __ENV.RUN_ID || String(Date.now()).slice(-6);

const writeErrors = new Counter('write_errors');

export const options = {
  setupTimeout: '45m',
  scenarios: {
    workday: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: RAMP, target: Math.round(PEAK_VUS / 3) },
        { duration: HOLD, target: PEAK_VUS },
        { duration: RAMP, target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{kind:read}': ['p(95)<1500'],
    'http_req_duration{kind:write}': ['p(95)<3000'],
    write_errors: ['count<20'],
  },
};

const json = { 'Content-Type': 'application/json' };
const auth = (token) => ({ headers: { ...json, Authorization: `Bearer ${token}` } });
const post = (path, body, token, tags) =>
  http.post(`${API}${path}`, JSON.stringify(body), { ...auth(token), tags: tags || {} });

function login(username, password) {
  const r = http.post(`${API}/auth/login`, JSON.stringify({ username, password }), { headers: json });
  if (r.status >= 300) fail(`login ${username} failed: ${r.status} ${r.body}`);
  return r.json('accessToken');
}

const today = () => new Date().toISOString();
const farFuture = () => new Date(Date.now() + 3 * 365 * 24 * 3600 * 1000).toISOString();

function must(res, what) {
  if (res.status >= 300) fail(`${what}: ${res.status} ${String(res.body).slice(0, 300)}`);
  return res.json();
}

function saleBody(t, paid) {
  const n = 1 + Math.floor(Math.random() * 3);
  const items = [];
  for (let i = 0; i < n; i++) {
    items.push({ productId: t.productIds[Math.floor(Math.random() * t.productIds.length)], quantity: 1 + Math.floor(Math.random() * 4) });
  }
  const customerId = t.customerIds[Math.floor(Math.random() * t.customerIds.length)];
  return paid
    ? { branchId: t.branchId, customerId, paymentMethod: 'CASH', paymentStatus: 'PAID', items }
    : { branchId: t.branchId, customerId, paymentMethod: 'CREDIT', paymentStatus: 'UNPAID', items };
}

export function setup() {
  const platform = login(__ENV.PLATFORM_USER, __ENV.PLATFORM_PASS);

  // 1. Tenants and their admins.
  const tenants = [];
  for (let i = 1; i <= TENANTS; i++) {
    const username = `lt${RUN}x${i}`;
    const c = must(
      post('/platform/tenants', { tenantName: `Load Test ${RUN} ${i}`, adminFullName: `Admin ${i}`, adminUsername: username }, platform),
      `create tenant ${i}`,
    );
    tenants.push({ i, token: login(username, c.temporaryPassword) });
  }

  // 2. Each tenant's master data (sequential per tenant, a few tenants at a time is plenty for setup).
  for (const t of tenants) {
    const tok = t.token;
    t.branchId = must(post('/branches', { name: 'Main', code: 'MAIN', isMain: true }, tok), 'branch').id;
    const mfr = must(post('/manufacturers', { name: `Mfr ${t.i}`, branchId: t.branchId }, tok), 'manufacturer');
    const vendor = must(post('/vendors', { company: `Vendor ${t.i}`, branchId: t.branchId }, tok), 'vendor');
    t.productIds = [];
    for (let p = 1; p <= PRODUCTS; p++) {
      const prod = must(
        post('/products', { name: `Product ${p}`, genericName: `Generic ${p}`, manufacturerId: mfr.id, unit: 'Tablet', packing: "10's", tp: 100 + p, cp: 85 + p, branchId: t.branchId }, tok),
        'product',
      );
      t.productIds.push(prod.id);
      must(post('/vendor-products', { vendorId: vendor.id, productId: prod.id }, tok), 'vendor link');
    }
    // Plenty of stock so sales never run out during the test.
    must(
      post('/purchases', {
        branchId: t.branchId,
        vendorId: vendor.id,
        paymentStatus: 'UNPAID',
        items: t.productIds.map((id, k) => ({ productId: id, batchNumber: `B${k}`, expiryDate: farFuture(), quantity: 1000000, purchasePrice: 90, sellingPrice: 110 })),
      }, tok),
      'purchase',
    );
    t.customerIds = [];
    for (let c = 1; c <= CUSTOMERS; c++) {
      t.customerIds.push(
        must(post('/customers', { name: `Customer ${c}`, address: `Street ${c}`, territory: `Territory ${c % 5}`, city: `City ${c % 3}`, branchId: t.branchId }, tok), 'customer').id,
      );
    }
  }

  // 3. History: sales per tenant, one round at a time across all tenants in parallel.
  for (let round = 0; round < HISTORY_SALES; round++) {
    const reqs = tenants.map((t) => ['POST', `${API}/sales`, JSON.stringify(saleBody(t, round % 2 === 0)), auth(t.token)]);
    const res = http.batch(reqs);
    res.forEach((r, k) => {
      if (r.status >= 300) fail(`history sale (tenant ${k + 1}, round ${round}): ${r.status} ${String(r.body).slice(0, 300)}`);
    });
  }
  return tenants.map((t) => ({ token: t.token, branchId: t.branchId, productIds: t.productIds, customerIds: t.customerIds }));
}

const reads = ['/sales?page=1', '/purchases', '/products', '/customers', '/vendors', '/reports/dashboard-summary', '/customers?asOf=2025-01-01'];

export default function (tenants) {
  const t = tenants[(__VU - 1) % tenants.length];
  const roll = Math.random();
  if (roll < 0.6) {
    const path = reads[Math.floor(Math.random() * reads.length)];
    const r = http.get(`${API}${path}`, { ...auth(t.token), tags: { kind: 'read' } });
    check(r, { 'read ok': (x) => x.status === 200 });
  } else if (roll < 0.9) {
    const r = post('/sales', saleBody(t, Math.random() < 0.5), t.token, { kind: 'write' });
    if (!check(r, { 'sale created': (x) => x.status < 300 })) writeErrors.add(1);
  } else {
    const r = post('/customers', { name: `New ${__VU}-${__ITER}`, address: 'Road 1', territory: 'Territory 1', city: 'City 1', branchId: t.branchId }, t.token, { kind: 'write' });
    if (!check(r, { 'customer created': (x) => x.status < 300 })) writeErrors.add(1);
  }
  sleep(1 + Math.random() * 2);
}
