const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium, request } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');

const apiUrl = new URL(process.env.SMOKE_API_URL);
const webUrl = new URL(process.env.SMOKE_WEB_URL);
const origins = [apiUrl.origin, webUrl.origin];
assert.equal(process.env.SMOKE_SYNTHETIC_DB, 'yes');
for (const url of [apiUrl, webUrl]) {
  assert.equal(url.protocol, 'http:');
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
}
const rounds = Number(process.env.SMOKE_SESSION_ROUNDS ?? 20);
assert.ok(Number.isInteger(rounds) && rounds >= 2 && rounds <= 30);
const dwellMs = Number(process.env.SMOKE_SESSION_DWELL_MS ?? 0);
assert.ok(Number.isInteger(dwellMs) && dwellMs >= 0 && dwellMs <= 30000);

async function login(api, email, password) {
  const response = await api.post('/auth/login', { data: { email, password } });
  assert.equal(response.status(), 201);
  return (await response.json()).access_token;
}

async function newAccount(api, role) {
  const email = `phase27-${role}-${randomUUID()}@example.test`;
  const password = randomUUID();
  const response = await api.post('/user', { data: { email, password, role } });
  assert.equal(response.status(), 201);
  return login(api, email, password);
}

async function profile(browser, { role, token, pages, useBack }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  try {
    await context.route('**/*', route => origins.includes(new URL(route.request().url()).origin)
      ? route.continue() : route.abort());
    await context.addInitScript(value => {
      localStorage.setItem('token', value);
      window.sessionProfile = { documentId: crypto.randomUUID(), longTasks: 0, maxTaskMs: 0 };
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          window.sessionProfile.longTasks++;
          window.sessionProfile.maxTaskMs = Math.max(window.sessionProfile.maxTaskMs, entry.duration);
        }
      }).observe({ type: 'longtask', buffered: true });
    }, token);
    const page = await context.newPage();
    const pending = new Set();
    const errors = [];
    page.on('request', request => pending.add(request));
    page.on('requestfinished', request => pending.delete(request));
    page.on('requestfailed', request => pending.delete(request));
    page.on('pageerror', error => errors.push(error.name));
    const cdp = await context.newCDPSession(page);
    const started = performance.now();
    const samples = [];
    await page.goto(new URL(pages[0], webUrl).href);
    const documentId = await page.evaluate(() => window.sessionProfile.documentId);
    for (let round = 0; round < rounds; round++) {
      const clickStarted = performance.now();
      await page.locator(`a[href="${pages[1]}"]`).first().click();
      await page.waitForURL(new URL(pages[1], webUrl).href);
      if (useBack) await page.goBack();
      else await page.locator(`a[href="${pages[0]}"]`).first().click();
      await page.waitForURL(new URL(pages[0], webUrl).href);
      await page.waitForLoadState('networkidle');
      const elapsedMs = performance.now()-clickStarted;
      if (dwellMs) await delay(dwellMs);
      const metrics = await page.evaluate(() => window.sessionProfile);
      assert.equal(metrics.documentId, documentId, 'Both route changes must retain the document');
      await cdp.send('HeapProfiler.collectGarbage');
      const heap = await cdp.send('Runtime.getHeapUsage');
      const dom = await cdp.send('Memory.getDOMCounters');
      samples.push({ round:round+1, elapsedMs, heapBytes:heap.usedSize, heapTotalBytes:heap.totalSize,
        nodes:dom.nodes, listeners:dom.jsEventListeners, documents:dom.documents,
        pendingRequests:pending.size, longTasks:metrics.longTasks, maxTaskMs:metrics.maxTaskMs });
    }
    assert.deepEqual(errors, []);
    return { role, dwellMs, seconds:(performance.now()-started)/1000, samples };
  } finally { await context.close(); }
}

async function run() {
  const api = await request.newContext({ baseURL: apiUrl.href });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    assert.ok(process.env.SMOKE_ADMIN_PASSWORD, 'A synthetic admin password is required');
    const owner = await newAccount(api, 'store_owner');
    const buyer = await newAccount(api, 'user');
    const admin = await login(api, process.env.SMOKE_ADMIN_EMAIL || 'admin@platform.hu', process.env.SMOKE_ADMIN_PASSWORD);
    const shop = await api.post('/store', { headers: { Authorization: `Bearer ${owner}` },
      data: { name: `Session profile ${randomUUID()}` } });
    assert.equal(shop.status(), 201);
    const root = `/stores/${(await shop.json()).id}`;
    const cases = [
      { role:'owner', token:owner, pages:[`${root}/products`,`${root}/orders`] },
      { role:'admin', token:admin, pages:['/admin/products','/admin/categories'] },
      { role:'buyer', token:buyer, pages:['/customer/dashboard','/customer/profile'], useBack:true },
    ];
    for (const entry of cases) console.log(JSON.stringify(await profile(browser, entry)));
  } finally {
    await browser.close();
    await api.dispose();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
