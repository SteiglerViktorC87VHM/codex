const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mkdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { chromium, firefox, webkit, request } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');

function acceptDeletion(dialog) { return dialog.accept(); }

function loopback(value) {
  const url = new URL(value);
  assert.ok(['http:', 'https:'].includes(url.protocol));
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Use isolated loopback services');
  return url.origin;
}

const apiURL = loopback(process.env.SMOKE_API_URL || 'http://localhost:3600');
const webURL = loopback(process.env.SMOKE_WEB_URL || 'http://localhost:3601');
const mailboxURL = process.env.SMOKE_MAILPIT_URL && loopback(process.env.SMOKE_MAILPIT_URL);
const artifacts = process.env.SMOKE_ACCEPTANCE_ARTIFACTS;
const axePath = process.env.AXE_SCRIPT;
const browserName = process.env.SMOKE_BROWSER || 'chromium';
const engine = { chromium, firefox, webkit }[browserName];
assert.ok(engine, 'SMOKE_BROWSER must be chromium, firefox or webkit');
assert.equal(process.env.SMOKE_SYNTHETIC_DB, 'yes', 'Use a dedicated synthetic database');

const suffix = randomUUID().slice(0, 8);
const password = `Synthetic-acceptance-${randomUUID()}`;
const headers = token => ({ Authorization: `Bearer ${token}` });
const diagnostics = new Map();
let failures = 0;

function failureDetail(error) {
  if (error.acceptanceDetail) return error.acceptanceDetail;
  const message = error.message || '';
  const operation = /^(?:page|locator)\.[a-zA-Z]+(?=:)/.exec(message)?.[0];
  if (operation) return { kind: /timeout/i.test(message) ? 'timeout' : error.name, operation };
  return { kind: error.name };
}

async function step(id, page, action) {
  const evidence = diagnostics.get(page);
  evidence.length = 0;
  try {
    await action();
    assert.deepEqual(evidence.filter(entry => entry.hydration || ['pageerror', 'csp', 'transport'].includes(entry.type) ||
      (entry.type === 'http' && (entry.status >= 500 || ['script', 'stylesheet'].includes(entry.resource)))), []);
    console.log(JSON.stringify({ id, status: 'PASS', evidence }));
  } catch (error) {
    failures++;
    console.log(JSON.stringify({ id, status: 'FAIL', evidence, detail: failureDetail(error) }));
    console.error(`${id}: ${error.message}`);
    if (artifacts) await page.screenshot({ path: join(artifacts, `${id}-fail.png`) }).catch(() => {});
  }
}

async function capture(page, name) {
  if (!artifacts) return;
  try {
    await page.screenshot({ path: join(artifacts, `${name}.png`) });
  } catch (error) {
    error.acceptanceDetail = { kind: 'screenshot', name, timeout: /timeout/i.test(error.message) };
    throw error;
  }
}

async function open(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  if (axePath) await context.addInitScript({ path: axePath });
  await context.route('**/*', route => {
    const { origin } = new URL(route.request().url());
    return [webURL, apiURL].includes(origin) ? route.continue() : route.abort();
  });
  if (artifacts && process.env.SMOKE_ACCEPTANCE_TRACE === 'yes') await context.tracing.start({ screenshots: true, snapshots: true, sources: false });
  return openTab(context);
}

async function openTab(context) {
  const page = await context.newPage();
  const evidence = [];
  diagnostics.set(page, evidence);
  let documentVersion = 0;
  const requestDocuments = new WeakMap();
  page.on('framenavigated', frame => {
    if (frame === page.mainFrame()) documentVersion++;
  });
  page.on('request', req => requestDocuments.set(req, documentVersion));
  page.on('pageerror', error => evidence.push({
    type: 'pageerror', message: error.name,
    fetchError: /^(?:Fetch API cannot load\b|(?:TypeError: )?Load failed$|NetworkError when attempting to fetch resource\.$)/.test(error.message),
  }));
  page.on('console', message => {
    const text = message.text();
    if (/violates the following Content Security Policy|refused to (execute|load|apply).+content security policy/i.test(text)) {
      if (!text.includes('https://js.stripe.com')) evidence.push({ type: 'csp' });
    } else if (['error', 'warning'].includes(message.type())) {
      evidence.push({ type: 'console', level: message.type(), hydration: /hydrat|Minified React error/i.test(text) });
    }
  });
  const localPath = value => {
    const url = new URL(value);
    return [webURL, apiURL].includes(url.origin) ? url.pathname : null;
  };
  page.on('response', response => {
    const path = localPath(response.url());
    if (path && response.status() >= 400) evidence.push({ type: 'http', status: response.status(), path, resource: response.request().resourceType() });
  });
  page.on('requestfailed', req => {
    const path = localPath(req.url());
    const reason = req.failure()?.errorText;
    if (path && reason && !/ABORTED|NS_BINDING_ABORTED/.test(reason)) {
      evidence.push({
        type: 'transport', path, reason, resource: req.resourceType(), method: req.method(),
        fromEarlierDocument: requestDocuments.get(req) < documentVersion,
      });
    }
  });
  return page;
}

