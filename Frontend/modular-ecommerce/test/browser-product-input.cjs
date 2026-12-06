const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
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
assert.match(process.env.DATABASE_NAME || '', /_test$|^ci_ecommerce$/);
assert.ok(!process.env.DATABASE_URL);

async function run() {
  const db = new Client({
    host: process.env.DATABASE_HOST, port: Number(process.env.DATABASE_PORT),
    user: process.env.DATABASE_USER, password: process.env.DATABASE_PASS, database: process.env.DATABASE_NAME,
  });
  const api = await request.newContext({ baseURL: apiURL.href });
  const browser = await launchBrowser();
  const tag = randomUUID().slice(0, 8);
  const stores = [];
  const users = [];
  async function create(path, data, headers) {
    const response = await api.post(path, { data, headers });
    assert.equal(response.status(), 201, path);
    return response.json();
  }

  try {
    await db.connect();
    const email = `p25-product-${tag}@example.test`;
    const password = `Synthetic-${randomUUID()}`;
    const user = await create('/user', { email, password, role: 'store_owner' });
    users.push(user.id);
    const { access_token: token } = await create('/auth/login', { email, password });
    const headers = { Authorization: `Bearer ${token}` };
    const store = await create('/store', { name: `Product validity ${tag}` }, headers);
    stores.push(store.id);
    const foreignEmail = `p25-product-foreign-${tag}@example.test`;
    const foreignOwner = await create('/user', { email: foreignEmail, password, role: 'store_owner' });
    users.push(foreignOwner.id);
    const foreignLogin = await create('/auth/login', { email: foreignEmail, password });
    const foreignHeaders = { Authorization: `Bearer ${foreignLogin.access_token}` };
    const foreign = await create('/store', { name: `Product foreign ${tag}` }, foreignHeaders);
    stores.push(foreign.id);
    const createPath = `/product/store/${store.id}`;
    const managementPath = `/stores/${store.id}/products`;
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    page.setDefaultTimeout(7500);
    const localRoute = route => {
      const { origin } = new URL(route.request().url());
      return [apiURL.origin, webURL.origin].includes(origin) ? route.continue() : route.abort();
    };
    await page.route('**/*', localRoute);
    await page.addInitScript(value => localStorage.setItem('token', value), token);
    const go = path => page.goto(new URL(path, webURL).href);
    const name = `Mintatermék ${tag}`;
    const category = `Próba ${tag}`;
    const payload = { name, price: 2500.25, stock: 7, categoryName: category };
    for (const invalid of [{ name: '' }, { name: '   ' }, { price: -1 }, { price: '2500' },
      { price: 100_000_000 }, { stock: 1.5 }, { stock: 2_147_483_648 }, { weight: 100_000 }, { images: [93] }]) {
      assert.equal((await api.post(createPath, { headers, data: { ...payload, ...invalid } })).status(), 400,
        `Invalid input field: ${Object.keys(invalid)[0]}`);
    }
    const list = async storeId => (await db.query('SELECT id, name FROM products WHERE "storeId" = $1 ORDER BY "createdAt" DESC, id DESC', [storeId])).rows;
    assert.deepEqual(await list(store.id), []);
    await go(managementPath);
    await page.getByText('Még nincsenek termékek ebben a boltban.', { exact: true }).waitFor();

    await go(`${managementPath}/new`);
    const productName = page.getByLabel('Termék neve', { exact: true });
    const price = page.getByLabel('Ár (Ft)', { exact: true });
    const stock = page.getByLabel('Készlet (db)', { exact: true });
    const submit = page.getByRole('button', { name: 'MENTÉS', exact: true });
    await productName.fill('   ');
    await price.fill('2500.25');
    await stock.fill('7');
    await page.getByLabel('Kategória', { exact: true }).fill(category);
    await submit.click();
    assert.ok(await productName.evaluate(input => input.validity.patternMismatch && input === document.activeElement));
    await productName.fill(name);
    await price.fill('100000000');
    await submit.click();
    assert.ok(await price.evaluate(input => input.validity.rangeOverflow && input === document.activeElement));
    await price.fill('2500.25');
    await stock.fill('1.5');
    await submit.click();
    assert.ok(await stock.evaluate(input => input.validity.stepMismatch && input === document.activeElement));
    await stock.fill('7');
    await page.getByLabel('Akció előtti ár (Ft)', { exact: true }).fill('2750.50');
    await page.getByLabel('Márka (pl. Nike)', { exact: true }).fill('Minta');
    await page.getByLabel('Cikkszám / SKU', { exact: true }).fill('SKU-25');
    await page.getByLabel('Súly (kg, pl. 0.45)', { exact: true }).fill('0.125');
    await page.getByLabel('Rövid leírás (max 300 karakter)', { exact: true }).fill('Rövid minta');
    await page.getByLabel('Részletes termékleírás...', { exact: true }).fill('Részletes minta');
    const cover = new URL('/favicon.ico', webURL).href;
    const gallery = new URL('/favicon.ico?gallery=1', webURL).href;
    await page.getByLabel('Főkép URL (https://...)', { exact: true }).fill(cover);
    await page.getByLabel('További galéria kép URL...', { exact: true }).fill(gallery);
    await page.getByRole('button', { name: '+ Hozzáad', exact: true }).click();
    await page.getByRole('img', { name: 'Galéria 1', exact: true }).waitFor();
    await page.getByLabel('Pl. Szín', { exact: true }).fill('Szín');
    await page.getByLabel('Pl. Fekete', { exact: true }).fill('Kék');
    const saved = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === createPath);
    page.once('dialog', feedback => feedback.accept());
    await submit.click();
    const result = await saved;
    assert.equal(result.status(), 201);
    const product = await result.json();
    await page.waitForURL(`**/stores/${store.id}`);
    const productRow = async () => (await db.query(
      'SELECT name, price, "compareAtPrice", stock, sku, brand, weight, description, "shortDescription", "categoryId", "imageUrl", images, specifications FROM products WHERE id = $1',
      [product.id],
    )).rows[0];
    const valid = await productRow();
    assert.deepEqual(valid, {
      name, price: '2500.25', compareAtPrice: '2750.50', stock: 7, sku: 'SKU-25', brand: 'Minta',
      weight: '0.125', description: 'Részletes minta', shortDescription: 'Rövid minta', categoryId: product.category.id,
      imageUrl: cover, images: [gallery], specifications: { Szín: 'Kék' },
    });

    await go(`${managementPath}/${product.id}/edit`);
    await productName.waitFor();
    await productName.fill('   ');
    await page.getByRole('button', { name: 'Módosítások mentése' }).click();
    assert.ok(await productName.evaluate(input => input.validity.patternMismatch && input === document.activeElement));
    for (const data of [{ name: '   ' }, { name: null }, { price: null }, { stock: null }]) {
      const patch = await api.patch(`/product/${product.id}?storeId=${store.id}`, { headers, data });
      assert.equal(patch.status(), 400);
    }
    assert.deepEqual(await productRow(), valid);
    console.log(JSON.stringify({ id: 'H-PRODUCT-INPUT.form-and-api-validation', status: 'PASS' }));

    const foreignProduct = await create(`/product/store/${foreign.id}`, { ...payload, name: `${name} (másik bolt)` }, foreignHeaders);

    const storefront = `/shop/${store.slug}`;
    const details = `${storefront}/product/${product.id}`;
    const guest = await browser.newPage();
    guest.setDefaultTimeout(7500);
    await guest.route('**/*', localRoute);
    const visit = path => guest.goto(new URL(path, webURL).href);
    const home = await create('/page', { title: 'Kezdőlap', slug: 'home', storeId: store.id, isHome: true }, headers);
    const grid = await api.put(`/component/page/${home.id}/sync`, { headers, data: [
      { type: 'PRODUCT_GRID', order: 0, config: { content: { title: 'Helyi katalógus', productIds: [product.id] }, styles: {} } },
    ] });
    assert.equal(grid.status(), 200);
    await visit(storefront);
    await guest.getByRole('heading', { name, exact: true }).waitFor();
    await visit(details);
    await guest.getByText('Raktáron (7 db)', { exact: false }).waitFor();
    await guest.getByRole('button', { name: /Kosárba rakom/ }).click();
    await guest.getByRole('link', { name: /Tovább a pénztárhoz/ }).click();

    const updatedName = `${name} szerkesztve`;
    await productName.fill(updatedName);
    await page.getByLabel('Ár (Ft)', { exact: true }).fill('3200');
    await page.getByLabel('Készlet (db)', { exact: true }).fill('2');
    const updated = page.waitForResponse(response => response.request().method() === 'PATCH' &&
      new URL(response.url()).pathname === `/product/${product.id}`);
    page.once('dialog', feedback => feedback.accept());
    await page.getByRole('button', { name: 'Módosítások mentése' }).click();
    assert.equal((await updated).status(), 200);
    await page.waitForURL(`**${managementPath}`);
    assert.deepEqual(await productRow(), { ...valid, name: updatedName, price: '3200.00', stock: 2 });
    await go(`/stores/${store.id}/builder`);
    const gridBlock = page.locator('[data-block-type="PRODUCT_GRID"]');
    await gridBlock.click();
    const builderPicker = page.getByRole('group', { name: /Megjelenítendő termékek/ });
    await builderPicker.getByRole('searchbox').fill(name);
    await builderPicker.getByRole('checkbox', { name: updatedName, exact: true }).waitFor();
    assert.equal(await builderPicker.getByRole('checkbox', { name: foreignProduct.name, exact: true }).count(), 0);
    await go(`/stores/${store.id}/coupons`);
    await page.getByLabel(/Érvényesség \(mely termékekre\)/).selectOption('SPECIFIC_PRODUCTS');
    await page.getByRole('searchbox', { name: 'Termék keresése' }).fill(name);
    await page.getByRole('checkbox', { name: updatedName, exact: true }).waitFor();
    assert.equal(await page.getByRole('checkbox', { name: foreignProduct.name, exact: true }).count(), 0);

    await visit(storefront);
    const updatedCard = guest.getByRole('heading', { name: updatedName, exact: true });
    await updatedCard.waitFor();
    await updatedCard.locator('../..').getByText(`${(3200).toLocaleString('hu-HU')} Ft`, { exact: true }).waitFor();
    await visit(details);
    await guest.getByRole('heading', { name: updatedName, exact: true }).waitFor();
    await guest.getByText(/Utolsó 2 darab/).waitFor();
    await visit(`${storefront}/checkout`);
    for (const [label, value] of Object.entries({
      Név: 'Synthetic product customer', Email: `product-guest-${tag}@example.test`, Telefon: '0612345678',
      Irányítószám: '1234', Város: 'Budapest', Cím: 'Teszt utca 24.',
    })) await guest.getByLabel(label, { exact: true }).fill(value);
    await guest.getByRole('button', { name: 'Utánvét', exact: true }).click();
    const checkoutRequest = () => guest.waitForResponse(response =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === '/order');
    const pay = guest.getByRole('button', { name: /^Fizetés/ });
    const stalePrice = checkoutRequest();
    await pay.click();
    const conflict = await stalePrice;
    assert.equal(conflict.status(), 409);
    assert.equal((await conflict.json()).code, 'CHECKOUT_TOTAL_CHANGED');
    await guest.getByRole('alert').filter({ hasText: /Az összeg megváltozott/ }).waitFor();
    assert.equal((await db.query('SELECT count(*)::int AS orders FROM orders WHERE store_id = $1', [store.id])).rows[0].orders, 0);
    assert.equal((await productRow()).stock, 2);
    const orderSent = checkoutRequest();
    await pay.click();
    const checkout = await orderSent;
    assert.equal(checkout.status(), 201);
    const order = await checkout.json();
    assert.deepEqual((await db.query('SELECT total, status FROM orders WHERE id = $1 AND store_id = $2', [order.id, store.id])).rows,
      [{ total: '3200.00', status: 'PROCESSING' }]);
    assert.equal((await productRow()).stock, 1);
    assert.equal((await db.query('SELECT stock FROM products WHERE id = $1', [foreignProduct.id])).rows[0].stock, 7);
    console.log(JSON.stringify({ id: 'H-PRODUCT-STOREFRONT.updated-price-and-stock', status: 'PASS' }));

    await db.query(
      `INSERT INTO products (name, price, "storeId", "categoryId")
       SELECT $1 || n::text, 1000, $2, $3 FROM generate_series(1, 30) AS n`, [`${name} #`, store.id, valid.categoryId]
    );
    const expected = await list(store.id);
    await go(managementPath);
    await page.getByRole('heading', { name: expected[0].name, exact: true }).waitFor();
    assert.equal(await page.getByRole('heading', { name: foreignProduct.name, exact: true }).count(), 0);
    const second = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname === `/product/manage/store/${store.id}` && url.searchParams.get('page') === '2';
    });
    await page.getByRole('button', { name: 'Következő' }).click();
    const pageTwo = await (await second).json();
    assert.deepEqual(pageTwo.items.map(item => item.id), expected.slice(30).map(item => item.id));
    await page.getByRole('heading', { name: expected[30].name, exact: true }).waitFor();
    await page.getByRole('button', { name: 'Előző' }).click();
    await page.getByRole('heading', { name: expected[0].name, exact: true }).waitFor();
    console.log(JSON.stringify({ id: 'H-PRODUCT-FILTER.tenant-pagination-and-empty', status: 'PASS' }));
  } finally {
    try {
      if (stores.length) {
        await db.query('DELETE FROM checkout_attempts WHERE order_id IN (SELECT id FROM orders WHERE store_id = ANY($1::uuid[]))', [stores]);
        await db.query('DELETE FROM stores WHERE id = ANY($1::uuid[])', [stores]);
      }
      if (users.length) await db.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [users]);
    } finally {
      await Promise.all([db.end(), browser.close(), api.dispose()]);
    }
  }
}

run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
