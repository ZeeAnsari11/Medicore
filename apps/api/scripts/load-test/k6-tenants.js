/**
 * Load test: many tenants using the app at the same time (read-heavy, like a normal working day).
 * Run it against a STAGING copy of the API and database, never production.
 *
 *   k6 run -e API=https://staging.example.com/api -e USERS_FILE=users.json scripts/load-test/k6-tenants.js
 *
 * users.json: [{ "username": "...", "password": "..." }, ...] with one or more users per tenant (50 tenants: 50+ users).
 * Sign-in is limited per IP, and every simulated user comes from one machine: start the staging API with
 * RATE_LIMIT_AUTH_PER_MINUTE=1000 or the setup logins will get 429.
 * Each virtual user signs in once, then loops over the screens people open all day. Pass/fail thresholds below.
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { SharedArray } from 'k6/data';

const users = new SharedArray('users', () => JSON.parse(open(__ENV.USERS_FILE || './users.json')));
const API = __ENV.API || 'http://localhost:4000/api';

export const options = {
  scenarios: {
    workday: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '1m', target: 50 }, // ramp up to 50 users
        { duration: '5m', target: 150 }, // 150 users working at once
        { duration: '1m', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'], // under 1% errors (429 from the rate limit counts as a failure on purpose)
    http_req_duration: ['p(95)<1500'], // 95% of requests under 1.5 s
  },
};

const screens = ['/sales?page=1', '/purchases', '/products', '/customers', '/vendors', '/reports/dashboard-summary'];

export function setup() {
  // Sign each user in once; the tokens are handed to every virtual user.
  return users.map((u) => {
    const res = http.post(`${API}/auth/login`, JSON.stringify({ username: u.username, password: u.password }), {
      headers: { 'Content-Type': 'application/json' },
    });
    return { token: res.status < 300 ? res.json('accessToken') : null, status: res.status };
  });
}

export default function (tokens) {
  // A failed sign-in must stop the test: skipping it would "finish" thousands of empty iterations and look like a pass.
  if (tokens.every((x) => !x.token)) throw new Error(`No user could sign in (status ${tokens[0]?.status}); check users.json`);
  const t = tokens.filter((x) => x.token)[(__VU - 1) % tokens.filter((x) => x.token).length];
  const headers = { Authorization: `Bearer ${t.token}` };
  for (const path of screens) {
    const res = http.get(`${API}${path}`, { headers });
    check(res, { [`${path} ok`]: (r) => r.status === 200 });
    sleep(1 + Math.random() * 2); // people read the screen before the next click
  }
}
