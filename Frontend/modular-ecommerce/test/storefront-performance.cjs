const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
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
  return { slug: store.slug, storeId: store.id, productId: id, homeId, token };
}

async function profileManagement(browser, fixture, api, db) {
  const { storeId, token, slug, productId, homeId } = fixture;
  const current = process.env.SMOKE_EXPECT_PRODUCT_OPTIONS === 'yes';
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    await page.addInitScript(value => localStorage.setItem('token', value), token);
    const route = path => new URL(path, webUrl).href;
    const couponsPath = `/stores/${storeId}/coupons`;
    const legacy = `/product/store/${storeId}`;
    const calls = [];
    page.on('response', response => {
      if (new URL(response.url()).origin === apiUrl.origin && response.request().method() === 'GET') calls.push(response);
    });
    await page.goto(route(couponsPath));
    const scope = page.locator('select').filter({ has: page.locator('option[value="SPECIFIC_PRODUCTS"]') });
    await scope.waitFor();
    if (!current && !calls.some(response => new URL(response.url()).pathname === legacy)) {
      await page.waitForResponse(response => new URL(response.url()).pathname === legacy);
    }
    const listCall = calls.find(response => new URL(response.url()).pathname === legacy);
    const initialBytes = listCall ? (await listCall.body()).length : 0;
    if (current) assert.equal(initialBytes, 0);
    const productResponse = current ? page.waitForResponse(response =>
      new URL(response.url()).pathname === `${legacy}/options`) : null;
    await scope.selectOption('SPECIFIC_PRODUCTS');
    let firstPageBytes = initialBytes;
    if (current) {
      const firstPage = await productResponse;
      assert.equal(firstPage.status(), 200);
      firstPageBytes = (await firstPage.body()).length;
      await page.getByRole('checkbox', { name: 'Additional product 1', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Következő', exact: true }).click();
      await page.getByText('2. oldal', { exact: true }).waitFor();
      await page.getByRole('searchbox', { name: 'Termék keresése' }).fill('Selected catalog');
    }
    const selection = page.getByRole('checkbox', { name: 'Selected catalog product' });
    await selection.check();
    await page.getByText(/1 kiválasztva/).waitFor();
    if (current) {
      await page.getByRole('searchbox', { name: 'Termék keresése' }).fill('missing fixture');
      await page.getByText('Nincs találat.', { exact: true }).waitFor();
      await page.getByText(/1 kiválasztva/).waitFor();
      await page.getByRole('searchbox', { name: 'Termék keresése' }).fill('Selected catalog');
      await selection.waitFor();
      assert.equal(await selection.isChecked(), true);
    }
    await page.goto(route(`/stores/${storeId}`));
    await page.getByRole('heading', { name: /Bolt Analitika/ }).waitFor();
    await page.locator('.recharts-wrapper').nth(1).waitFor();
    const profileRequest = page.waitForResponse(response => /^\/user\/[\da-f-]{36}$/.test(new URL(response.url()).pathname));
    const purchasedRequest = page.waitForResponse(response => new URL(response.url()).pathname === '/user/purchased-stores');
    await page.goto(route('/settings'));
    const [profile, purchased] = await Promise.all([profileRequest, purchasedRequest]);
    assert.ok(profile.ok() && purchased.ok());
    const settingsStartGapMs = Math.round(purchased.request().timing().startTime - profile.request().timing().startTime);
    const savedSettings = page.waitForResponse(response => new URL(response.url()).pathname === '/user/preferences'
      && response.request().method() === 'PATCH');
    await page.getByRole('button', { name: 'Változások Mentése' }).click();
    assert.ok((await savedSettings).ok());
    await page.getByText(/Beállítások sikeresen mentve!/).waitFor();
    if (process.env.SMOKE_ADMIN_PASSWORD) {
      const adminApi = await request.newContext({ baseURL: apiUrl.href });
      try {
        const login = await adminApi.post('/auth/login', {
          data: { email: 'admin@platform.hu', password: process.env.SMOKE_ADMIN_PASSWORD },
        });
        assert.equal(login.status(), 201);
        const admin = (await login.json()).access_token;
        const adminPage = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
        try {
          await adminPage.addInitScript(value => localStorage.setItem('token', value), admin);
          await adminPage.goto(route('/admin'));
          await adminPage.getByRole('heading', { name: 'Platform Áttekintés' }).waitFor();
          await adminPage.locator('.recharts-wrapper').waitFor();
          if (current) {
            await adminPage.goto(route(`/admin/coupons?storeId=${encodeURIComponent(storeId)}`));
            const adminScope = adminPage.locator('select').filter({ has: adminPage.locator('option[value="SPECIFIC_PRODUCTS"]') });
            await adminScope.selectOption('SPECIFIC_PRODUCTS');
            await adminPage.getByRole('searchbox', { name: 'Termék keresése' }).fill('Selected catalog');
            await adminPage.getByRole('checkbox', { name: 'Selected catalog product' }).check();
            await adminPage.getByText(/1 kiválasztva/).waitFor();
          }
        } finally { await adminPage.close(); }
      } finally { await adminApi.dispose(); }
    }
    const axe = {};
    if (process.env.SMOKE_AXE === 'yes') {
      await page.goto(route(couponsPath));
      await scope.selectOption('SPECIFIC_PRODUCTS');
      if (current) await page.getByRole('checkbox', { name: 'Additional product 1', exact: true }).waitFor();
      const axeRules = async () => {
        if (!await page.evaluate(() => Boolean(window.axe))) {
          await page.evaluate(readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'));
        }
        return page.evaluate(async () => (await axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }))
          .violations.map(rule => ({ id: rule.id, nodes: rule.nodes.length })));
      };
      axe.coupons = await axeRules();
      await page.goto(route(`/shop/${slug}`));
      await page.getByRole('heading', { name: 'Selected catalog product' }).nth(1).waitFor();
      axe.storefront = await axeRules();
      await page.getByRole('button', { name: 'Kosárba', exact: true }).first().click();
      const drawer = page.getByRole('dialog');
      await drawer.waitFor();
      axe.cart = await axeRules();
      await drawer.getByRole('link', { name: /Tovább a pénztárhoz/ }).click();
      await page.getByRole('heading', { name: 'Pénztár', exact: true }).waitFor();
      axe.checkout = await axeRules();
      await page.goto(route(`/shop/${slug}/product/${productId}`));
      await page.getByRole('heading', { name: 'Selected catalog product' }).waitFor();
      axe.product = await axeRules();
      await page.goto(route(`/stores/${storeId}/builder`));
      await page.getByRole('region', { name: 'Szerkesztővászon' }).getByText('Storefront fixture').waitFor();
      axe.builder = await axeRules();
    }
    let wideGrid;
    if (current && process.env.SMOKE_CHECK_WIDE_GRID === 'yes') {
      const { rows } = await db.query(
        'SELECT id FROM products WHERE "storeId" = $1 ORDER BY name, id LIMIT 101', [storeId],
      );
      assert.equal(rows.length, 101);
      const saved = await api.put(`/component/store/${storeId}/builder`, {
        headers: { Authorization: 'Bearer ' + token },
        data: { config: {}, pages: [
          { id: homeId, title: 'Catalog with products', slug: 'home', components: [
            { type: 'PRODUCT_GRID', config: { content: { title: 'Wide product grid', productIds: rows.map(row => row.id) } } },
          ] },
        ] },
      });
      assert.ok(saved.ok());
      const cardPath = `/store/${storeId}/catalog-cards`;
      const batches = [];
      const collectBatch = request => {
        if (new URL(request.url()).pathname === cardPath && request.method() === 'POST') {
          batches.push(request.postDataJSON().ids.length);
        }
      };
      page.on('request', collectBatch);
      await page.goto(route(`/shop/${slug}`));
      const products = page.getByRole('heading', { level: 4 });
      await products.nth(100).waitFor();
      page.off('request', collectBatch);
      assert.equal(await products.count(), 101);
      assert.deepEqual(batches, [100, 1]);
      wideGrid = { cards: await products.count(), batches };
    }
    console.log(JSON.stringify({ initialBytes, firstPageBytes, settingsStartGapMs, axe, wideGrid }));
  } finally { await context.close(); }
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
    const fixture = await seed(api, db);
    if (process.env.SMOKE_MANAGEMENT_PROFILE === 'yes') {
      await profileManagement(browser, fixture, api, db);
      return;
    }
    const { slug, storeId, productId } = fixture;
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
