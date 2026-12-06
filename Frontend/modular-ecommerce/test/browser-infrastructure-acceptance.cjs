const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { request } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const { launchBrowser } = require('./browser-engine.cjs');
const { Client } = require('../../../Backend/node_modules/pg');

const apiURL = new URL(process.env.SMOKE_API_URL);
const webURL = new URL(process.env.SMOKE_WEB_URL);
for (const url of [apiURL, webURL]) {
  assert.equal(url.protocol, 'http:');
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
}
assert.equal(process.env.SMOKE_SYNTHETIC_DB, 'yes');
assert.equal(process.env.DATABASE_HOST, '127.0.0.1');
assert.equal(process.env.DATABASE_NAME, 'p26_browser_test');
assert.equal(process.env.DATABASE_PORT, '55426');
assert.equal(process.env.REDIS_URL, 'redis://127.0.0.1:37426');

const redis = 'codex-p26-redis';
const postgres = 'codex-p26-pg';
function docker(...args) {
  return execFileSync('docker', args, { timeout: 20000, encoding: 'utf8' }).trim();
}
assert.equal(docker('port', postgres, '5432'), '127.0.0.1:55426');
assert.equal(docker('port', redis, '6379'), '127.0.0.1:37426');

async function stopWhile(name, action) {
  docker('stop', '--timeout', '3', name);
  try {
    assert.equal(docker('inspect', '--format', '{{.State.Running}}', name), 'false');
    return await action();
  } finally {
    docker('start', name);
  }
}

