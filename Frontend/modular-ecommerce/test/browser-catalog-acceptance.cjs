const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mkdtemp, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { chromium, request } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const { Client } = require('../../../Backend/node_modules/pg');

const apiURL = new URL(process.env.SMOKE_API_URL);
const webURL = new URL(process.env.SMOKE_WEB_URL);
for (const url of [apiURL, webURL]) {
  assert.equal(url.protocol, 'http:');
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
}
assert.equal(process.env.SMOKE_SYNTHETIC_DB, 'yes');
assert.ok(['localhost', '127.0.0.1'].includes(process.env.DATABASE_HOST));
assert.match(process.env.DATABASE_NAME || '', /_test$|^ci_ecommerce$/);
assert.ok(!process.env.DATABASE_URL);

async function run() {
  const db = new Client({
    host: process.env.DATABASE_HOST, port: Number(process.env.DATABASE_PORT),
    user: process.env.DATABASE_USER, password: process.env.DATABASE_PASS, database: process.env.DATABASE_NAME,
  });
  const api = await request.newContext({ baseURL: apiURL.href });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const artifacts = await mkdtemp(join(tmpdir(), 'catalog-fixture-'));
  const suffix = randomUUID().slice(0, 8);
  const email = `p23-catalog-${suffix}@example.test`;
  const password = randomUUID();
  let userId;
  let store;
  let headers;
  let product;
  let detail;
  let imageURLs;

  async function create(path, data, bearer = headers) {
    const response = await api.post(path, { headers: bearer, data });
    assert.equal(response.status(), 201);
    return response.json();
  }

  async function scenario(id, action) {
    const context = await browser.newContext();
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === webURL.origin && ['/catalog-fixture-1.png', '/catalog-fixture-2.png'].includes(url.pathname)) {
        return route.fulfill({ path: join(artifacts, url.pathname.slice(1)), contentType: 'image/png' });
      }
      return [apiURL.origin, webURL.origin].includes(url.origin) ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    try {
      await action(page);
      console.log(JSON.stringify({ id, status: 'PASS' }));
    } catch (error) {
      console.error(`${id}: ${error.message}`);
      console.log(JSON.stringify({ id, status: 'FAIL' }));
      process.exitCode = 1;
    } finally { await context.close(); }
  }

  const go = (page, path) => page.goto(new URL(path, webURL).href);
  const add = page => page.getByRole('button', { name: /Kosárba rakom/ });
  const basket = page => page.getByRole('dialog', { name: 'Kosarad' });
  const watch = (page, method, path) => page.waitForResponse(res =>
    res.request().method() === method && new URL(res.url()).origin === apiURL.origin && new URL(res.url()).pathname === path);

  try {
    await db.connect();
    userId = (await create('/user', { email, password, role: 'store_owner' })).id;
    const token = (await (await api.post('/auth/login', { data: { email, password } })).json()).access_token;
    headers = { Authorization: `Bearer ${token}` };
    store = await create('/store', { name: `Catalog acceptance ${suffix}` });
    const images = await browser.newPage();
    try {
      imageURLs = [];
      for (const [index, color] of ['red', 'green'].entries()) {
        const png = await images.evaluate(color => {
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 16;
          const context = canvas.getContext('2d');
          context.fillStyle = color;
          context.fillRect(0, 0, canvas.width, canvas.height);
          return canvas.toDataURL('image/png').split(',')[1];
        }, color);
        const file = `catalog-fixture-${index + 1}.png`;
        await writeFile(join(artifacts, file), Buffer.from(png, 'base64'));
        imageURLs.push(new URL(file, webURL).href);
      }
    } finally { await images.close(); }
    product = await create(`/product/store/${store.id}`, {
      name: 'Katalóguspróba', categoryName: 'Próbatermékek', price: 2500, stock: 5, imageUrl: imageURLs[0], images: imageURLs,
    });
    detail = `/shop/${store.slug}/product/${product.id}`;

    await scenario('H-STORE-NAME', async page => {
      await page.addInitScript(value => localStorage.setItem('token', value), token);
      await go(page, '/stores/new');
      const name = page.getByLabel(/Áruház neve/);
      const slug = page.getByLabel(/Egyedi URL/);
      const submit = page.getByRole('button', { name: 'Bolt létrehozása' });
      await submit.click();
      assert.equal(await name.evaluate(input => input.validity.valueMissing), true);
      for (const [label, address, status, message] of [
        ['AB', '', 400, /legalább 3 karakternek/],
        ['   ', '', 400, /bolt neve nem lehet üres/],
        [`Other fixture ${suffix}`, '%%%', 400, /URL azonosítója nem lehet üres/],
        [store.name, `other-${suffix}`, 409, /név már foglalt/],
        [`Other fixture ${suffix}`, store.slug, 409, /URL azonosító már foglalt/],
      ]) {
        await name.fill(label);
        await slug.fill(address);
        const observed = watch(page, 'POST', '/store');
        await submit.click();
        assert.equal((await observed).status(), status);
        await page.getByText(message).waitFor();
      }
      const rows = await db.query('SELECT count(*)::int AS count FROM stores WHERE name=$1 OR slug=$2', [store.name, store.slug]);
      assert.equal(rows.rows[0].count, 1);
    });

    await scenario('H-STORE-DELETE', async page => {
      const fixture = await create('/store', { name: `Disposable store ${suffix}` });
      try {
        await page.addInitScript(value => localStorage.setItem('token', value), token);
        await go(page, '/stores');
        const row = page.getByRole('article', { name: fixture.name, exact: true });
        const remove = row.getByRole('button', { name: 'Bolt törlése' });
        page.once('dialog', dialog => dialog.dismiss());
        await remove.click();
        await row.waitFor();
        page.once('dialog', dialog => dialog.accept());
        const deletion = watch(page, 'DELETE', `/store/${fixture.id}`);
        await remove.click();
        assert.ok((await deletion).ok());
        await row.waitFor({ state: 'hidden' });
        assert.equal((await db.query('SELECT id FROM stores WHERE id=$1', [fixture.id])).rowCount, 0);
        await go(page, `/shop/${fixture.slug}`);
        await page.getByRole('alert').filter({ hasText: 'A bolt jelenleg nem érhető el.' }).waitFor();
      } finally {
        if ((await db.query('SELECT id FROM stores WHERE id=$1', [fixture.id])).rowCount)
          await api.delete(`/store/${fixture.id}`, { headers });
      }
    });

    await scenario('H-PRODUCT-GALLERY', async page => {
      await go(page, detail);
      const full = page.getByRole('img', { name: product.name, exact: true });
      assert.equal(await full.getAttribute('src'), imageURLs[0]);
      const second = page.getByRole('button', { name: 'Kép 2 megjelenítése' });
      await second.press('Enter');
      assert.equal(await second.getAttribute('aria-pressed'), 'true');
      assert.equal(await full.getAttribute('src'), imageURLs[1]);
      await page.waitForFunction(url => Array.from(document.images)
        .some(img => img.alt === 'Katalóguspróba' && img.src === url && img.complete && img.naturalWidth === 16), imageURLs[1]);
    });

    await scenario('H-CART-EDIT', async page => {
      await go(page, detail);
      const dialog = basket(page);
      await add(page).click();
      await dialog.getByText(/1 db/).waitFor();
      await dialog.getByRole('button', { name: 'Kosár bezárása' }).click();
      await add(page).click();
      await dialog.getByText(/2 db/).waitFor();
      await dialog.getByText(/5[  ]?000 Ft/).waitFor();
      await dialog.getByRole('button', { name: `Eltávolítás: ${product.name}` }).click();
      await dialog.getByRole('status').filter({ hasText: 'A kosarad jelenleg üres.' }).waitFor();
      assert.equal(await dialog.getByRole('link', { name: /Tovább a pénztárhoz/ }).count(), 0);
      await page.reload();
      await page.getByRole('button', { name: 'Kosár megnyitása' }).click();
      await basket(page).getByRole('status').filter({ hasText: 'A kosarad jelenleg üres.' }).waitFor();
    });

    await scenario('H-FAILURE-MATRIX.checkout-response', async page => {
      await go(page, detail);
      await add(page).click();
      await basket(page).getByRole('link', { name: /Tovább a pénztárhoz/ }).click();
      for (const [label, value] of Object.entries({
        Név: 'Synthetic response test', Email: `response-${suffix}@example.test`, Telefon: '0612345678',
        Irányítószám: '1234', Város: 'Budapest', Cím: 'Teszt utca 23.',
      })) await page.getByLabel(label, { exact: true }).fill(value);
      await page.getByRole('button', { name: 'Utánvét', exact: true }).click();
      const pay = page.getByRole('button', { name: /^Fizetés/ });
      const orderURL = new URL('/order', apiURL).href;
      const keys = new Set();
      const cases = [
        [429, '{"message":"A helyi rendelési korlát aktív."}', /A helyi rendelési korlát aktív/],
        [503, '', /Hiba történt a rendelés létrehozásakor/],
        [201, '<invalid json>', /A rendelés válasza nem olvasható/],
        [201, '', /A rendelés válasza nem olvasható/],
      ];
      for (const [status, body, text] of cases) {
        await page.route(orderURL, async route => {
          keys.add(route.request().headers()['idempotency-key']);
          await route.fulfill({ status, body, contentType: 'application/json' });
        }, { times: 1 });
        await pay.click();
        await page.getByRole('alert').filter({ hasText: text }).waitFor();
        assert.equal(await page.getByLabel('Cím', { exact: true }).inputValue(), 'Teszt utca 23.');
        assert.equal(await pay.isEnabled(), true);
      }
      assert.equal(keys.size, 1);
      assert.match([...keys][0], /^[a-f0-9-]{36}$/);
      assert.equal((await db.query('SELECT count(*)::int AS count FROM orders WHERE store_id=$1', [store.id])).rows[0].count, 0);
    });

    await scenario('H-CHECKOUT-COUPONS', async page => {
      const ownerPage = await browser.newPage();
      await ownerPage.route('**/*', route => [apiURL.origin, webURL.origin].includes(new URL(route.request().url()).origin)
        ? route.continue() : route.abort());
      await ownerPage.addInitScript(value => localStorage.setItem('token', value), token);
      await go(ownerPage, `/stores/${store.id}/coupons`);
      const scope = ownerPage.getByLabel('Érvényesség (mely termékekre)');
      const type = ownerPage.getByLabel('Kedvezmény típusa');
      const value = ownerPage.getByLabel('Kedvezmény értéke');
      await ownerPage.getByLabel('Kuponkód').fill('ACCEPTONCE');
      await type.selectOption('FIXED');
      await value.fill('300');
      await scope.selectOption('CATEGORY');
      const category = ownerPage.getByLabel('Válassz kategóriát');
      await category.selectOption({ label: 'Próbatermékek' });
      const categoryId = await category.inputValue();
      const expiry = new Date(Date.now() + 86_400_000).toISOString().slice(0, 16);
      await ownerPage.getByLabel('Lejárat').fill(expiry);
      await ownerPage.getByLabel('Maximális felhasználás (db)').fill('1');
      const created = watch(ownerPage, 'POST', `/coupon/store/${store.id}`);
      await ownerPage.getByRole('button', { name: '+ Kupon létrehozása' }).click();
      const createdResponse = await created;
      assert.equal(createdResponse.status(), 201);
      const oneUse = await createdResponse.json();
      const readCoupon = async () => (await db.query(`SELECT "discountType", "discountValue"::int, scope,
        "categoryId", "productIds", "maxUses", "expiresAt", "isActive", "minOrderAmount"::int, "maxDiscountAmount"::int
        FROM coupons WHERE id = $1`, [oneUse.id])).rows[0];
      const fixed = await readCoupon();
      assert.deepEqual({ ...fixed, expiresAt: Boolean(fixed.expiresAt > new Date()) }, {
        discountType: 'FIXED', discountValue: 300, scope: 'CATEGORY', categoryId, productIds: null,
        maxUses: 1, expiresAt: true, isActive: true, minOrderAmount: null, maxDiscountAmount: null,
      });
      const old = await create(`/coupon/store/${store.id}`, { code: 'ACCEPTOLD', discountType: 'PERCENTAGE', discountValue: 15 });
      await db.query('UPDATE coupons SET "expiresAt"=now() - interval \'1 minute\' WHERE id=$1', [old.id]);
      async function cart() {
        await go(page, detail);
        await add(page).click();
        await basket(page).getByRole('link', { name: /Tovább a pénztárhoz/ }).click();
      }
      async function apply(code) {
        const attempted = watch(page, 'POST', '/coupon/validate');
        await page.getByLabel('Kuponkód').fill(code);
        await page.getByRole('button', { name: 'Beváltás', exact: true }).click();
        return await attempted;
      }
      for (const code of ['NOTACODE', 'ACCEPTOLD']) {
        await cart();
        const response = await apply(code);
        assert.equal(response.status(), 400);
        await page.getByRole('alert').filter({ hasText: /kupon|felhasznált/i }).waitFor();
        await go(page, detail);
        await page.getByRole('button', { name: 'Kosár megnyitása' }).click();
        await basket(page).getByRole('button', { name: /Eltávolítás/ }).click();
      }
      await cart();
      const couponRow = ownerPage.getByRole('row').filter({ hasText: oneUse.code });
      const fixedDiscount = await apply(oneUse.code);
      assert.ok(fixedDiscount.ok());
      await page.getByRole('button', { name: /^Fizetés.*2\s?200 Ft$/ }).waitFor();
      await page.getByRole('button', { name: 'Eltávolítás', exact: true }).click();
      for (const [label, active] of [['Aktív', false], ['Inaktív', true]]) {
        const toggle = watch(ownerPage, 'PATCH', `/coupon/${oneUse.id}`);
        await couponRow.getByRole('button', { name: label, exact: true }).click();
        assert.equal((await toggle).status(), 200);
        assert.equal((await readCoupon()).isActive, active);
        if (!active) {
          assert.equal((await apply(oneUse.code)).status(), 400);
          await page.getByRole('alert').filter({ hasText: /kupon|felhasznált/i }).waitFor();
        }
      }
      await couponRow.getByRole('button', { name: 'Szerkesztés' }).click();
      await type.selectOption('PERCENTAGE');
      await value.fill('25');
      await scope.selectOption('SPECIFIC_PRODUCTS');
      await ownerPage.getByRole('checkbox', { name: product.name, exact: true }).check();
      await ownerPage.getByLabel('Minimális kosárérték (Ft)').fill('2000');
      await ownerPage.getByLabel('Maximális kedvezmény (Ft)').fill('500');
      const edited = watch(ownerPage, 'PATCH', `/coupon/${oneUse.id}`);
      await ownerPage.getByRole('button', { name: 'Módosítások mentése' }).click();
      assert.equal((await edited).status(), 200);
      assert.deepEqual(await readCoupon(), {
        ...fixed, discountType: 'PERCENTAGE', discountValue: 25, scope: 'SPECIFIC_PRODUCTS', categoryId: null,
        productIds: [product.id], minOrderAmount: 2000, maxDiscountAmount: 500,
      });
      await ownerPage.close();
      const rechecked = watch(page, 'POST', '/coupon/validate');
      await page.getByRole('button', { name: 'Kupon újbóli ellenőrzése' }).click();
      assert.ok((await rechecked).ok());
      await page.getByText(/ACCEPTONCE ellenőrizve/).waitFor();
      await page.getByRole('button', { name: /^Fizetés.*2\s?000 Ft$/ }).waitFor();
      for (const [label, value] of Object.entries({
        Név: 'Synthetic coupon', Email: `guest-${suffix}@example.test`, Telefon: '0612345678',
        Irányítószám: '1234', Város: 'Budapest', Cím: 'Teszt utca 23.',
      })) await page.getByLabel(label, { exact: true }).fill(value);
      await page.getByRole('button', { name: 'Utánvét', exact: true }).click();
      const submission = watch(page, 'POST', '/order');
      await page.getByRole('button', { name: /^Fizetés/ }).click();
      const checkout = await submission;
      assert.equal(checkout.status(), 201);
      const order = await checkout.json();
      await page.waitForURL(new URL(`/shop/${store.slug}`, webURL).href);
      const stored = await db.query(`SELECT total::int AS total,
        (SELECT "usedCount" FROM coupons WHERE id=$2) AS uses,
        (SELECT stock FROM products WHERE id=$3) AS stock FROM orders WHERE id=$1`, [order.id, oneUse.id, product.id]);
      assert.deepEqual(stored.rows, [{ total: 2000, uses: 1, stock: 4 }]);
      await cart();
      assert.equal((await apply(oneUse.code)).status(), 400);
      await page.getByRole('alert').filter({ hasText: /kupon|felhasznált/i }).waitFor();
      await page.getByRole('button', { name: 'Eltávolítás', exact: true }).click();
      const patch = await api.patch(`/product/${product.id}?storeId=${store.id}`, { headers, data: { stock: 0, expectedStock: 4 } });
      assert.equal(patch.status(), 200);
      for (const [label, value] of Object.entries({
        Név: 'Synthetic coupon', Email: `guest-${suffix}@example.test`, Telefon: '0612345678',
        Irányítószám: '1234', Város: 'Budapest', Cím: 'Teszt utca 23.',
      })) await page.getByLabel(label, { exact: true }).fill(value);
      await page.getByRole('button', { name: 'Utánvét', exact: true }).click();
      const stockAttempt = watch(page, 'POST', '/order');
      const [, soldOut] = await Promise.all([page.getByRole('button', { name: /^Fizetés/ }).click(), stockAttempt]);
      assert.equal(soldOut.status(), 400);
      await page.getByRole('alert').filter({ hasText: /nincs elég készlet/ }).waitFor();
      assert.equal((await db.query('SELECT count(*)::int AS count FROM orders WHERE store_id=$1', [store.id])).rows[0].count, 1);
    });
  } finally {
    try {
      if (store) {
        await db.query('DELETE FROM checkout_attempts WHERE order_id IN (SELECT id FROM orders WHERE store_id=$1)', [store.id]);
        await db.query('DELETE FROM orders WHERE store_id=$1', [store.id]);
        await db.query('DELETE FROM stores WHERE id=$1', [store.id]);
      }
      if (userId) await db.query('DELETE FROM users WHERE id=$1', [userId]);
    } finally {
      await db.end();
      await browser.close();
      await api.dispose();
      await rm(artifacts, { recursive: true, force: true });
    }
  }
}

run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
