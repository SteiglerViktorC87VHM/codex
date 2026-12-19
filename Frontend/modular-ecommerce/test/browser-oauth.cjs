const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { request } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const { launchBrowser } = require('./browser-engine.cjs');

const web = new URL(process.env.SMOKE_WEB_URL);
const api = new URL(process.env.SMOKE_API_URL);
for (const url of [web, api]) assert.ok(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname));
assert.equal(process.env.SMOKE_SYNTHETIC_DB, 'yes');

async function run() {
  const calls = await request.newContext({ baseURL: api.href });
  const ownerEmail = `oauth-browser-${randomUUID()}@example.test`;
  const email = `oauth-browser-${randomUUID()}@gmail.com`;
  const password = randomUUID();
  const response = await calls.post('/user', { data: { email: ownerEmail, password, role: 'store_owner' } });
  assert.equal(response.status(), 201);
  const owner = await response.json();
  const login = await calls.post('/auth/login', { data: { email: ownerEmail, password } });
  assert.equal(login.status(), 201);
  const headers = { Authorization: `Bearer ${(await login.json()).access_token}` };
  const creation = await calls.post('/store', { headers, data: { name: `OAuth bolt ${randomUUID()}` } });
  assert.equal(creation.status(), 201);
  const store = await creation.json();
  const path = `/shop/${store.slug}/checkout`;
  const cartKey = `cart_${store.slug}`;
  const cart = JSON.stringify([{ product: { id: randomUUID(), name: 'OAuth próbakosár', price: 1800 }, quantity: 2 }]);
  const subject = randomUUID();
  const browser = await launchBrowser();
  let buyerToken;
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 900 } });
    await context.addInitScript(({ cartKey, cart }) => {
      if (!sessionStorage.getItem('cart-fixture')) {
        localStorage.setItem(cartKey, cart);
        sessionStorage.setItem('cart-fixture', '1');
      }
    }, { cartKey, cart });
    let cancel = true;
    await context.route('https://accounts.google.com/o/oauth2/v2/auth?*', async route => {
      const current = new URL(route.request().url());
      const callback = new URL(current.searchParams.get('redirect_uri'));
      assert.equal(callback.origin, web.origin);
      callback.searchParams.set('state', current.searchParams.get('state'));
      if (cancel) callback.searchParams.set('error', 'access_denied');
      else callback.searchParams.set('code', Buffer.from(JSON.stringify({
        subject, email, nonce: current.searchParams.get('nonce'), callback: callback.origin + callback.pathname,
        challenge: current.searchParams.get('code_challenge'),
      })).toString('base64url'));
      return route.fulfill({ status: 302, headers: { location: callback.href } });
    });
    const page = await context.newPage();
    await page.goto(new URL(path, web).href);
    const connect = page.getByRole('button', { name: 'Folytatás Google-fiókkal' });
    await page.getByRole('textbox', { name: 'Név', exact: true }).fill('Próba Vevő');
    await page.getByRole('textbox', { name: 'Irányítószám' }).fill('1234');
    await connect.click();
    await page.getByRole('alert').filter({ hasText: 'megszakadt' }).waitFor();
    assert.equal(new URL(page.url()).search, '');
    await page.getByRole('link', { name: 'Vissza' }).click();
    await page.waitForURL(new URL(path, web).href);
    await page.waitForFunction(() => document.querySelector('input[name=name]')?.value === 'Próba Vevő');
    cancel = false;
    await connect.click();
    await page.waitForURL(new URL(path, web).href);
    await page.waitForFunction(() => localStorage.getItem('token') && document.querySelector('input[name=zip]')?.value === '1234');
    buyerToken = await page.evaluate(() => localStorage.getItem('token'));
    assert.equal(await page.evaluate(key => localStorage.getItem(key), cartKey), cart);
    assert.equal(await page.getByRole('textbox', { name: 'Név', exact: true }).inputValue(), 'Próba Vevő');
    await page.goto(new URL('/customer/profile', web).href);
    await page.getByText('Google · Összekapcsolva').waitFor();
    await page.getByRole('button', { name: 'Google leválasztása' }).click();
    await page.getByRole('alert').filter({ hasText: 'Legalább egy' }).waitFor();
    console.log('PASS: Google mock provider, cancellation, checkout/cart retention, buyer profile and last-method protection');
  } finally {
    await browser.close();
    if (buyerToken) {
      const claims = JSON.parse(Buffer.from(buyerToken.split('.')[1], 'base64url').toString());
      await calls.delete(`/user/${claims.sub}`, { headers: { Authorization: `Bearer ${buyerToken}` } });
    }
    await calls.delete(`/store/${store.id}`, { headers });
    await calls.delete(`/user/${owner.id}`, { headers });
    await calls.dispose();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
