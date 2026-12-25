const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { request } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const { launchBrowser, reportBrowserFailure } = require('./browser-engine.cjs');
const { Client } = require('../../../Backend/node_modules/pg');

const apiURL = new URL(process.env.SMOKE_API_URL);
const webURL = new URL(process.env.SMOKE_WEB_URL);
const providerURL = new URL(process.env.SMOKE_PROVIDER_URL);
for (const url of [apiURL, webURL, providerURL]) {
  assert.equal(url.protocol, 'http:');
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
}
assert.equal(process.env.SMOKE_SYNTHETIC_DB, 'yes');
assert.ok(['localhost', '127.0.0.1'].includes(process.env.DATABASE_HOST));
assert.match(process.env.DATABASE_NAME || '', /_test$/);
assert.ok(!process.env.DATABASE_URL);

const stripeScript = `
window.Stripe = () => {
  let card;
  const exchange = (secret, action, method) => {
    const id = secret.split('_secret_')[0];
    return fetch('https://api.stripe.com/browser/payment_intents/' + id + action,
      { method }).then(response => response.json());
  };
  return {
    elements: () => ({
      create() {
        let input;
        card = {
          mount(target) {
            input = document.createElement('input');
            input.setAttribute('aria-label', 'Szintetikus kártyajelölő');
            target.append(input);
          },
          destroy() { input?.remove(); },
          on() {}, off() {}, update() {},
          valid() { return input?.value === 'fixture'; },
        };
        return card;
      },
      getElement() { return card; },
      update() {},
    }),
    createToken() {}, createPaymentMethod() {},
    retrievePaymentIntent: secret => exchange(secret, '', 'GET'),
    confirmCardPayment: (secret, options) => {
      if (!options.payment_method.card.valid()) return Promise.resolve({error:{message:'Hiányzó tesztjelölő.'}});
      return exchange(secret, '/confirm', 'POST');
    },
  };
};
`;

const auth = token => ({ Authorization: `Bearer ${token}` });
const prefix = randomUUID().slice(0, 8);
const password = `Synthetic-browser-${randomUUID()}`;

async function scenario(id, run) {
  try {
    await run();
    console.log(JSON.stringify({ id, status: 'PASS' }));
  } catch (error) {
    reportBrowserFailure(id, error);
    console.error(`${id}: ${error.message}`);
    console.log(JSON.stringify({ id, status: 'FAIL' }));
    process.exitCode = 1;
  }
}

