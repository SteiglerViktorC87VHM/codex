const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { chromium, request } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const { Client } = require('../../../Backend/node_modules/pg');

const local = ['127.0.0.1', 'localhost'];
const apiUrl = new URL(process.env.SMOKE_API_URL);
const webUrl = new URL(process.env.SMOKE_WEB_URL);
assert.equal(process.env.SMOKE_SYNTHETIC_DB, 'yes');
assert.ok(local.includes(apiUrl.hostname) && local.includes(webUrl.hostname));
assert.ok(local.includes(process.env.DATABASE_HOST));
assert.match(process.env.DATABASE_NAME ?? '', /^codex_phase[0-9]+_browser$/);

async function seed(api, db) {
  const name = `Catalog-${randomUUID()}`;
  const email = `${name}@example.test`;
  const password = randomUUID();
  assert.equal((await api.post('/user', { data: { email, password, role: 'store_owner' } })).status(), 201);
  const login = await api.post('/auth/login', { data: { email, password } });
  assert.equal(login.status(), 201);
  const { access_token: token } = await login.json();
  const headers = { Authorization: 'Bearer ' + token };
  const creation = await api.post('/store', { headers, data: { name } });
  assert.equal(creation.status(), 201);
  const store = await creation.json();
  const product = await api.post(`/product/store/${store.id}`, {
    headers, data: { name: 'Selected catalog product', categoryName: 'Synthetic category', stock: 5, price: 2500 },
  });
  assert.equal(product.status(), 201);
  const { id, categoryId } = await product.json();
  await db.query(`
    INSERT INTO products (name, price, stock, description, specifications, "storeId", "categoryId")
    SELECT 'Additional product ' || item, 4200, 4, repeat(md5(item::text), 64),
           jsonb_build_object('size', 'fixture'), $1, $2
    FROM generate_series(1,499) AS item
  `, [store.id, categoryId]);
  const home = await api.post('/page', {
    headers, data: { storeId: store.id, title: 'Catalog with products', slug: 'home', isHome: true },
  });
  const featured = await api.post('/page', {
    headers, data: { storeId: store.id, title: 'No product grid', slug: 'without-products' },
  });
  assert.equal(home.status(), 201);
  assert.equal(featured.status(), 201);
  const homeId = (await home.json()).id;
  const featuredId = (await featured.json()).id;
  const builder = await api.put(`/component/store/${store.id}/builder`, {
    headers, data: { config: {}, pages: [
      { id: homeId, title: 'Catalog with products', slug: 'home', components: [
        { type: 'TEXT', config: { content: { text: 'Storefront fixture' }, styles: {} } },
        { type: 'PRODUCT_GRID', config: { content: { title: 'Featured products', productIds: [id] }, styles: {} } },
        { type: 'EMPTY_BOX', config: { styles: {}, content: {}, children: [
          { id: randomUUID(), type: 'PRODUCT_GRID', styles: {}, content: { title: 'Nested featured products', productIds: [id] } },
        ] } },
        { type: 'BUTTON', config: { styles: {}, content: { text: 'Open text-only page', targetPageId: featuredId } } },
      ] },
      { id: featuredId, title: 'No product grid', slug: 'without-products', components: [
        { type: 'TEXT', config: { content: { text: 'Storefront without grid' }, styles: {} } },
      ] },
    ] },
  });
  assert.equal(builder.status(), 200);
  return { slug: store.slug, storeId: store.id, productId: id };
}