const goto = (page, path) => page.goto(new URL(path, webURL).href);

async function login(page, email, secret, destination) {
  await goto(page, '/login');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Jelszó', { exact: true }).fill(secret);
  await page.getByRole('button', { name: 'Bejelentkezés', exact: true }).click();
  await page.waitForURL(new URL(destination, webURL).href);
  return page.evaluate(() => localStorage.getItem('token'));
}

async function create(api, path, data, token) {
  const result = await api.post(path, { data, headers: token ? headers(token) : {} });
  assert.equal(result.status(), 201, `Could not create fixture at ${path}`);
  return result.json();
}

async function visibleRoute(page, path, marker) {
  const response = await goto(page, path);
  assert.equal(response.status(), 200);
  await marker.waitFor();
  assert.equal(new URL(page.url()).pathname, path);
  assert.ok(!diagnostics.get(page).some(entry => entry.type === 'http' && entry.status >= 500));
}

async function viewportSweep(page, selector) {
  for (const width of [320, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: width <= 390 ? 844 : 900 });
    if (selector) await selector.waitFor();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const geometry = await page.evaluate(() => {
      const viewport = innerWidth;
      const documentWidth = document.documentElement.scrollWidth;
      const overflow = documentWidth > viewport + 1
        ? [...document.querySelectorAll('body *')]
          .filter(element => element.getBoundingClientRect().right > viewport + 1)
          .slice(0, 8).map(element => element.tagName + ' ' + element.getAttribute('class'))
        : [];
      return { viewport, documentWidth, overflow };
    });
    if (geometry.documentWidth > geometry.viewport + 1) {
      throw Object.assign(new Error(`Horizontal overflow at ${width}px: ${geometry.documentWidth}px (${geometry.overflow.join(', ')})`), {
        acceptanceDetail: { kind: 'viewport', width, ...geometry },
      });
    }
  }
}

async function audit(page) {
  const violations = await page.evaluate(async () => {
    await document.fonts.ready;
    const report = await window.axe.run({
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
    });
    return report.violations.map(rule => ({ id: rule.id, nodes: rule.nodes.map(node => node.target) }));
  });
  if (violations.length) {
    const error = new Error(`Accessibility violations: ${JSON.stringify(violations)}`);
    error.acceptanceDetail = { kind: 'axe-violations', violations };
    throw error;
  }
}

