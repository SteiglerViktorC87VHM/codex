const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { request } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const { launchBrowser, reportBrowserFailure } = require('./browser-engine.cjs');

const web = new URL(process.env.SMOKE_WEB_URL);
const api = new URL(process.env.SMOKE_API_URL);
const mail = new URL(process.env.SMOKE_MAILPIT_URL);
for (const url of [web, api, mail]) assert.ok(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname));
assert.equal(process.env.SMOKE_SYNTHETIC_DB, 'yes');

let checkpoint = 'setup';
function annotate(error) {
  if (process.env.GITHUB_ACTIONS !== 'true') return;
  const summary = String(error).split('\n').slice(0, 7).join(' ')
    .replace(/https?:\/\/[^\s)]+/g, '[URL]').slice(0, 500);
  const escape = value => value.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  console.log(`::error title=OAuth browser checkpoint::${escape(`${process.env.SMOKE_BROWSER ?? 'chromium'} ${checkpoint}: ${summary}`)}`);
}
process.on('uncaughtExceptionMonitor', annotate);


function redirectFixture(route, callback) {
  // WebKit's interception API only supports fulfilling non-redirect responses.
  const destination = JSON.stringify(callback.href).replaceAll('<', '\\u003c');
  return route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><meta name="referrer" content="no-referrer"><script>location.replace(${destination});</script>`,
  });
}

async function run() {
  const calls = await request.newContext({ baseURL: api.href });
  const ownerEmail = `oauth-browser-${randomUUID()}@example.test`;
  const email = `oauth-browser-${randomUUID()}@gmail.com`;
  const password = randomUUID();
  checkpoint = 'create fixture owner';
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
  const buyerTokens = [];
  const mailbox = await request.newContext({ baseURL: mail.href });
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
      return redirectFixture(route, callback);
    });
    const page = await context.newPage();
    checkpoint = 'load checkout';
    await page.goto(new URL(path, web).href);
    const connect = page.getByRole('button', { name: 'Folytatás Google-fiókkal' });
    await page.getByRole('textbox', { name: 'Név', exact: true }).fill('Próba Vevő');
    await page.getByRole('textbox', { name: 'Irányítószám' }).fill('1234');
    checkpoint = 'cancel Google authorization';
    await connect.click();
    await page.getByRole('alert').filter({ hasText: 'megszakadt' }).waitFor();
    assert.equal(new URL(page.url()).search, '');
    checkpoint = 'restore canceled checkout';
    await page.getByRole('link', { name: 'Vissza' }).click();
    await page.waitForURL(new URL(path, web).href);
    await page.waitForFunction(() => document.querySelector('input[name=name]')?.value === 'Próba Vevő');
    checkpoint = 'complete Google checkout authorization';
    cancel = false;
    await connect.click();
    await page.waitForURL(new URL(path, web).href);
    await page.waitForFunction(() => localStorage.getItem('token') && document.querySelector('input[name=zip]')?.value === '1234');
    buyerTokens.push(await page.evaluate(() => localStorage.getItem('token')));
    assert.equal(await page.evaluate(key => localStorage.getItem(key), cartKey), cart);
    assert.equal(await page.getByRole('textbox', { name: 'Név', exact: true }).inputValue(), 'Próba Vevő');
    checkpoint = 'load Google profile';
    await page.goto(new URL('/customer/profile', web).href);
    await page.getByText('Google · Összekapcsolva').waitFor();
    await page.getByRole('button', { name: 'Google leválasztása' }).click();
    await page.getByRole('alert').filter({ hasText: 'Legalább egy' }).waitFor();
    console.log('PASS: Google mock provider, cancellation, checkout/cart retention, buyer profile and last-method protection');

    for (const [provider, providerLabel, pattern] of [
      ['microsoft', 'Microsoft', 'https://login.microsoftonline.com/*/oauth2/v2.0/authorize?*'],
      ['facebook', 'Facebook', 'https://www.facebook.com/*/dialog/oauth?*'],
    ]) {
      checkpoint = `register with ${provider}`;
      const account = `oauth-browser-${provider}-${randomUUID()}@example.test`;
      const subject = randomUUID();
      const session = await browser.newContext();
      try {
        await session.route(pattern, async route => {
          const authorization = new URL(route.request().url());
          const callback = new URL(authorization.searchParams.get('redirect_uri'));
          assert.equal(callback.href, new URL(`/auth/external/callback/${provider}`, web).href);
          callback.searchParams.set('state', authorization.searchParams.get('state'));
          callback.searchParams.set('code', Buffer.from(JSON.stringify({
            subject, email: account, nonce: authorization.searchParams.get('nonce'),
            callback: callback.origin + callback.pathname, challenge: authorization.searchParams.get('code_challenge'),
          })).toString('base64url'));
          return redirectFixture(route, callback);
        });
        const signup = await session.newPage();
        await signup.goto(new URL('/login?mode=register&returnTo=%2Fcustomer%2Fprofile', web).href);
        await signup.getByRole('button', { name: `Folytatás ${providerLabel}-fiókkal` }).click();
        const field = signup.getByRole('textbox', { name: 'E-mail-cím megerősítése' });
        await field.waitFor();
        assert.equal(await field.inputValue(), account);
        assert.equal(await signup.evaluate(() => localStorage.getItem('token')), null);
        checkpoint = `send ${provider} confirmation email`;
        await signup.getByRole('button', { name: 'Kód küldése' }).click();
        const confirmation = signup.getByRole('textbox', { name: 'Megerősítő kód' });
        await confirmation.waitFor();
        let code;
        const deadline = Date.now() + 8000;
        while (!code && Date.now() < deadline) {
          const { messages } = await (await mailbox.get('/api/v1/messages')).json();
          const item = messages.find(message => message.To.some(to => to.Address === account));
          if (item) {
            const { Text } = await (await mailbox.get('/api/v1/message/' + item.ID)).json();
            code = Text.match(/\b[0-9]{8}\b/)?.[0];
          }
          if (!code) await new Promise(resolve => setTimeout(resolve, 150));
        }
        assert.ok(code, 'The fixture mailbox received the confirmation code');
        checkpoint = `finish ${provider} mailbox confirmation`;
        await confirmation.fill(code);
        await signup.getByRole('button', { name: 'Megerősítés' }).click();
        await signup.waitForURL(new URL('/customer/profile', web).href);
        buyerTokens.push(await signup.evaluate(() => localStorage.getItem('token')));
        await signup.getByText(`${providerLabel} · Összekapcsolva`).waitFor();
        console.log(`PASS: ${providerLabel} mock provider and SMTP-confirmed account creation`);
      } finally { await session.close(); }
    }
  } finally {
    await browser.close();
    for (const buyerToken of buyerTokens.filter(Boolean)) {
      const claims = JSON.parse(Buffer.from(buyerToken.split('.')[1], 'base64url').toString());
      await calls.delete(`/user/${claims.sub}`, { headers: { Authorization: `Bearer ${buyerToken}` } });
    }
    await calls.delete(`/store/${store.id}`, { headers });
    await calls.delete(`/user/${owner.id}`, { headers });
    await calls.dispose();
    await mailbox.dispose();
  }
}

run().catch(error => { annotate(error); reportBrowserFailure('oauth', error); console.error(error); process.exitCode = 1; });
