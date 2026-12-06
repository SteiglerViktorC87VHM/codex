const assert = require('node:assert/strict');
const { request } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const { launchBrowser, reportBrowserFailure } = require('./browser-engine.cjs');
const { randomUUID } = require('node:crypto');

const apiURL = process.env.SMOKE_API_URL || 'http://localhost:3500';
const webURL = process.env.SMOKE_WEB_URL || 'http://localhost:3501';
const apiOrigin = new URL(apiURL).origin;
const webOrigin = new URL(webURL).origin;
for (const url of [apiURL, webURL]) {
  assert.ok(['localhost', '127.0.0.1'].includes(new URL(url).hostname), 'Use isolated loopback services');
}
assert.equal(process.env.SMOKE_SYNTHETIC_DB, 'yes', 'Use a dedicated synthetic database. This suite writes fixtures.');

const diagnosticPath = url => url.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ':id')
  .replace(/[^a-zA-Z0-9/_.:-]/g, '');

(async () => {
  const api = await request.newContext({ baseURL: apiURL });
  const browser = await launchBrowser();
  const pageErrors = [];
  const reportedPageErrors = new Set();
  const openPage = async (options, context = undefined) => {
    const pageContext = context ?? await browser.newContext(options);
    const page = await pageContext.newPage();
    page.on('pageerror', error => {
      pageErrors.push(error.message.split('\n')[0]);
      if (process.env.GITHUB_ACTIONS !== 'true') return;
      const path = diagnosticPath(new URL(page.url()));
      const kind = /^Fetch API cannot load\b/.test(error.message) || /^Fetch API cannot load\b/.test(error.name)
        ? 'Fetch API cannot load' : error.name.replace(/[^a-zA-Z0-9 ]/g, '').slice(0, 40);
      const resource = `${error.name}:${error.message}`.match(/https?:\s*\/\/[^\s'"]+/)?.[0];
      const url = resource && URL.parse(resource);
      const source = url?.origin === apiOrigin ? 'API' : url?.origin === webOrigin ? 'frontend' : '';
      const target = source ? ` (${source} ${diagnosticPath(url)})` : '';
      const label = `${kind} on ${path}${target}`;
      if (reportedPageErrors.has(label)) return;
      reportedPageErrors.add(label);
      console.error(`::error title=Functional page error::${label}`);
    });
    return page;
  };
  const email = `browser-${randomUUID()}@example.test`;
  const password = 'Local-browser-password';
  try {
    const page = await openPage({ viewport: { width: 1280, height: 900 } });
    const home = await page.goto(webURL);
    if (process.env.SMOKE_CSP_ENFORCE === 'yes') {
      const csp = await home.headerValue('Content-Security-Policy');
      assert.ok(csp?.includes("script-src-attr 'none'"));
      assert.ok(csp?.includes("object-src 'none'"));
    }
    await page.getByRole('link', { name: 'Regisztráció' }).click();
    await page.getByRole('button', { name: 'Fiók létrehozása' }).waitFor();
    console.log('Registration entry opens the existing form');
    await page.getByLabel('Felhasználónév').fill(`owner-${randomUUID()}`);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Jelszó', { exact: true }).fill(password);
    await page.getByRole('button', { name: /Eladó/ }).click();
    const registration = page.waitForResponse(response =>
      new URL(response.url()).pathname === '/user' && response.request().method() === 'POST');
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Fiók létrehozása' }).click();
    assert.equal((await registration).status(), 201);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Jelszó', { exact: true }).fill(password);
    const ownerStores = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.origin === apiOrigin && url.pathname === '/store/my-stores';
    });
    await page.getByRole('button', { name: 'Bejelentkezés', exact: true }).click();
    await page.waitForURL('**/stores');
    assert.equal((await ownerStores).status(), 200);
    const token = await page.evaluate(() => localStorage.getItem('token'));
    const headers = { Authorization: `Bearer ${token}` };
    await page.getByRole('button', { name: '+ Új bolt' }).click();
    await page.getByLabel(/Áruház neve/).fill(`Browser shop ${randomUUID()}`);
    const creation = page.waitForResponse(response =>
      new URL(response.url()).pathname === '/store' && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Bolt létrehozása' }).click();
    const created = await creation;
    assert.equal(created.status(), 201);
    const store = await created.json();
    await page.getByRole('article', { name: store.name }).getByTitle('Bolt szerkesztése').click();
    const editedName = `${store.name} edited`;
    await page.getByLabel('Bolt neve').fill(editedName);
    await page.getByRole('button', { name: 'Módosítások mentése' }).click();
    await page.waitForURL('**/stores');
    await page.getByRole('article', { name: editedName }).waitFor();
    assert.equal((await (await api.get(`/store/${store.id}`)).json()).name, editedName);
    console.log('Owner registered and created and edited a store through the browser.');
    const product = await api.post(`/product/store/${store.id}`, { headers, data: { name: 'Browser Product', categoryName: 'Browser category', stock: 2, price: 1500 } });
    assert.equal(product.status(), 201);
    const item = await product.json();
    const storeSummary = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.origin === new URL(apiURL).origin && url.pathname === `/store/${store.id}` &&
        url.searchParams.get('includeProducts') === 'false';
    });
    await page.goto(`${webURL}/stores/${store.id}/builder`);
    assert.deepEqual((await (await storeSummary).json()).products, []);
    await page.getByRole('link', {name: 'Store Builder'}).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Menü', exact: true }).click();
    await page.getByRole('button', { name: 'Menü bezárása' }).click();
    const addTitle = page.getByRole('button', { name: /Főcím \(Hero\)/ });
    await addTitle.focus();
    await addTitle.press('Enter');
    assert.equal(await page.getByRole('region', { name: 'Szerkesztési beállítások' }).evaluate(el => document.activeElement === el), true);
    await page.getByRole('heading', { name: 'Új Főcím' }).waitFor();
    await page.getByRole("button", { name: /Blokkok/ }).click();
    await page.getByRole('button', { name: /Termék ?[Rr]ács/ }).click();
    const picker = page.getByRole('group', { name: /Megjelenítendő termékek/ });
    await picker.getByRole('checkbox', { name: item.name, exact: true }).check();
    await page.getByRole('heading', { name: item.name, exact: true }).waitFor();
    await picker.getByRole('searchbox').fill('No such fixture product');
    await picker.getByText('Nincs találat.').waitFor();
    assert.match(await picker.locator('legend').textContent(), /1 kiválasztva/);
    await page.getByRole('heading', { name: item.name, exact: true }).waitFor();
    await picker.getByRole('searchbox').fill(item.name);
    assert.equal(await picker.getByRole('checkbox', { name: item.name, exact: true }).isChecked(), true);
    const save = page.getByRole('button', { name: 'MENTÉS ADATBÁZISBA' });
    await page.route('**/component/store/*/builder', route => route.abort());
    await save.click();
    await page.getByRole('alert').filter({ hasText: 'Megszakadt a kapcsolat' }).waitFor();
    await page.getByRole('heading', { name: 'Új Főcím' }).waitFor();
    await page.unroute('**/component/store/*/builder');
    await save.click();
    await page.getByRole('status').filter({ hasText: 'sikeresen mentve' }).waitFor();
    await page.goto(`${webURL}/shop/${store.slug}`);
    await page.getByRole('heading', { name: 'Új Főcím' }).waitFor();
    await page.getByRole('heading', { name: item.name, exact: true }).waitFor();
    console.log('Mobile builder saved a keyboard-added block and a product selection that survived a different search.');
    const guest = await openPage({ viewport: { width: 390, height: 844 } });
    await guest.route("https://js.stripe.com/**", route => route.abort());
    const detailPaths = [];
    const recordDetailRequest = req => {
      const url = new URL(req.url());
      if (url.origin === new URL(apiURL).origin && /^\/(store|product)\//.test(url.pathname)) {
        detailPaths.push(url.pathname + url.search);
      }
    };
    guest.on('request', recordDetailRequest);
    await guest.goto(`${webURL}/shop/${store.slug}/product/${item.id}`);
    await guest.getByRole('button', { name: /Kosárba rakom/ }).click();
    guest.off('request', recordDetailRequest);
    assert.deepEqual(detailPaths, [`/store/by-slug/${store.slug}?productId=${item.id}`]);
    await guest.getByRole('link', { name: /Tovább a pénztárhoz/ }).click();
    await guest.getByRole('heading', { name: 'Pénztár' }).waitFor();
    const guestEmail = `guest-${randomUUID()}@example.test`;
    for (const [label, value] of Object.entries({
      Név: 'Sample guest', Email: guestEmail, Telefon: '0612345678',
      Irányítószám: '1234', Város: 'Budapest', Cím: 'Teszt utca 1.',
    })) await guest.getByLabel(label, { exact: true }).fill(value);
    const shippingAddress = guest.getByLabel('Cím', { exact: true });
    await shippingAddress.fill('   ');
    await guest.getByRole('button', { name: /^Fizetés/ }).click();
    assert.ok(await shippingAddress.evaluate(field => field.validity.patternMismatch && field === document.activeElement));
    await shippingAddress.fill('Teszt utca 1.');
    await guest.getByRole('button', { name: 'Kártya', exact: true }).click();
    await guest.getByRole('button', { name: /^Fizetés/ }).click();
    await guest.getByRole('alert').filter({ hasText: 'A kártyás fizetés jelenleg nem érhető el' }).waitFor();
    await guest.getByRole('button', { name: 'Utánvét', exact: true }).click();
    let interruptedKey;
    await guest.route(`${apiURL}/order`, route => {
      interruptedKey = route.request().headers()['idempotency-key'];
      return route.abort();
    });
    await guest.getByRole('button', { name: /^Fizetés/ }).click();
    await guest.getByRole('alert').filter({hasText:'Megszakadt a kapcsolat'}).waitFor();
    assert.ok(interruptedKey);
    await guest.unroute(`${apiURL}/order`);
    const repriced = await api.patch(`/product/${item.id}?storeId=${store.id}`, { headers, data: { price: 1600 } });
    assert.equal(repriced.status(), 200);
    const conflict = guest.waitForResponse(response => response.url() === `${apiURL}/order` && response.status() === 409);
    await guest.getByRole('button', { name: /^Fizetés/ }).click();
    await conflict;
    await guest.getByText('Az összeg megváltozott.', { exact: false }).waitFor();
    let orderCommittedWithoutResponse;
    await guest.route(`${apiURL}/order`, async route => {
      if (route.request().method() !== 'POST') return route.continue();
      const response = await route.fetch();
      assert.equal(response.status(), 201);
      orderCommittedWithoutResponse = (await response.json()).id;
      await route.abort();
    });
    await guest.getByRole('button', { name: /^Fizetés/ }).click();
    await guest.getByRole('alert').filter({ hasText: 'Megszakadt a kapcsolat' }).waitFor();
    assert.ok(orderCommittedWithoutResponse);
    await guest.unroute(`${apiURL}/order`);
    const order = guest.waitForResponse(response =>
      response.url() === `${apiURL}/order` && response.request().method() === 'POST');
    let orderRequests = 0;
    guest.on('request', request => {
      if (request.url() === `${apiURL}/order` && request.method() === 'POST') {
        orderRequests++;
        assert.equal(request.headers()['idempotency-key'], interruptedKey);
      }
    });
    await guest.getByRole('button', { name: /^Fizetés/ }).evaluate(button => {
      button.click();
      button.click();
    });
    const createdOrder = await order;
    assert.equal(createdOrder.status(), 201);
    const { id: orderId } = await createdOrder.json();
    assert.equal(orderId, orderCommittedWithoutResponse);
    const storedOrder = await api.get(`/order/${orderId}`, { headers });
    assert.equal(storedOrder.status(), 200);
    assert.equal(Number((await storedOrder.json()).total), 1600);
    assert.equal(orderRequests, 1);
    const inventory = await api.get(`/store/by-slug/${store.slug}?productId=${item.id}`);
    assert.equal((await inventory.json()).products[0].stock, 1);
    if (process.env.SMOKE_MAILPIT_URL) {
      const mailboxURL = new URL(process.env.SMOKE_MAILPIT_URL);
      assert.ok(['localhost', '127.0.0.1'].includes(mailboxURL.hostname));
      const mailbox = await request.newContext({ baseURL: mailboxURL.href });
      try {
        let message;
        for (let attempt = 0; attempt < 25 && !message; attempt++) {
          const response = await mailbox.get('/api/v1/messages');
          const { messages } = await response.json();
          message = messages.find(row => row.To.some(to => to.Address === guestEmail));
          if (!message) await new Promise(resolve => setTimeout(resolve, 200));
        }
        assert.ok(message, 'Mailpit received the order confirmation');
        const delivered = await (await mailbox.get(`/api/v1/message/${message.ID}`)).json();
        assert.ok(delivered.Subject.includes(orderId));
        assert.ok(delivered.HTML.includes('Browser Product'));
        assert.ok(delivered.HTML.includes('1600'));
      } finally {
        await mailbox.dispose();
      }
    }
    await guest.waitForURL(`${webURL}/shop/${store.slug}`);
    await guest.getByRole('heading', { name: item.name, exact: true }).waitFor();
    const missingShop = await openPage(undefined, guest.context());
    await missingShop.goto(`${webURL}/shop/missing-synthetic-shop/checkout`);
    await missingShop.getByRole('alert').filter({ hasText: 'A bolt nem érhető el' }).waitFor();
    console.log('Mobile guest checkout persisted the cash order and presented a missing-store recovery.');

    let buyer = await openPage();
    const buyerEmail = `buyer-${randomUUID()}@example.test`;
    assert.equal((await api.post('/user', { data: { email: buyerEmail, password, role: 'user' } })).status(), 201);
    await buyer.goto(`${webURL}/login`);
    await buyer.getByLabel('Email').fill(buyerEmail);
    await buyer.getByLabel('Jelszó', { exact: true }).fill(password);
    await buyer.getByRole('button', { name: 'Bejelentkezés', exact: true }).click();
    await buyer.waitForURL('**/customer/dashboard');
    await buyer.getByText('Nincsenek rendelések.').waitFor();
    await buyer.getByRole('link', { name: /Profil szerkesztése/ }).click();
    const profileSave = buyer.getByRole('button', { name: 'Változtatások mentése' });
    await profileSave.waitFor();
    await buyer.getByLabel('Email cím').waitFor();
    await buyer.waitForFunction(value => document.querySelector('#profile-email')?.value === value, buyerEmail);
    await buyer.getByLabel('Telefonszám').fill('0612345678');
    const saveAlert = new Promise((resolve, reject) => {
      buyer.once('dialog', dialog => dialog.accept().then(resolve, reject));
    });
    const saved = buyer.waitForResponse(response =>
      new URL(response.url()).pathname.startsWith('/user/') && response.request().method() === 'PATCH');
    await profileSave.click();
    const profileResponse = await saved;
    await saveAlert;
    assert.equal(profileResponse.status(), 200);
    const buyerContext = buyer.context();
    buyer = await openPage(undefined, buyerContext);
    await buyer.goto(`${webURL}/customer/profile`);
    await buyer.waitForFunction(() => document.querySelector('#profile-phone')?.value === '0612345678');

    const oldToken = await buyer.evaluate(() => localStorage.getItem('token'));
    const newPassword = `Changed-${randomUUID()}`;
    const settings = await openPage();
    await settings.addInitScript(token => localStorage.setItem('token', token), oldToken);
    await settings.goto(`${webURL}/settings`);
    await settings.getByLabel('Jelenlegi Jelszó', { exact: true }).fill(password);
    await settings.getByLabel('Új Jelszó', { exact: true }).fill(newPassword);
    await settings.getByLabel('Új Jelszó Még egyszer', { exact: true }).fill(newPassword);
    const changed = settings.waitForResponse(response =>
      new URL(response.url()).pathname === '/user/change-password' && response.request().method() === 'PATCH');
    await settings.getByRole('button', { name: 'Jelszó Frissítése' }).click();
    assert.equal((await changed).status(), 200);
    await settings.getByText('Jelszó sikeresen megváltoztatva!').waitFor();
    await settings.context().close();
    buyer = await openPage(undefined, buyerContext);
    await buyer.goto(`${webURL}/customer/profile`);
    await buyer.waitForURL('**/login');
    assert.equal(await buyer.evaluate(() => localStorage.getItem('token')), null);
    await buyer.getByLabel('Email').fill(buyerEmail);
    await buyer.getByLabel('Jelszó', { exact: true }).fill(newPassword);
    await buyer.getByRole('button', { name: 'Bejelentkezés', exact: true }).click();
    await buyer.waitForURL('**/customer/dashboard');
    await buyer.getByText('Nincsenek rendelések.').waitFor();
    const previousSession = await buyer.evaluate(() => localStorage.getItem('token'));
    const signedOut = buyer.waitForResponse(response =>
      new URL(response.url()).pathname === '/auth/logout' && response.request().method() === 'POST');
    await buyer.getByRole('button', { name: 'Kijelentkezés' }).click();
    assert.equal((await signedOut).status(), 204);
    const denied = await buyer.request.get(`${apiURL}/user/purchased-stores`, {
      headers: { Authorization: `Bearer ${previousSession}` },
    });
    assert.equal(denied.status(), 401);
    await buyer.waitForURL('**/login');
    assert.equal(await buyer.evaluate(() => localStorage.getItem('token')), null);
    const signedOutProfile = await openPage(undefined, buyerContext);
    await signedOutProfile.goto(`${webURL}/customer/profile`);
    await signedOutProfile.waitForURL('**/login');
    console.log('Profile edits persisted, and a revoked session and logout returned to login.');

    if (process.env.SMOKE_ADMIN_PASSWORD) {
      let admin = await openPage();
      const analytics = admin.waitForResponse(response => {
        const url = new URL(response.url());
        return url.origin === apiOrigin && url.pathname === '/analytics/platform';
      });
      await admin.goto(`${webURL}/login`);
      await admin.getByLabel('Email').fill(process.env.SMOKE_ADMIN_EMAIL || 'admin@platform.hu');
      await admin.getByLabel('Jelszó', { exact: true }).fill(process.env.SMOKE_ADMIN_PASSWORD);
      await admin.getByRole('button', { name: 'Bejelentkezés', exact: true }).click();
      await admin.waitForURL('**/admin');
      assert.equal((await analytics).status(), 200);
      await admin.getByRole('heading', { name: 'Platform Áttekintés' }).waitFor();
      admin = await openPage(undefined, admin.context());
      await admin.goto(`${webURL}/settings`);
      await admin.getByRole('spinbutton', { name: 'Kosárfoglalás lejárata (perc)' }).waitFor();
      await admin.getByRole('spinbutton', { name: 'Bolti marketing cooldown (nap)' }).waitFor();
      await admin.getByRole('link', { name: /Webhook & Rendszernaplók/ }).click();
      await admin.waitForURL('**/admin/webhooks');
      await admin.getByRole('heading', { name: 'Rendszernaplók' }).waitFor();
      await admin.getByRole('table').waitFor();
      const adminContext = admin.context();
      admin = await openPage(undefined, adminContext);
      await admin.goto(`${webURL}/admin/webhooks?page=2`);
      const pagination = admin.getByRole('navigation', { name: 'Webhooknapló lapozása' });
      await pagination.getByText('2. oldal').waitFor();
      await pagination.getByRole('button', { name: 'Előző' }).click();
      await pagination.getByText('1. oldal').waitFor();
      const webhookPageRequest = url => url.origin === new URL(apiURL).origin &&
        url.pathname === '/webhook-events' && url.searchParams.get('page') === '1';
      const release = Promise.withResolvers();
      await admin.route(webhookPageRequest, async route => {
        await release.promise;
        await route.continue().catch(() => undefined);
      }, { times: 1 });
      try {
        const started = admin.waitForRequest(req => webhookPageRequest(new URL(req.url())));
        const cancelled = admin.waitForEvent('requestfailed', {
          predicate: req => webhookPageRequest(new URL(req.url())),
        });
        await admin.getByRole('button', { name: /Frissítés/ }).click();
        await started;
        await admin.getByRole('button', { name: /Belépési napló/ }).click();
        await cancelled;
      } finally {
        release.resolve();
      }
      await admin.getByRole('button', { name: 'Webhooks', exact: true }).click();
      await admin.getByRole('table').waitFor();
      await pagination.getByText('1. oldal').waitFor();
      console.log('The administrator can navigate webhook audit pages.');
      await admin.getByRole('button', { name: /Boltok logjai/ }).click();
      const auditStoreSearch = admin.getByRole('searchbox', { name: 'Bolt keresése az auditnaplóhoz' });
      await auditStoreSearch.fill(editedName);
      const auditStoreFilter = admin.getByLabel('Bolt szűrő', { exact: true });
      await auditStoreFilter.selectOption({ label: editedName });
      await auditStoreSearch.fill('no-matching-synthetic-store');
      await admin.getByRole('option', { name: editedName }).waitFor({ state: 'attached' });
      assert.equal(await auditStoreFilter.inputValue(), store.id);

      admin = await openPage(undefined, adminContext);
      await admin.goto(`${webURL}/admin/notifications`);
      await admin.getByRole('button', { name: 'Célzott Felhasználók' }).click();
      const recipientSearch = admin.getByRole('searchbox', { name: 'Célpontok keresése' });
      await recipientSearch.fill(email);
      await admin.getByRole('checkbox', { name: new RegExp(email) }).check();
      await recipientSearch.fill('no-matching-synthetic-recipient');
      await admin.getByText('Nincs találat', { exact: true }).waitFor();
      await admin.getByRole('button', { name: /Értesítés küldése 1 kiválasztottnak/ }).waitFor();

    }
    assert.deepEqual(pageErrors, [], 'Unexpected browser page errors');
  } finally {
    await browser.close();
    await api.dispose();
  }
})().catch(error => {
  reportBrowserFailure('browser-functional', error);
  console.error(error);
  process.exitCode = 1;
});