async function run() {
  const db = new Client({
    host: process.env.DATABASE_HOST, port: Number(process.env.DATABASE_PORT),
    user: process.env.DATABASE_USER, password: process.env.DATABASE_PASS,
    database: process.env.DATABASE_NAME,
  });
  const api = await request.newContext({ baseURL: apiURL.href });
  const mock = await request.newContext({ baseURL: providerURL.href });
  const browser = await launchBrowser();
  const stores = [];
  const users = [];
  const register = async (label, role) => {
    const email = `${label}-${prefix}@example.test`;
    const res = await api.post('/user', { data: { email, password, role } });
    assert.equal(res.status(), 201);
    const user = await res.json();
    users.push(user.id);
    const login = await api.post('/auth/login', { data: { email, password } });
    assert.equal(login.status(), 201);
    return { email, ...user, token: (await login.json()).access_token };
  };
  async function open(token) {
    const context = await browser.newContext();
    if (token) await context.addInitScript(value => localStorage.setItem('token', value), token);
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin === webURL.origin || url.origin === apiURL.origin) return route.continue();
      if (url.origin === 'https://api.stripe.com' && url.pathname.startsWith('/browser/payment_intents/')) {
        const headers = { 'access-control-allow-origin': webURL.origin };
        try {
          const result = await mock.fetch(url.pathname, { method: route.request().method(), maxRetries: 0 });
          return route.fulfill({ status: result.status(), headers, body: await result.text() });
        } catch { return route.abort(); }
      }
      if (url.origin === 'https://js.stripe.com') {
        return route.fulfill({ contentType: 'application/javascript', body: stripeScript });
      }
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    return page;
  }
  async function fill(page, email) {
    // The signed-in profile may finish after the checkout form first becomes visible.
    // Wait for React to apply that profile before testing native input and validity.
    await page.waitForFunction(expected =>
      document.querySelector('input[name="email"]')?.value === expected, email);
    const values = {
      Név: 'Synthetic buyer', Email: email, Telefon: '0612345678',
      Irányítószám: '1234', Város: 'Budapest', Cím: 'Teszt utca 23.',
    };
    for (const [label, value] of Object.entries(values)) {
      const field = page.getByLabel(label, { exact: true });
      await field.fill(value);
      await field.blur();
      assert.equal(await field.inputValue(), value, 'Controlled checkout field: ' + label);
    }
  }
  async function inspect(orderId, productId) {
    return (await db.query(`SELECT status, invoice_attempt_state AS invoice, stripe_payment_intent_id AS intent,
      (SELECT stock FROM products WHERE id=$2) AS stock,
      (SELECT count(*)::int FROM order_items WHERE order_id=$1) AS items,
      (SELECT count(*)::int FROM product_reservations WHERE session_id=$1::text) AS reservations,
      (SELECT count(*)::int FROM checkout_attempts WHERE order_id=$1) AS attempts
      FROM orders WHERE id=$1`, [orderId, productId])).rows[0];
  }
  async function configure(options) {
    assert.ok((await mock.post('/fixture', { data: options })).ok());
  }
  const metrics = async () => (await (await mock.get('/fixture')).json());
  const go = (page, path) => page.goto(new URL(path, webURL).href);

  try {
    await db.connect();
    const owner = await register('payment-owner', 'store_owner');
    const buyer = await register('payment-buyer', 'user');
    const foreign = await register('payment-foreign', 'user');
    const clerk = await register('payment-clerk', 'user');
    const storeResponse = await api.post('/store', { headers: auth(owner.token), data: { name: `Payment fixture ${prefix}` } });
    assert.equal(storeResponse.status(), 201);
    const store = await storeResponse.json();
    stores.push(store.id);
    const team = `/store-team/store/${store.id}`;
    const grantFinancial = async name => {
      const grant = await api.post(`${team}/roles`, {
        headers: auth(owner.token), data: { name, canManageOrders: true },
      });
      assert.equal(grant.status(), 201);
      return grant.json();
    };
    const paymentGrant = await grantFinancial('Order reconciliation');
    const enrolled = await api.post(`${team}/members`, {
      headers: auth(owner.token), data: { email: clerk.email, roleId: paymentGrant.id },
    });
    assert.equal(enrolled.status(), 201);
    const clerkMembership = await enrolled.json();
    for (const [identifier, category, config] of [
      ['stripe-payment', 'payment', { destinationAccountId: 'acct_browserfixture' }],
      ['billingo-invoice', 'invoice', { apiKey: 'synthetic-browser-billingo', blockId: 1 }],
    ]) {
      const plugin = await db.query(`INSERT INTO plugins (id,name,version,sdk_version,identifier,category)
        VALUES ($1,$2,'1','1',$2,$3) ON CONFLICT(identifier) DO UPDATE SET identifier=excluded.identifier RETURNING id`,
      [randomUUID(), identifier, category]);
      await db.query('INSERT INTO installed_plugins(id,store_id,plugin_id,config) VALUES ($1,$2,$3,$4)',
        [randomUUID(), store.id, plugin.rows[0].id, config]);
    }
    const productResponse = await api.post(`/product/store/${store.id}`, {
      headers: auth(owner.token), data: { name: 'Fizetési próbatermék', price: 2500, stock: 12, categoryName: 'Helyi fizetési próba' },
    });
    assert.equal(productResponse.status(), 201);
    const product = await productResponse.json();
    const shopPath = `/shop/${store.slug}`;
    async function checkout(actor = buyer) {
      const page = await open(actor.token);
      await go(page, `${shopPath}/product/${product.id}`);
      await page.getByRole('button', { name: /Kosárba rakom/ }).click();
      await page.getByRole('link', { name: /Tovább a pénztárhoz/ }).click();
      await fill(page, actor.email);
      return page;
    }
    async function submit(page) {
      const button = page.getByRole('button', { name: /^Fizetés/ });
      const invalid = await button.evaluate(b => [...b.form.elements]
        .filter(field => field.willValidate && !field.validity.valid).map(field => field.name));
      assert.deepEqual(invalid, [], 'Native checkout validation blocked these fields: ' + invalid.join(','));
      const url = new URL('/order', apiURL).href;
      const [response] = await Promise.all([
        page.waitForResponse(r => r.request().method() === 'POST' && r.url() === url),
        page.waitForRequest(r => r.method() === 'POST' && r.url() === url),
        button.click(),
      ]);
      assert.equal(response.status(), 201);
      return response.json();
    }
    async function card(page) {
      await page.getByRole('button', { name: 'Kártya', exact: true }).click();
      await page.getByLabel('Szintetikus kártyajelölő').fill('fixture');
    }

    let settled;
    await scenario('H-CHECKOUT-VALIDATION', async () => {
      const page = await checkout();
      const submit = page.getByRole('button', { name: /^Fizetés/ });
      let requests = 0;
      page.on('request', req => {
        if (req.method() === 'POST' && req.url() === new URL('/order', apiURL).href) requests++;
      });
      const invalid = [
        ['Név', '', 'valueMissing'],
        ['Email', 'invalid-address', 'typeMismatch'],
        ['Telefon', '', 'valueMissing'],
        ['Irányítószám', 'abcd', 'patternMismatch'],
        ['Város', '', 'valueMissing'],
        ['Cím', '', 'valueMissing'],
        ['Név', '   ', 'patternMismatch'],
        ['Telefon', '   ', 'patternMismatch'],
        ['Város', '   ', 'patternMismatch'],
        ['Cím', '   ', 'patternMismatch'],
      ];
      for (const [label, value, reason] of invalid) {
        const input = page.getByLabel(label, { exact: true });
        const valid = await input.inputValue();
        await input.fill(value);
        assert.equal(await input.inputValue(), value, label + ': test value');
        await submit.click();
        assert.equal(await input.evaluate((element, reason) => element.validity[reason], reason), true, label + ': ' + reason);
        // Browser-native focus transfer can finish after the click promise resolves.
        await page.waitForFunction(field => document.activeElement === field, await input.elementHandle());
        assert.equal(await input.evaluate(element => document.activeElement === element), true);
        await input.fill(valid);
        assert.equal(await input.evaluate(element => element.validity.valid), true, label + ': restored');
      }
      assert.equal(requests, 0);
      assert.equal((await db.query('SELECT count(*)::int AS count FROM orders WHERE store_id=$1', [store.id])).rows[0].count, 0);
      await page.context().close();
    });

    await scenario('H-STRIPE-MOCK:delayed-and-duplicate', async () => {
      await configure({ delayed: true });
      const before = await metrics();
      const page = await checkout();
      await card(page);
      const order = await submit(page);
      await page.waitForURL('**/customer/dashboard');
      const pending = await inspect(order.id, product.id);
      assert.equal(pending.status, 'PENDING');
      assert.equal(pending.reservations, 1);
      assert.equal(pending.stock, 12);
      const event = `/browser/payment_intents/${pending.intent}/event`;
      for (const status of ['succeeded', 'succeeded', 'requires_payment_method', 'canceled']) {
        assert.ok((await mock.post(event, { data: { status } })).ok());
      }
      settled = order;
      const after = await inspect(order.id, product.id);
      assert.deepEqual({ ...after, intent: undefined }, {
        status: 'PROCESSING', invoice: 'ISSUED', stock: 11, items: 1, reservations: 0, attempts: 1, intent: undefined,
      });
      const end = await metrics();
      assert.equal(end.intents - before.intents, 1);
      assert.equal(end.documents - before.documents, 1);
      await page.context().close();
    });

    await scenario('H-CUSTOMER-FOREIGN', async () => {
      assert.ok(settled);
      const page = await open(foreign.token);
      const response = page.waitForResponse(res => new URL(res.url()).pathname === `/order/${settled.id}`);
      await go(page, `/customer/orders/${settled.id}`);
      assert.equal((await response).status(), 403);
      await page.getByText('A rendelés nem található!', { exact: true }).waitFor();
      assert.equal(await page.getByText(buyer.email, { exact: true }).count(), 0);
      await page.context().close();
    });

    await scenario('H-CHECKOUT-RELOAD', async () => {
      await configure({ outcome: 'interrupted' });
      const before = await metrics();
      const page = await checkout();
      await card(page);
      const first = await submit(page);
      await page.getByRole('alert').filter({ hasText: /Megszakadt a kapcsolat/ }).waitFor();
      const pending = await inspect(first.id, product.id);
      assert.equal(pending.reservations, 1);
      await page.reload();
      await fill(page, buyer.email);
      await card(page);
      await configure({});
      const second = await submit(page);
      await page.waitForURL('**/customer/dashboard');
      assert.equal(second.id, first.id);
      const final = await inspect(first.id, product.id);
      assert.equal(final.stock, pending.stock - 1);
      assert.equal(final.attempts, 1);
      assert.equal(final.reservations, 0);
      assert.equal((await metrics()).intents - before.intents, 1);
      await page.context().close();
    });

    await scenario('H-STRIPE-MOCK:declined-and-reconciled', async () => {
      await configure({ outcome: 'requires_payment_method' });
      const before = await metrics();
      const page = await checkout();
      await card(page);
      const order = await submit(page);
      await page.getByRole('alert').filter({ hasText: /szintetikus fizetést elutasították/ }).waitFor();
      const pending = await inspect(order.id, product.id);
      assert.equal(pending.status, 'PENDING');
      assert.equal(pending.reservations, 1);
      const path = `/order/${order.id}/reconcile-payment?storeId=${store.id}`;
      const active = await api.post(path, { headers: auth(owner.token) });
      assert.equal(active.status(), 201);
      assert.equal((await active.json()).state, 'ACTIVE');
      await db.query("UPDATE orders SET payment_attempt_expires_at = now() - interval '1 minute' WHERE id = $1", [order.id]);
      const afterExpiry = await metrics();
      const blocked = await api.post(path, { headers: auth(foreign.token) });
      assert.equal(blocked.status(), 403);
      assert.deepEqual(await metrics(), afterExpiry);
      assert.deepEqual(await inspect(order.id, product.id), pending);
      for (const actor of [clerk, owner]) {
        const response = await api.post(path, { headers: auth(actor.token) });
        assert.equal(response.status(), 201);
        assert.equal((await response.json()).state, 'CANCELLED');
      }
      const cancelled = await inspect(order.id, product.id);
      assert.equal(cancelled.status, 'CANCELLED');
      assert.equal(cancelled.reservations, 0);
      assert.equal(cancelled.stock, pending.stock);
      assert.equal((await metrics()).documents, before.documents);
      assert.equal((await metrics()).cancellations - afterExpiry.cancellations, 1);
      await page.context().close();
    });

    await scenario('H-STRIPE-MOCK:lost-order-response', async () => {
      await configure({});
      const before = await metrics();
      const page = await checkout();
      await card(page);
      const orderURL = new URL('/order', apiURL).href;
      let saved;
      let key;
      await page.route(orderURL, async route => {
        if (route.request().method() !== 'POST') return route.fallback();
        key = route.request().headers()['idempotency-key'];
        const result = await route.fetch();
        assert.equal(result.status(), 201);
        saved = (await result.json()).id;
        await route.abort();
      }, { times: 1 });
      await page.getByRole('button', { name: /^Fizetés/ }).click();
      await page.getByRole('alert').filter({ hasText: /Megszakadt a kapcsolat/ }).waitFor();
      assert.ok(saved && key);
      const pending = await inspect(saved, product.id);
      assert.equal(pending.status, 'PENDING');
      const sent = page.waitForRequest(req => req.method() === 'POST' && req.url() === orderURL);
      const replay = await submit(page);
      assert.equal((await sent).headers()['idempotency-key'], key);
      assert.equal(replay.id, saved);
      await page.waitForURL('**/customer/dashboard');
      const completed = await inspect(saved, product.id);
      assert.equal(completed.attempts, 1);
      assert.equal(completed.stock, pending.stock - 1);
      assert.equal(completed.reservations, 0);
      assert.equal((await metrics()).documents - before.documents, 1);
      await page.context().close();
    });

    for (const storageFailure of [false, true]) await scenario(storageFailure
      ? 'H-BILLING-MOCK:local-write-failure' : 'H-BILLING-MOCK:manual-delivery-and-reconciliation', async () => {
      await configure({ invoiceOutcome: storageFailure ? 'succeeded' : 'lost-document-response' });
      const before = await metrics();
      const buyerPage = await checkout();
      await buyerPage.getByRole('button', { name: 'Utánvét', exact: true }).click();
      const order = await submit(buyerPage);
      await buyerPage.waitForURL('**/customer/dashboard');
      const ownerPage = await open(owner.token);
      await go(ownerPage, `/stores/${store.id}/orders/${order.id}`);
      await ownerPage.getByRole('checkbox', { name: /Igazolom a kézbesítést/ }).check();
      const trigger = 'fixture_invoice_write_' + prefix;
      if (storageFailure) {
        assert.match(order.id, /^[a-f0-9-]{36}$/);
        await db.query(`CREATE FUNCTION ${trigger}() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            IF NEW.id::text = TG_ARGV[0] AND NEW.invoice_attempt_state = 'ISSUED' THEN
              RAISE EXCEPTION 'synthetic local persistence failure';
            END IF;
            RETURN NEW;
          END $$`);
        await db.query(`CREATE TRIGGER ${trigger} BEFORE UPDATE ON orders FOR EACH ROW
          EXECUTE FUNCTION ${trigger}('${order.id}')`);
      }
      try {
        await ownerPage.getByRole('button', { name: 'Kézbesítés igazolása' }).click();
        await ownerPage.getByRole('status').filter({ hasText: /kézbesítés rögzítve/ }).waitFor();
      } finally {
        if (storageFailure) {
          await db.query(`DROP TRIGGER ${trigger} ON orders`);
          await db.query(`DROP FUNCTION ${trigger}()`);
        }
      }
      const ambiguous = await inspect(order.id, product.id);
      assert.equal(ambiguous.status, 'DELIVERED');
      assert.equal(ambiguous.invoice, 'RECONCILIATION_REQUIRED');
      const documentId = String(101 + before.documents);
      const retry = await api.post(`/order/${order.id}/retry-invoice`, { headers: auth(owner.token) });
      assert.equal(retry.status(), 409);
      const recovered = await api.post(`/order/${order.id}/reconcile-invoice`, {
        headers: auth(owner.token), data: { documentId },
      });
      assert.equal(recovered.status(), 200);
      assert.equal((await inspect(order.id, product.id)).invoice, 'ISSUED');
      assert.equal((await metrics()).documents - before.documents, 1);
      await buyerPage.context().close();
      await ownerPage.context().close();
    });
    await scenario('H-ORDER-DELIVERY', async () => {
      await configure({});
      const before = await metrics();
      const buyerPage = await checkout();
      await buyerPage.getByRole('button', { name: 'Utánvét', exact: true }).click();
      const order = await submit(buyerPage);
      await buyerPage.waitForURL('**/customer/dashboard');
      const ownerPage = await open(owner.token);
      await go(ownerPage, `/stores/${store.id}/orders/${order.id}`);
      await ownerPage.getByText('Feldolgozás alatt', { exact: true }).waitFor();
      const send = async status => assert.equal((await mock.post('/fixture/logistics', {
        data: { storeId: store.id, orderId: order.id, status },
      })).status(), 201);
      await send('SHIPPED');
      await ownerPage.reload();
      await ownerPage.getByText('Kiszállítva', { exact: true }).waitFor();
      await send('DELIVERED');
      await send('DELIVERED');
      await ownerPage.reload();
      await ownerPage.getByText('Kézbesítve', { exact: true }).waitFor();
      const delivered = await inspect(order.id, product.id);
      assert.equal(delivered.status, 'DELIVERED');
      assert.equal(delivered.invoice, 'ISSUED');
      assert.equal((await metrics()).documents - before.documents, 1);
      await buyerPage.context().close();
      await ownerPage.context().close();
    });

    await scenario('H-BILLING-MOCK:safe-retry', async () => {
      await configure({ invoiceOutcome: 'partner-error' });
      const before = await metrics();
      const buyerPage = await checkout();
      await buyerPage.getByRole('button', { name: 'Utánvét', exact: true }).click();
      const order = await submit(buyerPage);
      await buyerPage.waitForURL('**/customer/dashboard');
      const clerkPage = await open(clerk.token);
      await go(clerkPage, `/stores/${store.id}/orders/${order.id}`);
      await clerkPage.getByRole('checkbox', { name: /Igazolom a kézbesítést/ }).check();
      await clerkPage.getByRole('button', { name: 'Kézbesítés igazolása' }).click();
      await clerkPage.getByRole('status').filter({ hasText: /kézbesítés rögzítve/ }).waitFor();
      const retryable = await inspect(order.id, product.id);
      assert.equal(retryable.invoice, 'RETRYABLE');
      assert.equal((await metrics()).documents, before.documents);
      await configure({});
      assert.equal((await api.delete(`${team}/roles/${paymentGrant.id}`, { headers: auth(owner.token) })).status(), 200);
      const retryPath = `/order/${order.id}/retry-invoice`;
      const beforeDenied = await metrics();
      assert.equal((await api.post(retryPath, { headers: auth(clerk.token) })).status(), 403);
      assert.deepEqual(await metrics(), beforeDenied);
      assert.deepEqual(await inspect(order.id, product.id), retryable);
      assert.equal((await api.delete(`${team}/members/${clerkMembership.id}`, { headers: auth(owner.token) })).status(), 200);
      assert.equal((await api.post(retryPath, { headers: auth(clerk.token) })).status(), 403);
      assert.deepEqual(await metrics(), beforeDenied);
      const regrant = await grantFinancial('Invoice retry');
      const reinstated = await api.post(`${team}/members`, {
        headers: auth(owner.token), data: { email: clerk.email, roleId: regrant.id },
      });
      assert.equal(reinstated.status(), 201);
      const response = await api.post(retryPath, { headers: auth(clerk.token) });
      assert.equal(response.status(), 200);
      assert.equal((await inspect(order.id, product.id)).invoice, 'ISSUED');
      assert.equal((await metrics()).documents - before.documents, 1);
      await buyerPage.context().close();
      await clerkPage.context().close();
    });
  } finally {
    await browser.close();
    try {
      for (const id of stores) {
        await db.query('DELETE FROM webhook_events WHERE order_id IN (SELECT id FROM orders WHERE store_id=$1)', [id]);
        await db.query('DELETE FROM checkout_attempts WHERE order_id IN (SELECT id FROM orders WHERE store_id=$1)', [id]);
        await db.query('DELETE FROM product_reservations WHERE session_id IN (SELECT id::text FROM orders WHERE store_id=$1)', [id]);
        await db.query('DELETE FROM orders WHERE store_id=$1', [id]);
        await db.query('DELETE FROM installed_plugins WHERE store_id=$1', [id]);
        await db.query('DELETE FROM stores WHERE id=$1', [id]);
      }
      for (const id of users) await db.query('DELETE FROM users WHERE id=$1', [id]);
    } finally {
      await db.end();
      await api.dispose();
      await mock.dispose();
    }
  }
}

run().catch(error => {
  reportBrowserFailure('browser-payment-acceptance', error);
  console.error(error.message);
  process.exitCode = 1;
});