async function run() {
  if (artifacts) await mkdir(artifacts, { recursive: true, mode: 0o700 });
  const browser = await engine.launch({ executablePath: browserName === 'chromium' ? process.env.CHROMIUM_PATH : undefined });
  const api = await request.newContext({ baseURL: apiURL });
  const pages = [];
  const pageFor = async () => {
    const page = await open(browser);
    pages.push(page);
    return page;
  };
  try {
    const guest = await pageFor();
    const home = guest.getByRole('heading', { name: 'MODULAR ECOMMERCE' });
    await step('P22-PUBLIC-HOME', guest, async () => {
      await visibleRoute(guest, '/', home);
      await viewportSweep(guest, home);
      await capture(guest, 'platform-home');
      await guest.getByRole('link', { name: 'Bejelentkezés' }).click();
      await guest.getByRole('heading', { name: 'Bejelentkezés' }).waitFor();
    });

    if (axePath) {
      const auditTab = await openTab(guest.context());
      try {
        await step('P22-A11Y-HOME', auditTab, async () => {
          await visibleRoute(auditTab, '/', auditTab.getByRole('heading', { name: 'MODULAR ECOMMERCE' }));
          await audit(auditTab);
          await auditTab.getByRole('link', { name: 'Bejelentkezés', exact: true }).hover();
          await audit(auditTab);
        });
      } finally {
        await auditTab.close();
      }
    }

    const email = `p22-reset-${suffix}@example.test`;
    const buyer = await create(api, '/user', { email, password, role: 'user' });
    const buyerPage = await pageFor();
    let buyerToken;
    if (mailboxURL) {
      await step('P22-PASSWORD-RESET', buyerPage, async () => {
        await goto(buyerPage, '/forgot-password');
        await buyerPage.getByLabel('E-mail-cím').fill(email);
        await buyerPage.getByRole('button', { name: 'Hivatkozás kérése' }).click();
        await buyerPage.getByRole('status').filter({ hasText: 'elküldjük' }).waitFor();
        const mailbox = await request.newContext({ baseURL: mailboxURL });
        let resetURL;
        try {
          const until = Date.now() + 8000;
          while (!resetURL && Date.now() < until) {
            const response = await mailbox.get('/api/v1/messages');
            assert.ok(response.ok());
            const { messages } = await response.json();
            const match = messages.find(message => message.To.some(to => to.Address === email));
            if (match) {
              const delivery = await (await mailbox.get(`/api/v1/message/${match.ID}`)).json();
              assert.equal(delivery.Subject, 'Jelszó visszaállítása');
              resetURL = delivery.Text.match(/https?:\/\/[^\s]+/)?.[0];
            }
            if (!resetURL) await new Promise(resolve => setTimeout(resolve, 200));
          }
        } finally {
          await mailbox.dispose();
        }
        assert.ok(resetURL, 'Mailpit did not receive a reset link');
        assert.equal(new URL(resetURL).origin, webURL);
        const replacement = `Synthetic-new-${randomUUID()}`;
        await buyerPage.goto(resetURL);
        await buyerPage.getByLabel('Új jelszó').fill(replacement);
        await buyerPage.getByRole('button', { name: 'Új jelszó mentése' }).click();
        await buyerPage.getByRole('status').filter({ hasText: 'A jelszavad megváltozott.' }).waitFor();
        assert.equal(new URL(buyerPage.url()).hash, '');
        buyerToken = await login(buyerPage, email, replacement, '/customer/dashboard');
        assert.ok(buyerToken);
      });
    } else {
      console.log(JSON.stringify({ id: 'P22-PASSWORD-RESET', status: 'BLOCKED', evidence: 'SMOKE_MAILPIT_URL missing' }));
    }
    buyerToken ||= await login(buyerPage, email, password, '/customer/dashboard');

    const ownerEmail = `p22-owner-${suffix}@example.test`;
    await create(api, '/user', { email: ownerEmail, password, role: 'store_owner' });
    const ownerPage = await pageFor();
    const ownerToken = await login(ownerPage, ownerEmail, password, '/stores');
    const store = await create(api, '/store', { name: `Acceptance ${suffix}` }, ownerToken);
    const second = await create(api, '/store', { name: `Separate ${suffix}` }, ownerToken);
    const product = await create(api, `/product/store/${store.id}`, {
      name: `Acceptance product ${suffix}`, categoryName: 'Acceptance category', price: 2500, stock: 5,
    }, ownerToken);
    const shopPath = `/shop/${store.slug}`;
    const ownerPath = `/stores/${store.id}`;
    let order;
    await step('P22-SIGNED-IN-CHECKOUT', buyerPage, async () => {
      await goto(buyerPage, `${shopPath}/product/${product.id}`);
      await buyerPage.getByRole('button', { name: /Kosárba rakom/ }).click();
      await buyerPage.getByRole('link', { name: /Tovább a pénztárhoz/ }).click();
      for (const [label, value] of Object.entries({
        Név: 'Synthetic buyer', Email: email, Telefon: '0612345678',
        Irányítószám: '1234', Város: 'Budapest', Cím: 'Teszt utca 1.',
      })) await buyerPage.getByLabel(label, { exact: true }).fill(value);
      await buyerPage.getByRole('button', { name: 'Utánvét', exact: true }).click();
      const saved = buyerPage.waitForResponse(response =>
        response.url() === `${apiURL}/order` && response.request().method() === 'POST');
      await buyerPage.getByRole('button', { name: /^Fizetés/ }).click();
      const result = await saved;
      assert.equal(result.status(), 201);
      order = await result.json();
      const stock = await api.get(`/store/by-slug/${store.slug}?productId=${product.id}`);
      assert.equal((await stock.json()).products[0].stock, 4);
    });
    assert.ok(order, 'Customer order required for the remaining acceptance checks');

    // Direct-entry checks start in a fresh document within the same authenticated context.
    const customerOrders = await openTab(buyerPage.context());
    await step('P22-CUSTOMER-ORDER-VIEWPORT', customerOrders, async () => {
      await visibleRoute(customerOrders, '/customer/dashboard', customerOrders.getByRole('link', { name: 'Részletek' }));
      await viewportSweep(customerOrders);
      await capture(customerOrders, 'customer-dashboard');
      await customerOrders.setViewportSize({ width: 320, height: 844 });
      await capture(customerOrders, 'customer-dashboard-mobile');
    });
    if (axePath) await step('P22-A11Y-CUSTOMER', customerOrders, () => audit(customerOrders));
    await step('P22-CUSTOMER-ORDER-DETAIL', customerOrders, async () => {
      await customerOrders.getByRole('link', { name: 'Részletek' }).click();
      await customerOrders.getByRole('heading', { name: 'Rendelésem Részletei' }).waitFor();
      assert.equal(new URL(customerOrders.url()).pathname, `/customer/orders/${order.id}`);
      await viewportSweep(customerOrders);
    });

    await step('P22-PREFERENCES', buyerPage, async () => {
      const field = buyerPage.getByRole('switch', { name: /Globális Leiratkozás/ });
      await visibleRoute(buyerPage, '/settings', field);
      await field.click();
      await buyerPage.getByRole('button', { name: /Változások Mentése/ }).click();
      await buyerPage.getByText('Beállítások sikeresen mentve!', { exact: false }).waitFor();
      const saved = await api.get(`/user/${buyer.id}`, { headers: headers(buyerToken) });
      assert.equal((await saved.json()).preferences.marketing_opt_out, true);
      await buyerPage.reload();
      await buyerPage.getByRole('switch', { name: /Globális Leiratkozás/, checked: true }).waitFor();
    });

    await step('P22-OWNER-ROUTE-STORES', ownerPage, async () => {
      await visibleRoute(ownerPage, '/stores', ownerPage.getByRole('heading', { name: store.name, exact: true }));
      await capture(ownerPage, 'owner-stores');
    });
    const ownerRoutes = [
      ['DASHBOARD', '', tab => tab.getByRole('heading', { name: /Bolt Analitika/ })],
      ['EDIT', '/edit', tab => tab.getByRole('heading', { name: /Bolt szerkesztése/ })],
      ['BUILDER', '/builder', tab => tab.getByRole('button', { name: 'MENTÉS ADATBÁZISBA' })],
      ['PRODUCTS', '/products', tab => tab.getByText(product.name, { exact: true })],
      ['PRODUCT-NEW', '/products/new', tab => tab.getByRole('heading', { name: /Új termék létrehozása/i })],
      ['PRODUCT-EDIT', `/products/${product.id}/edit`, tab => tab.getByRole('heading', { name: /Termék módosítása/ })],
      ['ORDERS', '/orders', tab => tab.getByRole('heading', { name: 'Rendelések', exact: true })],
      ['ORDER', `/orders/${order.id}`, tab => tab.getByRole('heading', { name: 'Rendelés Részletei' })],
      ['COUPONS', '/coupons', tab => tab.getByRole('heading', { name: 'Kuponok', exact: true })],
      ['TEAM', '/team', tab => tab.getByRole('heading', { name: /Csapatkezelés/ })],
      ['PLUGINS', '/plugins', tab => tab.getByRole('heading', { name: /Integrációk & API/ })],
      ['MARKETING', '/marketing', tab => tab.getByRole('heading', { name: /Vásárlók Elérése/ })],
      ['REVIEWS', '/reviews', tab => tab.getByRole('heading', { name: 'Értékelések', exact: true })],
      ['AUDIT', '/audit-logs', tab => tab.getByRole('heading', { name: /Bolt Tevékenységnapló/ })],
      ['MARKETPLACES', '/marketplaces', tab => tab.getByRole('heading', { name: /Piactéri értékesítési/ })],
    ];
    for (const [id, path, marker] of ownerRoutes) {
      const tab = await openTab(ownerPage.context());
      try {
        await step(`P22-OWNER-ROUTE-${id}`, tab, async () => {
          await visibleRoute(tab, `${ownerPath}${path}`, marker(tab));
          if (['DASHBOARD', 'BUILDER', 'ORDER', 'PLUGINS', 'TEAM'].includes(id)) {
            await capture(tab, `owner-${id.toLowerCase()}`);
          }
          if (id === 'BUILDER') {
            await tab.setViewportSize({ width: 390, height: 844 });
            await tab.getByRole('button', { name: 'Menü', exact: true }).waitFor();
            await capture(tab, 'owner-builder-mobile');
          }
        });
      } finally {
        await tab.close();
      }
    }
    const marketplace = await openTab(ownerPage.context());
    await step('P22-MARKETPLACE-FEED', marketplace, async () => {
      const feed = marketplace.getByRole('link', { name: /XML Megnyitása/ }).first();
      await visibleRoute(marketplace, `${ownerPath}/marketplaces`, feed);
      const [popup] = await Promise.all([marketplace.waitForEvent('popup'), feed.click()]);
      try {
        await popup.waitForLoadState('domcontentloaded');
        assert.equal(new URL(popup.url()).origin, apiURL);
        await popup.getByText(product.name, { exact: true }).first().waitFor({ state: 'attached' });
      } finally {
        await popup.close();
      }
    });
    await marketplace.close();

    await step('P22-STOREFRONT-VIEWPORT', guest, async () => {
      await goto(guest, shopPath);
      await guest.getByText(store.name, { exact: true }).first().waitFor();
      await viewportSweep(guest);
      await capture(guest, 'storefront');
      await guest.setViewportSize({ width: 320, height: 844 });
      const cartButton = guest.getByRole('button', { name: /Kosár, 0 termék/ });
      await cartButton.click();
      await guest.getByRole('dialog', { name: 'Kosarad' }).waitFor();
      await guest.getByRole('button', { name: 'Kosár bezárása' }).click();
      await capture(guest, 'storefront-mobile');
      await goto(guest, `/shop/${second.slug}`);
      await guest.getByText(second.name, { exact: true }).first().waitFor();
    });
    await step('P22-SHOP-DETAIL-VIEWPORT', guest, async () => {
      const detail = `${shopPath}/product/${product.id}`;
      const title = guest.getByRole('heading', { name: product.name, exact: true });
      await visibleRoute(guest, detail, title);
      await viewportSweep(guest, title);
      await capture(guest, 'product');
      await guest.getByRole('button', { name: /Kosárba rakom/ }).click();
      await guest.getByRole('link', { name: /Tovább a pénztárhoz/ }).waitFor();
      await capture(guest, 'basket');
      await guest.getByRole('link', { name: /Tovább a pénztárhoz/ }).click();
      const checkout = guest.getByRole('heading', { name: 'Pénztár' });
      await checkout.waitFor();
      await viewportSweep(guest, checkout);
      await capture(guest, 'checkout');
      const uuidCheckout = `/shop/${store.id}/checkout`;
      await visibleRoute(guest, uuidCheckout, checkout);
    });

    await step('P22-COMPLEX-STOREFRONT', guest, async () => {
      const inventory = [];
      for (let offset = 0; offset < 105; offset += 10) {
        const batch = await Promise.all(Array.from({ length: Math.min(10, 105 - offset) }, (_, index) =>
          create(api, `/product/store/${second.id}`, {
            name: `Catalog item ${String(offset + index + 1).padStart(3, '0')}`,
            categoryName: 'Complex shop fixture', price: 1800, stock: 7,
          }, ownerToken)));
        inventory.push(...batch);
      }
      const homePage = await create(api, '/page', {
        storeId: second.id, title: 'Katalógus', slug: 'katalogus', isHome: true,
      }, ownerToken);
      const infoPage = await create(api, '/page', {
        storeId: second.id, title: 'Információ', slug: 'informacio',
      }, ownerToken);
      const selectedIds = inventory.slice(0, 104).map(row => row.id);
      const grid = { type: 'PRODUCT_GRID', config: { content: { title: 'Elfogadási katalógus', productIds: selectedIds } } };
      const published = await api.put(`/component/store/${second.id}/builder`, {
        headers: headers(ownerToken),
        data: {
          config: { primaryColor: '#216549', backgroundColor: '#f1f8f3' },
          pages: [
            {
              id: homePage.id, slug: homePage.slug, title: homePage.title,
              components: [
                { type: 'NAV', config: { content: { links: [{ id: 'more', text: 'Rólunk', targetPageId: infoPage.id }] } } },
                grid,
                { type: 'PRODUCT_GRID', config: { content: { title: 'Kiemelt termék', productIds: [inventory[0].id] } } },
              ],
            },
            {
              id: infoPage.id, slug: infoPage.slug, title: infoPage.title,
              components: [{ type: 'TEXT', config: { content: { text: 'A szintetikus bolt információi.' } } }],
            },
          ],
        },
      });
      assert.equal(published.status(), 200);
      const publicPath = `/shop/${second.slug}`;
      const builder = await pageFor();
      await login(builder, ownerEmail, password, '/stores');
      await goto(builder, `/stores/${second.id}/builder`);
      const canvas = builder.locator('[data-block-type="PRODUCT_GRID"]').first();
      await canvas.focus();
      await builder.keyboard.press('Enter');
      const picker = builder.getByRole('group', { name: /Megjelenítendő termékek/ });
      await picker.getByText('1. oldal').waitFor();
      await picker.getByRole('button', { name: 'Következő' }).click();
      await picker.getByText('2. oldal').waitFor();
      await picker.getByRole('checkbox').first().waitFor();
      await picker.getByRole('searchbox').fill(inventory[104].name);
      await picker.getByRole('checkbox', { name: inventory[104].name, exact: true }).check();
      await picker.getByText(/105 kiválasztva/).waitFor();
      await builder.getByRole('button', { name: 'MENTÉS ADATBÁZISBA' }).click();
      await builder.getByRole('status').filter({ hasText: 'sikeresen mentve' }).waitFor();

      const batches = [];
      const record = req => {
        if (req.method() === 'POST' && req.url() === `${apiURL}/store/${second.id}/catalog-cards`) {
          batches.push(req.postDataJSON().ids.length);
        }
      };
      guest.on('request', record);
      try {
        await goto(guest, publicPath);
        await guest.getByRole('heading', { name: inventory[104].name, exact: true }).waitFor();
        assert.deepEqual(batches, [100, 5]);
        await guest.getByRole('heading', { name: 'Kiemelt termék', exact: true }).waitFor();
        assert.equal(await guest.getByRole('heading', { name: inventory[0].name, exact: true }).count(), 2);
        assert.equal(await guest.getByRole('heading', { name: product.name, exact: true }).count(), 0);
        const background = await guest.locator('main').evaluate(el => getComputedStyle(el.parentElement).backgroundColor);
        assert.equal(background, 'rgb(241, 248, 243)');
        await capture(guest, 'complex-storefront');
        await guest.getByRole('button', { name: 'Rólunk', exact: true }).click();
        await guest.getByText('A szintetikus bolt információi.').waitFor();
      } finally {
        guest.off('request', record);
      }
    });

    let deletedUserId;
    if (process.env.SMOKE_ADMIN_PASSWORD) {
      const admin = await pageFor();
      const adminToken = await login(admin, process.env.SMOKE_ADMIN_EMAIL || 'admin@platform.hu', process.env.SMOKE_ADMIN_PASSWORD, '/admin');
      const adminRoutes = [
        ['DASHBOARD', '/admin', /Platform Áttekintés/],
        ['USERS', '/admin/users', /^Felhasználók$/],
        ['STORES', '/admin/stores', /Összes Bolt/],
        ['PRODUCTS', '/admin/products', /Összes Termék/],
        ['CATALOG', '/admin/categories', /Összes Kategória/],
        ['PAGES', '/admin/pages', /Globális Oldalak/],
        ['COUPONS', '/admin/coupons', /Kuponok \(Admin\)/],
        ['PLUGINS', '/admin/plugins', /Plugin Katalógus/],
        ['REVIEWS', '/admin/reviews', /Értékelések \(Admin\)/],
        ['NOTIFICATIONS', '/admin/notifications', /Értesítési Központ/],
        ['LOGS', '/admin/webhooks', /Rendszernaplók/],
        ['SETTINGS', '/settings', /Rendszer Beállítások/],
      ];
      for (const [id, path, title] of adminRoutes) {
        const tab = await openTab(admin.context());
        try {
          await step(`P22-ADMIN-ROUTE-${id}`, tab, async () => {
            await visibleRoute(tab, path, tab.getByRole('heading', { name: title }).first());
            if (id === 'DASHBOARD') await capture(tab, 'admin-dashboard');
          });
        } finally {
          await tab.close();
        }
      }
      await step('P22-ADMIN-USER-EDIT', admin, async () => {
        const targetEmail = `p22-admin-target-${suffix}@example.test`;
        const target = await create(api, '/user', { email: targetEmail, password, role: 'user' });
        await goto(admin, '/admin/users');
        await admin.getByPlaceholder(/Keresés név, e-mail vagy rang/).fill(targetEmail);
        await admin.getByRole('button', { name: 'Keresés', exact: true }).click();
        const account = admin.getByRole('row').filter({ hasText: targetEmail });
        const edit = account.getByRole('button', { name: 'Szerkesztés' });
        await edit.click();
        const dialog = admin.getByRole('dialog', { name: 'Felhasználó szerkesztése' });
        await dialog.waitFor();
        assert.equal(await dialog.getByRole('heading').evaluate(node => node === document.activeElement), true);
        if (axePath) await audit(admin);
        await admin.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        assert.equal(await edit.evaluate(node => node === document.activeElement), true);
        await edit.click();
        await dialog.getByLabel('Felhasználónév').fill(`Elfogadási próba ${suffix}`);
        await dialog.getByLabel('Szerepkör', { exact: true }).selectOption('STORE_OWNER');
        admin.once('dialog', confirmation => confirmation.accept());
        await dialog.getByRole('button', { name: 'Mentés', exact: true }).click();
        await account.getByText('PLATFORM TULAJDONOS', { exact: true }).waitFor();
        const fresh = await api.get(`/user/${target.id}`, { headers: headers(adminToken) });
        assert.equal((await fresh.json()).role, 'store_owner');
        const remove = account.getByRole('button', { name: 'Törlés', exact: true });
        admin.once('dialog', confirmation => confirmation.dismiss());
        await remove.click();
        await account.waitFor();
        admin.on('dialog', acceptDeletion);
        try {
          const deletion = admin.waitForResponse(response => response.request().method() === 'DELETE' &&
            new URL(response.url()).pathname === `/user/${target.id}/admin-delete`);
          await remove.click();
          assert.ok((await deletion).ok());
          await account.waitFor({ state: 'hidden' });
          const gone = await api.get(`/user/${target.id}`, { headers: headers(adminToken) });
          assert.equal(gone.status(), 404);
          deletedUserId = target.id;
        } finally {
          admin.off('dialog', acceptDeletion);
        }
      });
      await step('P22-ADMIN-SETTINGS-LOG-LINK', admin, async () => {
        await goto(admin, '/settings');
        await admin.getByRole('link', { name: /Webhook & Rendszernaplók/ }).click();
        await admin.getByRole('heading', { name: /Rendszernaplók/ }).waitFor({ timeout: 5000 });
        assert.equal(new URL(admin.url()).pathname, '/admin/webhooks');
      });
    }

    if (artifacts) await writeFile(join(artifacts, 'database-fixture.json'), JSON.stringify({
      storeId: store.id, orderId: order.id, productId: product.id, deletedUserId,
    }) + '\n');
  } finally {
    if (artifacts && process.env.SMOKE_ACCEPTANCE_TRACE === 'yes') {
      for (const [index, page] of pages.entries()) {
        await page.context().tracing.stop(failures ? { path: join(artifacts, `trace-${index}.zip`) } : undefined);
      }
    }
    await api.dispose();
    await browser.close();
  }
}

run().then(() => { process.exitCode = Number(failures > 0); }).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
