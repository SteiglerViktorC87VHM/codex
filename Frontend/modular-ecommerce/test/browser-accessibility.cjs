const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { chromium, request } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');

const apiUrl = new URL(process.env.SMOKE_API_URL);
const webUrl = new URL(process.env.SMOKE_WEB_URL);
const local = ['localhost', '127.0.0.1'];
assert.equal(process.env.SMOKE_SYNTHETIC_DB, 'yes');
assert.ok(local.includes(apiUrl.hostname) && local.includes(webUrl.hostname));
const axe = readFileSync(process.env.AXE_SCRIPT || require.resolve('axe-core/axe.min.js'), 'utf8');

async function audit(page, view) {
  if (!await page.evaluate(() => Boolean(window.axe))) await page.evaluate(axe);
  const violations = await page.evaluate(async () => {
    const { violations } = await window.axe.run({
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
    });
    return violations.map(rule => ({ id: rule.id, nodes: rule.nodes.map(node => node.target) }));
  });
  assert.deepEqual(violations, [], view);
}

async function run() {
  const api = await request.newContext({ baseURL: apiUrl.href });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const email = `accessibility-${randomUUID()}@example.test`;
    const password = randomUUID();
    assert.equal((await api.post('/user', { data: { email, password, role: 'store_owner' } })).status(), 201);
    const login = async (email, password) => {
      const result = await api.post('/auth/login', { data: { email, password } });
      assert.equal(result.status(), 201);
      return (await result.json()).access_token;
    };
    const token = await login(email, password);
    const headers = { Authorization: 'Bearer ' + token };
    const created = await api.post('/store', { headers, data: { name: `Accessibility ${randomUUID()}` } });
    assert.equal(created.status(), 201);
    const store = await created.json();
    const item = await api.post(`/product/store/${store.id}`, { headers, data: {
      name: 'Kontraszt próba', categoryName: 'Próba kategória', price: 1800, compareAtPrice: 2200,
      stock: 5, sku: 'FIXTURE', weight: 1.2,
    } });
    assert.equal(item.status(), 201);
    const product = await item.json();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    await context.route('**/*', route =>
      local.includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort());
    const page = await context.newPage();
    const url = path => new URL(path, webUrl).href;
    const details = url(`/shop/${store.slug}/product/${product.id}`);
    const openProduct = async () => {
      await page.goto(details);
      await page.getByRole('heading', { name: 'Kontraszt próba' }).waitFor();
    };
    await openProduct();
    await audit(page, 'Termékoldal alapértelmezett témával');
    const customTheme = await api.patch(`/store/${store.id}`, {
      headers, data: { config: { primaryColor: '#171717', backgroundColor: '#f0f0f0' } },
    });
    assert.ok(customTheme.ok());
    await openProduct();
    await audit(page, 'Termékoldal egyedi témával');
    await page.getByRole('button', { name: 'Vissza a boltba' }).press('Enter');
    await page.waitForURL(url(`/shop/${store.slug}`));

    const openCoupons = async (path, actorToken) => {
      await page.goto(url('/login'));
      await page.evaluate(value => localStorage.setItem('token', value), actorToken);
      await page.goto(url(path));
      const scope = page.getByRole('combobox', { name: 'Érvényesség (mely termékekre)' });
      await scope.selectOption('CATEGORY');
      const category = page.getByRole('combobox', { name: 'Válassz kategóriát' });
      await category.selectOption({ label: 'Próba kategória' });
      await audit(page, path);
      return scope;
    };
    const scope = await openCoupons(`/stores/${store.id}/coupons`, token);
    await scope.selectOption('SPECIFIC_PRODUCTS');
    const search = page.getByRole('searchbox', { name: 'Termék keresése' });
    const delayedQuery = url => url.origin === apiUrl.origin &&
      url.pathname.endsWith('/options') && url.searchParams.get('search') === 'Kontraszt';
    const oldResponse = Promise.withResolvers();
    const releaseResponse = Promise.withResolvers();
    const delivered = Promise.withResolvers();
    await page.route(delayedQuery, async route => {
      try {
        const response = await route.fetch();
        oldResponse.resolve();
        await releaseResponse.promise;
        // The application may already have cancelled the old request.
        await route.fulfill({ response }).catch(() => undefined);
      } catch (error) {
        oldResponse.reject(error);
      } finally {
        delivered.resolve();
      }
    });
    try {
      await search.fill('Kontraszt');
      await oldResponse.promise;
      await search.fill('Nincs ilyen termék');
      await page.getByText('Nincs találat.', { exact: true }).waitFor();
      releaseResponse.resolve();
      await delivered.promise;
      assert.equal(await page.getByRole('checkbox', { name: product.name }).count(), 0);
    } finally {
      releaseResponse.resolve();
      await page.unroute(delayedQuery);
    }
    await search.clear();
    await page.getByRole('checkbox', { name: product.name }).check();
    await page.getByRole('textbox', { name: 'Kuponkód' }).fill('ACCESS10');
    await page.getByRole('spinbutton', { name: 'Kedvezmény értéke' }).fill('10');
    const saved = page.waitForResponse(response => response.request().method() === 'POST' &&
      new URL(response.url()).pathname === `/coupon/store/${store.id}`);
    await page.getByRole('button', { name: /Kupon létrehozása/ }).click();
    assert.equal((await saved).status(), 201);
    const coupons = await api.get(`/coupon/store/${store.id}`, { headers });
    assert.equal(coupons.status(), 200);
    assert.deepEqual((await coupons.json()).find(row => row.code === 'ACCESS10').productIds, [product.id]);

    if (process.env.SMOKE_ADMIN_PASSWORD) {
      const admin = await login(process.env.SMOKE_ADMIN_EMAIL || 'admin@platform.hu', process.env.SMOKE_ADMIN_PASSWORD);
      await openCoupons(`/admin/coupons?storeId=${encodeURIComponent(store.id)}`, admin);
      await page.goto(url(`/admin/users?search=${encodeURIComponent(email)}`));
      const edit = page.getByRole('row').filter({ hasText: email }).getByRole('button', { name: 'Szerkesztés' });
      await edit.click();
      const dialog = page.getByRole('dialog', { name: 'Felhasználó szerkesztése' });
      assert.equal(await dialog.getByLabel('Szerepkör', { exact: true }).inputValue(), 'STORE_OWNER');
      await audit(page, 'Admin felhasználószerkesztő');
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      assert.ok(await edit.evaluate(node => document.activeElement === node));
    }
    console.log('Product contrast, keyboard navigation, named coupon forms, superseded search, and coupon creation verified.');
  } finally { await browser.close(); await api.dispose(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
