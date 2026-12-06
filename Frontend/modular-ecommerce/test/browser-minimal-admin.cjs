const assert = require('node:assert/strict');
const { request } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const { Client } = require('../../../Backend/node_modules/pg');
const { launchBrowser } = require('./browser-engine.cjs');

const apiURL = new URL(process.env.SMOKE_API_URL);
const webURL = new URL(process.env.SMOKE_WEB_URL);
const local = ['127.0.0.1', 'localhost'];
for (const url of [apiURL, webURL]) {
  assert.equal(url.protocol, 'http:');
  assert.ok(local.includes(url.hostname));
}
assert.equal(process.env.SMOKE_SYNTHETIC_DB, 'yes');
assert.ok(local.includes(process.env.DATABASE_HOST));
assert.match(process.env.DATABASE_NAME || '', /_test$/);
assert.ok(!process.env.DATABASE_URL);

async function run() {
  const db = new Client({
    host: process.env.DATABASE_HOST, port: Number(process.env.DATABASE_PORT),
    user: process.env.DATABASE_USER, password: process.env.DATABASE_PASS, database: process.env.DATABASE_NAME,
  });
  const api = await request.newContext({ baseURL: apiURL.href });
  const browser = await launchBrowser();
  try {
    await db.connect();
    const [state] = (await db.query(`
      SELECT (SELECT count(*)::int FROM users) AS users,
        (SELECT count(*)::int FROM stores) AS stores, (SELECT count(*)::int FROM orders) AS orders,
        (SELECT count(*)::int FROM webhook_events) AS webhooks
    `)).rows;
    assert.deepEqual(state, { users: 1, stores: 0, orders: 0, webhooks: 0 }, 'Use a fresh database with only the bootstrap admin.');
    const { rows } = await db.query('SELECT role, "createdAt"::date::text AS day FROM users');
    assert.equal(rows[0].role, 'admin');
    const login = await api.post('/auth/login', { data: {
      email: process.env.SMOKE_ADMIN_EMAIL || 'admin@platform.hu', password: process.env.SMOKE_ADMIN_PASSWORD,
    } });
    assert.equal(login.status(), 201);
    const { access_token: token } = await login.json();
    const page = await browser.newPage();
    page.setDefaultTimeout(7500);
    await page.route('**/*', route => {
      const { origin } = new URL(route.request().url());
      return [apiURL.origin, webURL.origin].includes(origin) ? route.continue() : route.abort();
    });
    await page.addInitScript(value => localStorage.setItem('token', value), token);
    const analytics = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.origin === apiURL.origin && url.pathname === '/analytics/platform';
    });
    await page.goto(new URL('/admin', webURL).href);
    const result = await analytics;
    assert.equal(result.status(), 200);
    const body = await result.json();
    assert.deepEqual(body.platformGrowth, [{ date: rows[0].day, users: 1, stores: 0 }]);
    const cards = new Map(body.globalStats.map(({ label, value }) => [label, value]));
    assert.deepEqual(cards, new Map([
      ['Összes Bolt', '0 db'], ['Regisztrált Felhasználók', '1 fő'],
      ['Platform Teljes Bevétel', '0 Ft'], ['Webhook Események', '0'],
    ]));
    await page.getByRole('heading', { name: 'Platform Áttekintés' }).waitFor();
    for (const [label, value] of cards) {
      await page.getByText(label, { exact: true }).locator('..').getByRole('heading', { name: value, exact: true }).waitFor();
    }
    await page.locator('.recharts-wrapper').getByText(rows[0].day.replaceAll('-', '.'), { exact: true }).waitFor();
    console.log(JSON.stringify({ id: 'H-ADMIN-ANALYTICS.bootstrap-only', status: 'PASS' }));
  } finally {
    await Promise.all([db.end(), browser.close(), api.dispose()]);
  }
}

run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