async function run() {
  const api = await request.newContext({ baseURL: apiUrl.href });
  const db = new Client({
    host: process.env.DATABASE_HOST, port: Number(process.env.DATABASE_PORT), user: process.env.DATABASE_USER,
    password: process.env.DATABASE_PASS, database: process.env.DATABASE_NAME,
  });
  await db.connect();
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
  });
  try {
    const { slug, storeId, productId } = await seed(api, db);
    const storefront = new URL(`/shop/${slug}`, webUrl).href;
    for (const mobile of [false, true]) {
      const rounds = Number(process.env.SMOKE_STOREFRONT_ROUNDS ?? 2);
      assert.ok(Number.isInteger(rounds) && rounds >= 1 && rounds <= 10);
      for (let round = 0; round < rounds; round++) {
        const context = await browser.newContext({
          viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
          isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce',
        });
        try {
          const page = await context.newPage();
          const cdp = await context.newCDPSession(page);
          await cdp.send('Performance.enable');
          if (mobile) {
            await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
            await cdp.send('Network.emulateNetworkConditions', {
              offline: false, latency: 60, downloadThroughput: 200_000, uploadThroughput: 95_000,
            });
          }
          await page.addInitScript(() => {
            window.metrics = { lcpMs: 0, cls: 0, longTasks: [], events: [] };
            for (const type of ['largest-contentful-paint', 'layout-shift', 'longtask', 'event']) {
              new PerformanceObserver(list => {
                for (const entry of list.getEntries()) {
                  if (type === 'largest-contentful-paint') window.metrics.lcpMs = entry.startTime;
                  if (type === 'layout-shift' && !entry.hadRecentInput) window.metrics.cls += entry.value;
                  if (type === 'longtask') window.metrics.longTasks.push(entry.duration);
                  if (type === 'event' && entry.interactionId) window.metrics.events.push(entry.duration);
                }
              }).observe({ type, buffered: true, ...(type === 'event' && { durationThreshold: 16 }) });
            }
          });
          const samples = [];
          for (const warm of [false, true]) {
            const responseWait = new Set();
            const apiBodies = [];
            const record = response => {
              const url = new URL(response.url());
              if (url.origin !== apiUrl.origin || response.request().method() === 'OPTIONS') return;
              const finished = response.body().then(body => {
                apiBodies.push({ path: url.pathname.replace(slug, ':slug').replace(storeId, ':id'), bytes: body.length });
              }, () => {});
              responseWait.add(finished);
              void finished.finally(() => responseWait.delete(finished));
            };
            page.on('response', record);
            const started = performance.now();
            await page.goto(storefront);
            const products = page.getByRole('heading', { name: 'Selected catalog product', exact: true });
            await products.nth(1).waitFor();
            const cardsMs = Math.round(performance.now() - started);
            await Promise.all(responseWait);
            page.off('response', record);
            const cart = page.getByRole('button', { name: 'Kosárba', exact: true }).first();
            const clickStarted = performance.now();
            await cart.click();
            const drawer = page.getByRole('dialog');
            await drawer.waitFor();
            const interactionMs = Math.round(performance.now() - clickStarted);
            await page.keyboard.press('Escape');
            await drawer.waitFor({ state: 'hidden' });
            await cdp.send('HeapProfiler.collectGarbage');
            const heap = await cdp.send('Runtime.getHeapUsage');
            const dom = await cdp.send('Memory.getDOMCounters');
            const { metrics } = await cdp.send('Performance.getMetrics');
            const sample = await page.evaluate(() => {
              const resources = performance.getEntriesByType('resource');
              const js = resources.filter(r => /\/_next\/static\/.*\.js(?:\?|$)/.test(r.name));
              return {
                ...window.metrics, tbtMs: window.metrics.longTasks.reduce((sum, ms) => sum + Math.max(0, ms - 50), 0),
                resources: resources.length, jsRequests: js.length, jsBytes: js.reduce((sum, r) => sum + r.transferSize, 0),
                resourceTransferBytes: resources.reduce((sum, r) => sum + r.transferSize, 0),
              };
            });
            assert.equal(await products.count(), 2);
            if (process.env.SMOKE_EXPECT_CARD_PROJECTION === 'yes') {
              assert.equal(apiBodies.filter(value => value.path === '/store/:id/catalog-cards').length, 1);
              assert.ok(apiBodies.find(value => value.path === '/store/by-slug/:slug').bytes < 3000);
            }
            await page.getByRole('button', { name: 'Open text-only page' }).click();
            await page.getByText('Storefront without grid', { exact: true }).waitFor();
            if (process.env.SMOKE_EXPECT_CARD_PROJECTION === 'yes') {
              assert.equal(await page.evaluate(() => performance.getEntriesByType('resource')
                .filter(row => row.name.includes('/catalog-cards')).length), 1);
            }
            await page.goto(new URL(`/shop/${slug}/product/${productId}`, webUrl).href);
            await page.getByRole('heading', { name: 'Selected catalog product' }).waitFor();
            samples.push({ warm, cardsMs, interactionMs, ...sample, apiBodies, heapBytes: heap.usedSize,
              nodes: dom.nodes, listeners: dom.jsEventListeners,
              scriptMs: Math.round(1000 * (metrics.find(metric => metric.name === 'ScriptDuration')?.value ?? 0)),
            });
          }
          console.log(JSON.stringify({ mobile, round, samples }));
        } finally { await context.close(); }
      }
    }
  } finally { await browser.close(); await db.end(); await api.dispose(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