async function run() {
  const api = await request.newContext({ baseURL: apiURL.href });
  const browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.route('**/*', route => [apiURL.origin, webURL.origin].includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort());
  const password = randomUUID();
  const email = `p26-outage-${randomUUID()}@example.test`;
  async function create(path, data, headers) {
    const response = await api.post(path, { data, headers });
    assert.equal(response.status(), 201);
    return response.json();
  }
  async function ready() {
    for (let attempt = 0; attempt < 30; attempt++) {
      const response = await api.get('/health/ready', { timeout: 1500 }).catch(() => undefined);
      if (response?.ok()) return;
      await delay(500);
    }
    throw new Error('The local API did not recover');
  }

  try {
    await create('/user', { email, password, role: 'store_owner' });
    const session = await create('/auth/login', { email, password });
    const headers = { Authorization: `Bearer ${session.access_token}` };
    const store = await create('/store', { name: email }, headers);
    const product = await create(`/product/store/${store.id}`,
      { name: 'Before product outage', categoryName: 'Outage', price: 2500, stock: 5 }, headers);
    async function checkoutSnapshot(key) {
      const db = new Client({
        host: process.env.DATABASE_HOST, port: Number(process.env.DATABASE_PORT),
        user: process.env.DATABASE_USER, password: process.env.DATABASE_PASS, database: process.env.DATABASE_NAME,
      });
      await db.connect();
      try {
        return (await db.query(`SELECT
          (SELECT count(*)::int FROM orders WHERE store_id=$1) AS orders,
          (SELECT count(*)::int FROM checkout_attempts WHERE key_hash=$3 OR
            order_id IN (SELECT id FROM orders WHERE store_id=$1)) AS attempts,
          (SELECT stock FROM products WHERE id=$2) AS stock`,
        [store.id, product.id, key ? createHash('sha256').update(key).digest('hex') : null])).rows[0];
      } finally { await db.end(); }
    }
    const home = await create('/page', { storeId: store.id, title: 'Home', slug: 'home', isHome: true }, headers);
    const endpoint = `/component/page/${home.id}`;
    const initial = await api.put(`${endpoint}/sync`, {
      headers, data: [{ type: 'TEXT', order: 0, config: { content: { text: 'Before outage' }, styles: {} } }],
    });
    assert.equal(initial.status(), 200);
    const checkStored = async expected => {
      const current = await api.get(endpoint);
      assert.equal(current.status(), 200);
      const blocks = await current.json();
      assert.equal(blocks.length, 1);
      assert.equal(blocks[0].config.content.text, expected);
    };
    await context.addInitScript(value => localStorage.setItem('token', value), session.access_token);
    const builderURL = new URL(`/stores/${store.id}/builder`, webURL).href;
    const productTab = await context.newPage();
    await productTab.goto(new URL(`/stores/${store.id}/products/${product.id}/edit`, webURL).href);
    const productName = productTab.getByLabel('Termék neve', { exact: true });
    await productName.fill('After product outage');
    const productSave = async () => {
      const observed = productTab.waitForResponse(response => response.request().method() === 'PATCH' &&
        new URL(response.url()).pathname === `/product/${product.id}`);
      const feedback = new Promise((resolve, reject) => {
        productTab.once('dialog', dialog => dialog.accept().then(() => resolve(dialog.message()), reject));
      });
      await productTab.getByRole('button', { name: 'Módosítások mentése' }).click();
      return { status: (await observed).status(), message: await feedback };
    };
    const readProduct = async () => {
      const response = await api.get(`/product/${product.id}`, { headers });
      assert.equal(response.status(), 200);
      return response.json();
    };
    const guest = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await guest.route('**/*', route => [apiURL.origin, webURL.origin].includes(new URL(route.request().url()).origin)
      ? route.continue() : route.abort());
    await guest.goto(new URL(`/shop/${store.slug}/product/${product.id}`, webURL).href);
    await guest.getByRole('button', { name: /Kosárba rakom/ }).click();
    await guest.getByRole('link', { name: /Tovább a pénztárhoz/ }).click();
    for (const [label, value] of Object.entries({
      Név: 'Synthetic outage visitor', Email: email, Telefon: '0612345678',
      Irányítószám: '1234', Város: 'Budapest', Cím: 'Próba utca 26.',
    })) await guest.getByLabel(label, { exact: true }).fill(value);
    await guest.getByRole('button', { name: 'Utánvét', exact: true }).click();
    const pay = guest.getByRole('button', { name: /^Fizetés/ });
    const checkout = async () => {
      const pending = guest.waitForResponse(response => response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/order');
      await pay.click();
      const response = await pending;
      return { status: response.status(), key: response.request().headers()['idempotency-key'] };
    };
    const initialCheckout = { orders: 0, attempts: 0, stock: 5 };
    assert.deepEqual(await checkoutSnapshot(), initialCheckout);
    let interruptedCheckout;
    const canvas = tab => tab.getByRole('region', { name: 'Szerkesztővászon' });
    const published = tab => tab.getByRole('status').filter({ hasText: 'sikeresen mentve' });
    const save = async tab => {
      const awaited = tab.waitForResponse(response => response.request().method() === 'PUT' &&
        new URL(response.url()).pathname === `/component/store/${store.id}/builder`);
      await tab.getByRole('button', { name: 'MENTÉS ADATBÁZISBA' }).click();
      return (await awaited).status();
    };
    let previous = 'Before outage';
    for (const service of [redis, postgres]) {
      const next = `Draft during ${service}`;
      const tab = await context.newPage();
      await tab.goto(builderURL);
      await canvas(tab).getByText(previous, { exact: true }).click();
      await tab.getByLabel('SZÖVEG TARTALMA').fill(next);
      await tab.getByRole('status').filter({ hasText: 'Helyi vázlat elmentve' }).waitFor();
      await checkStored(previous);
      const during = await stopWhile(service, async () => {
        if (service === redis) {
          const login = await api.post('/auth/login', { data: { email, password } });
          assert.equal(login.status(), 503);
          assert.equal((await login.json()).access_token, undefined);
          // A previously issued session is checked against PostgreSQL.
          assert.equal(await save(tab), 200);
          await published(tab).waitFor();
          await checkStored(next);
          return 200;
        }
        const status = await save(tab);
        assert.ok([500, 503].includes(status), `Unexpected PostgreSQL outage status: ${status}`);
        await tab.getByRole('alert').filter({ hasText: 'Nem sikerült menteni' }).waitFor();
        await canvas(tab).getByText(next, { exact: true }).waitFor();
        assert.equal(await published(tab).count(), 0);
        const productFailure = await productSave();
        assert.ok([500, 503].includes(productFailure.status));
        assert.doesNotMatch(productFailure.message, /Sikeres mentés/);
        assert.equal(await productName.inputValue(), 'After product outage');
        assert.equal(await productTab.getByRole('button', { name: 'Módosítások mentése' }).isEnabled(), true);
        interruptedCheckout = await checkout();
        assert.ok([500, 503].includes(interruptedCheckout.status));
        assert.match(interruptedCheckout.key, /^[a-f0-9-]{36}$/);
        await guest.locator('form').getByRole('alert').waitFor();
        assert.equal(await guest.getByLabel('Cím', { exact: true }).inputValue(), 'Próba utca 26.');
        assert.equal(await pay.isEnabled(), true);
        return status;
      });
      await ready();
      if (service === redis) {
        await checkStored(next);
        await tab.close();
        console.log(JSON.stringify({ operation: 'builder-save', service, during, published: true }));
        previous = next;
        continue;
      }
      await checkStored(previous);
      const beforeProductRetry = await readProduct();
      assert.equal(beforeProductRetry.name, 'Before product outage');
      assert.equal(beforeProductRetry.stock, 5);
      const retry = await productSave();
      assert.equal(retry.status, 200);
      assert.match(retry.message, /Sikeres mentés/);
      const updatedProduct = await readProduct();
      assert.equal(updatedProduct.name, 'After product outage');
      assert.equal(updatedProduct.stock, 5);
      console.log(JSON.stringify({ operation: 'product-save', service: postgres, recovered: retry.status }));
      assert.deepEqual(await checkoutSnapshot(interruptedCheckout.key), initialCheckout);
      assert.deepEqual(await checkout(), { status: 201, key: interruptedCheckout.key });
      await guest.waitForURL(new URL(`/shop/${store.slug}`, webURL).href);
      assert.deepEqual(await checkoutSnapshot(interruptedCheckout.key), { orders: 1, attempts: 1, stock: 4 });
      console.log(JSON.stringify({ operation: 'checkout', service: postgres, during: interruptedCheckout.status, recovered: 201 }));
      await tab.close();
      const restored = await context.newPage();
      await restored.goto(builderURL);
      await restored.getByRole('button', { name: 'Folytatás a vázlatból' }).click();
      await canvas(restored).getByText(next, { exact: true }).waitFor();
      assert.equal(await save(restored), 200);
      await published(restored).waitFor();
      await checkStored(next);
      await restored.close();
      console.log(JSON.stringify({ operation: 'builder-save', service, during, recovered: 200 }));
      previous = next;
    }
  } finally {
    await browser.close();
    await api.dispose();
  }
}
run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
