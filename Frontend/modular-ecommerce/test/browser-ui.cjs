const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { chromium, request } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');

const apiURL = new URL(process.env.SMOKE_API_URL || 'http://localhost:3600');
const webURL = new URL(process.env.SMOKE_WEB_URL || 'http://localhost:3601');
const localHosts = ['localhost', '127.0.0.1'];
for (const url of [apiURL, webURL]) assert.ok(localHosts.includes(url.hostname));
assert.equal(process.env.SMOKE_SYNTHETIC_DB, 'yes', 'Use a dedicated synthetic database.');

async function run() {
  const api = await request.newContext({ baseURL: apiURL.href });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const suffix = randomUUID().slice(0, 8);
  const password = `Synthetic-browser-${randomUUID()}`;
  const ownerEmail = `owner-${suffix}@example.test`;
  const memberEmail = `member-${suffix}@example.test`;
  const headers = token => ({ Authorization: `Bearer ${token}` });
  const pageErrors = [];
  const authenticate = async (email, password) => {
    const response = await api.post('/auth/login', { data: { email, password } });
    assert.equal(response.status(), 201);
    return (await response.json()).access_token;
  };
  async function fixture(path, data, bearer) {
    const result = await api.post(path, { data, headers: bearer ? headers(bearer) : {} });
    assert.equal(result.status(), 201, `${path} fixture failed`);
    return result.json();
  }
  async function browserPage(token, width = 390, touch = false) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce', hasTouch: touch, isMobile: touch });
    await page.route('**/*', route => localHosts.includes(new URL(route.request().url()).hostname)
      ? route.fallback() : route.abort());
    if (token) {
      await page.addInitScript(value => {
        if (!localStorage.getItem('token')) localStorage.setItem('token', value);
      }, token);
    }
    page.on('pageerror', error => pageErrors.push(error.message));
    return page;
  }
  const goto = (page, path) => page.goto(new URL(path, webURL).href);

  try {
    await fixture('/user', { email: ownerEmail, password, role: 'store_owner' });
    const memberAccount = await fixture('/user', { email: memberEmail, password, role: 'user' });
    const owner = await authenticate(ownerEmail, password);
    const member = await authenticate(memberEmail, password);
    const store = await fixture('/store', { name: `UI műhely ${suffix}` }, owner);
    const foreign = await fixture('/store', { name: `Másik műhely ${suffix}` }, owner);
    const product = await fixture(`/product/store/${store.id}`, {
      name: 'UI próbatáska', price: 1500, stock: 6, categoryName: `Próba ${suffix}`,
    }, owner);
    const storePath = `/stores/${store.id}`;
    const builderPath = `${storePath}/builder`;
    const shopPath = `/shop/${store.slug}`;
    const role = await fixture(`/store-team/store/${store.id}/roles`, {
      name: 'Delegált szerkesztő', canEditBuilder: true, canManageProducts: true,
    }, owner);
    const page = await browserPage(owner);
    const membersPath = `/store-team/store/${store.id}/members`;
    await goto(page, `${storePath}/team`);
    await page.getByLabel('Tag Email címe (már regisztrált)').fill(memberEmail);
    await page.getByLabel('Szerepkör (Opcionális)').selectOption(role.id);
    const invitation = page.waitForResponse(response => response.request().method() === 'POST' &&
      new URL(response.url()).pathname === membersPath);
    const accepted = page.waitForEvent('dialog');
    await page.getByRole('button', { name: /Meghívás/ }).click();
    const invitationDialog = await accepted;
    assert.equal(invitationDialog.message(), 'Sikeres meghívás!');
    await invitationDialog.accept();
    const invitationResponse = await invitation;
    assert.equal(invitationResponse.status(), 201);
    const membership = await invitationResponse.json();
    const invitedRow = page.getByRole('row').filter({ hasText: memberEmail });
    await invitedRow.getByText('Delegált szerkesztő').waitFor();

    await goto(page, builderPath);
    const menu = page.getByRole('button', { name: 'Menü', exact: true });
    await menu.focus();
    assert.ok(await menu.evaluate(node =>
      matchMedia('(prefers-reduced-motion: reduce)').matches &&
      Number.parseFloat(getComputedStyle(node).transitionDuration) < 0.01 &&
      getComputedStyle(node).outlineStyle !== 'none'));
    await page.keyboard.press('Enter');
    const menuDialog = page.getByRole('dialog', { name: 'Boltkezelés' });
    await menuDialog.waitFor();
    assert.ok(await menuDialog.getByRole('button', { name: 'Menü bezárása' }).evaluate(node => document.activeElement === node));
    await page.keyboard.press('Escape');
    await menuDialog.waitFor({ state: 'hidden' });
    assert.ok(await menu.evaluate(node => document.activeElement === node));
    for (const width of [360, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, `Builder overflow at ${width}`);
    }
    await page.setViewportSize({ width: 390, height: 900 });

    const palette = page.getByRole('button', { name: /Blokkok/ });
    const inspector = page.getByRole('region', { name: 'Szerkesztési beállítások' });
    const canvas = page.getByRole('region', { name: 'Szerkesztővászon' });
    for (const [name, type] of [
      [/Üres Doboz/, 'EMPTY_BOX'], [/Logó/, 'LOGO'], [/Menü Linkek/, 'NAV'], [/Főcím/, 'HERO'],
      [/Szöveg/, 'TEXT'], [/^🔘 Gomb$/, 'BUTTON'], [/Kép/, 'IMAGE'], [/Termék Rács/, 'PRODUCT_GRID'],
    ]) {
      await palette.click();
      const item = page.getByRole('button', { name });
      await item.focus();
      await page.keyboard.press('Enter');
      await canvas.locator(`[data-block-type="${type}"][id^="block-"]`).waitFor();
      assert.ok(await inspector.evaluate(node => document.activeElement === node));
      if (type === 'IMAGE') {
        const picture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/x1sAAAAASUVORK5CYII=', 'base64');
        await inspector.getByLabel('Kép feltöltése').setInputFiles({ name: 'fixture.png', mimeType: 'image/png', buffer: picture });
        await inspector.getByLabel('KÉP ALÁÍRÁS').fill('Helyi próbakép');
        await canvas.getByRole('img', { name: 'Helyi próbakép' }).waitFor();
      }
    }
    await inspector.getByRole('checkbox', { name: /UI próbatáska/ }).check();
    await canvas.getByText('UI próbatáska').waitFor();

    const box = canvas.getByRole('group', { name: 'Blokk: Doboz' });
    await box.focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.blockType), 'LOGO');
    await box.focus();
    await page.keyboard.press('Enter');
    await inspector.getByRole('button', { name: 'Blokk hozzáadása a dobozhoz' }).click();
    await page.getByRole('button', { name: /Szöveg/ }).click();
    await inspector.getByLabel('SZÖVEG TARTALMA').fill('Beágyazott tesztszöveg');
    const placement = inspector.getByRole('checkbox', { name: 'Strukturált elrendezés', exact: true });
    assert.equal(await placement.isChecked(), true);
    await placement.uncheck();
    await inspector.getByRole('spinbutton', { name: 'Szélesség (px)', exact: true }).fill('180');
    await inspector.getByRole('spinbutton', { name: 'X (px)', exact: true }).fill('20');
    const nestedId = await box.locator('[data-nested=true]').getAttribute('id');
    await page.waitForFunction(id => document.getElementById(id)?.offsetLeft === 20, nestedId);
    await inspector.getByRole('button', { name: 'Duplikálás' }).press('Enter');
    assert.equal(await box.getByText('Beágyazott tesztszöveg').count(), 2);
    await inspector.getByRole('button', { name: 'Törlés', exact: true }).press('Enter');
    assert.equal(await box.getByText('Beágyazott tesztszöveg').count(), 1);
    const firstHero = canvas.locator('[data-block-type="HERO"][id^="block-"]');
    const heroId = await firstHero.getAttribute('id');
    await firstHero.focus();
    await page.keyboard.press('Enter');
    await inspector.getByRole('button', { name: 'Feljebb' }).press('Enter');
    assert.equal(await canvas.locator('[data-block-type]').evaluateAll((nodes, id) =>
      nodes.findIndex(node => node.id === id) < nodes.findIndex(node => node.dataset.blockType === 'NAV'), heroId), true);

    await page.getByText('Helyi vázlat elmentve.', { exact: true }).waitFor();
    // Keep the original data-loss warning test deterministic when a vázlat cannot be saved.
    await page.evaluate(() => {
      window.originalDraftOpen = indexedDB.open.bind(indexedDB);
      indexedDB.open = (name, version) => {
        if (name === 'store-builder-drafts') throw new DOMException('Synthetic quota failure', 'QuotaExceededError');
        return window.originalDraftOpen(name, version);
      };
    });
    await palette.click();
    const dragData = await page.evaluateHandle(() => new DataTransfer());
    await page.getByRole('button', { name: /Szöveg/ }).dispatchEvent('dragstart', { dataTransfer: dragData });
    await canvas.getByLabel('Oldal tartalma').dispatchEvent('drop', { dataTransfer: dragData });
    assert.equal(await canvas.locator('[data-block-type="TEXT"][data-nested=false]').count(), 2);
    await dragData.dispose();
    await page.getByText('A helyi vázlat mentése sikertelen.', { exact: true }).waitFor();

    await menu.click();
    page.once('dialog', warning => warning.dismiss());
    await menuDialog.getByRole('link', { name: /Termékek/ }).click();
    assert.ok(page.url().endsWith(builderPath));
    await page.keyboard.press('Escape');
    await page.evaluate(() => { indexedDB.open = window.originalDraftOpen; delete window.originalDraftOpen; });
    const save = page.getByRole('button', { name: 'MENTÉS ADATBÁZISBA' });
    await save.click();
    await page.getByRole('status').filter({ hasText: 'sikeresen mentve' }).waitFor();
    await page.getByText(/^Szerverre mentve /).waitFor();
    await page.route('**/component/page/*', route => route.abort(), { times: 1 });
    await goto(page, shopPath);
    await page.getByRole('alert').filter({ hasText: 'Az oldal tartalma nem érhető el' }).waitFor();
    await page.getByRole('button', { name: 'Újrapróbálás' }).click();
    await page.getByText('Beágyazott tesztszöveg').waitFor();
    await page.getByText('UI próbatáska').waitFor();
    await page.getByRole('img', { name: 'Helyi próbakép' }).waitFor();
    console.log('Builder palette (eight types), focus, keyboard movement, nested editing and persistence verified.');
    const touchPage = await browserPage(owner, 390, true);
    await goto(touchPage, builderPath);
    await touchPage.getByRole('button', { name: /Főcím/ }).tap();
    await touchPage.getByRole('region', { name: 'Szerkesztési beállítások' }).waitFor();
    await touchPage.close();

    await goto(page, '/stores');
    const otherStore = page.getByRole('article', { name: foreign.name, exact: true });
    await otherStore.getByRole('button', { name: 'Kezelés' }).press('Enter');
    await page.waitForURL(`**/stores/${foreign.id}`);
    await page.getByRole('button', { name: 'Menü', exact: true }).click();
    await page.getByRole('dialog', { name: 'Boltkezelés' }).getByRole('link', { name: /Összes bolt/ }).click();
    await page.waitForURL('**/stores');
    console.log('Touch palette and switching stores through keyboard-accessible navigation verified.');


    const delegate = await browserPage(member);
    await goto(delegate, builderPath);
    await delegate.getByText('Boltszerkesztő zárolva').waitFor();
    await goto(delegate, `${storePath}/products`);
    await delegate.getByRole('heading', { name: 'Termékek' }).waitFor();
    await goto(delegate, `/stores/${foreign.id}/builder`);
    await delegate.getByText('Boltszerkesztő zárolva').waitFor();
    await goto(delegate, `${storePath}/team`);
    await delegate.getByText('Csapatkezelés tiltva').waitFor();
    await goto(delegate, `/stores/${foreign.id}/products`);
    await delegate.getByText('Termékkezelés zárolva').waitFor();
    console.log('Delegated product access is scoped to the assigned tenant; owner/admin builder and team restrictions hold.');

    await goto(page, `${storePath}/products/new`);
    const itemName = `Nyilvános termék ${suffix}`;
    await page.getByLabel('Termék neve', { exact: true }).fill(itemName);
    await page.getByLabel('Ár (Ft)', { exact: true }).fill('2400');
    await page.getByLabel('Készlet (db)', { exact: true }).fill('5');
    await page.getByLabel('Kategória', { exact: true }).fill(`Kategória ${suffix}`);
    await page.getByRole('button', { name: 'MENTÉS', exact: true }).click();
    await page.waitForURL(`**${storePath}`);
    await goto(page, `${storePath}/products`);
    let row = page.locator('div.group').filter({ has: page.getByRole('heading', { name: itemName }) });
    await row.getByTitle('Termék szerkesztése').click();
    await page.getByLabel('Termék neve', { exact: true }).fill(`${itemName} frissítve`);
    await page.getByRole('button', { name: 'Módosítások mentése' }).click();
    await page.waitForURL(`**${storePath}/products`);
    row = page.locator('div.group').filter({ has: page.getByRole('heading', { name: `${itemName} frissítve` }) });
    page.once('dialog', dialog => dialog.accept());
    await row.getByTitle('Termék törlése').click();
    await row.waitFor({ state: 'hidden' });
    console.log('Product creation, category assignment, editing and deletion verified.');

    if (process.env.SMOKE_ADMIN_PASSWORD) {
      const administrator = await authenticate(process.env.SMOKE_ADMIN_EMAIL || 'admin@platform.hu', process.env.SMOKE_ADMIN_PASSWORD);
      for (let index = 0; index < 33; index++) {
        await fixture('/notifications/send-user', {
          user_id: memberAccount.id, message: `Lapozási próba ${index}`,
        }, administrator);
      }
      await delegate.route('**/notifications/read-all', route => route.fulfill({ status: 503 }), { times: 1 });
      await goto(delegate, '/customer/profile');
      const bell = delegate.getByRole('button', { name: /Értesítések/ });
      await delegate.getByRole('button', { name: /Értesítések, \d+ olvasatlan/ }).click();
      const inbox = delegate.getByRole('region', { name: 'Értesítések listája' });
      await inbox.getByRole('alert').waitFor();
      assert.match(await bell.getAttribute('aria-label'), /olvasatlan/);
      assert.equal(await inbox.getByRole('listitem').count(), 30);
      await delegate.keyboard.press('Escape');
      await inbox.waitFor({ state: 'hidden' });
      const markRead = delegate.waitForResponse(response => new URL(response.url()).pathname === '/notifications/read-all');
      await bell.click();
      assert.ok((await markRead).ok());
      await inbox.getByRole('button', { name: 'Régebbi értesítések' }).click();
      await inbox.getByText('Lapozási próba 0', { exact: true }).waitFor();
      assert.ok((await inbox.getByRole('listitem').count()) >= 33);
      await inbox.getByRole('button', { name: 'Értesítés törlése: Lapozási próba 0' }).click();
      await inbox.getByText('Lapozási próba 0', { exact: true }).waitFor({ state: 'hidden' });
      await delegate.keyboard.press('Escape');
      console.log('Notification pagination, failed read recovery and deletion verified.');

      const admin = await browserPage(administrator);
      await goto(admin, builderPath);
      await admin.getByRole('button', { name: 'MENTÉS ADATBÁZISBA' }).waitFor();
      await fixture('/categories', { name: `Kategória ${suffix}`, storeId: store.id }, owner);
      await goto(admin, '/admin/categories?storeId=' + store.id);
      const category = admin.getByRole('row').filter({ hasText: `Kategória ${suffix}` });
      const editCategory = category.getByRole('button', { name: 'Szerkesztés' });
      await editCategory.click();
      const dialog = admin.getByRole('dialog', { name: 'Kategória szerkesztése' });
      await dialog.waitFor();
      await admin.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      assert.ok(await editCategory.evaluate(node => document.activeElement === node));
      await editCategory.click();
      await dialog.getByLabel('Kategória Neve', { exact: true }).fill(`Átnevezett ${suffix}`);
      await dialog.getByRole('button', { name: 'Mentés' }).click();
      await dialog.waitFor({ state: 'hidden' });
      const renamed = admin.getByRole('row').filter({ hasText: `Átnevezett ${suffix}` });
      admin.once('dialog', confirmation => confirmation.accept());
      await renamed.getByRole('button', { name: 'Törlés' }).click();
      await renamed.waitFor({ state: 'hidden' });
      console.log('Category edit dialog restores focus and category edit and delete persist.');

      const plugin = await fixture('/plugins', {
        name: `Helyi próba ${suffix}`, identifier: `local-fixture-${suffix}`, version: '1.0.0',
        sdk_version: '1.0', category: 'other', ui_manifest: { authType: 'API_KEY',
          fields: [
            { name: 'apiKey', label: 'Helyi tesztkulcs', type: 'password' },
            { name: 'label', label: 'Helyi megnevezés', type: 'text' },
          ] },
      }, administrator);
      await goto(page, `${storePath}/plugins`);
      const pluginCard = page.getByRole('article', { name: plugin.name, exact: true });
      const installation = page.waitForResponse(response =>
        new URL(response.url()).pathname === '/installed-plugins' && response.request().method() === 'POST');
      await pluginCard.getByRole('button', { name: 'Telepítés' }).click();
      const installed = await installation;
      assert.equal(installed.status(), 201);
      const installedId = (await installed.json()).id;
      await page.getByLabel('Helyi tesztkulcs').fill('local-synthetic-value');
      await page.getByLabel('Helyi megnevezés').fill('Tesztbeállítás');
      page.once('dialog', confirmation => confirmation.accept());
      const updatedPlugin = page.waitForResponse(response =>
        new URL(response.url()).pathname === `/installed-plugins/${installedId}` && response.request().method() === 'PATCH');
      await page.getByRole('button', { name: 'Beállítások Mentése' }).click();
      assert.ok((await updatedPlugin).ok());
      await page.reload();
      assert.equal(await page.getByLabel('Helyi megnevezés').inputValue(), 'Tesztbeállítás');
      assert.equal(await page.getByLabel('Helyi tesztkulcs').inputValue(), '');
      assert.match(await page.getByLabel('Helyi tesztkulcs').getAttribute('placeholder'), /Mentve/);
      console.log('Synthetic plugin installation, a labeled field, save and reload verified.');
    }

    await goto(delegate, `${shopPath}/product/${product.id}`);
    const add = delegate.getByRole('button', { name: /Kosárba rakom/ });
    await add.focus();
    await add.press('Enter');
    const cart = delegate.getByRole('dialog', { name: 'Kosarad' });
    await cart.waitFor();
    assert.ok(await cart.getByRole('button', { name: 'Kosár bezárása' }).evaluate(node => document.activeElement === node));
    await delegate.keyboard.press('Escape');
    await cart.waitFor({ state: 'hidden' });
    assert.ok(await add.evaluate(node => document.activeElement === node));
    await add.click();
    await cart.getByRole('link', { name: /Tovább a pénztárhoz/ }).click();
    for (const [name, value] of Object.entries({
      Név: 'Teszt vásárló', Email: memberEmail, Telefon: '0612345678',
      Irányítószám: '1234', Város: 'Budapest', Cím: 'Teszt utca 7.',
    })) await delegate.getByLabel(name, { exact: true }).fill(value);
    await delegate.getByRole('checkbox', { name: /Szeretnék értesülni/ }).check();
    await delegate.getByRole('button', { name: 'Utánvét' }).click();
    const orderResponse = delegate.waitForResponse(response =>
      new URL(response.url()).pathname === '/order' && response.request().method() === 'POST');
    delegate.on('dialog', dialog => dialog.accept());
    await delegate.getByRole('button', { name: /Fizetés •/ }).click();
    const order = await orderResponse;
    assert.equal(order.status(), 201);
    const mine = await api.get('/order/my-orders', { headers: headers(member) });
    const orderId = (await order.json()).id;
    assert.ok((await mine.json()).some(item => item.id === orderId));
    await delegate.setViewportSize({ width: 320, height: 844 });
    await goto(delegate, '/customer/dashboard');
    const ownOrder = delegate.locator(`a[href="/customer/orders/${orderId}"]`);
    await ownOrder.waitFor();
    assert.ok(await delegate.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await ownOrder.click();
    await delegate.getByRole('heading', { name: 'Rendelésem Részletei' }).waitFor();
    assert.ok(await delegate.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await goto(delegate, shopPath);
    await delegate.getByRole('button', { name: /Kosár, 0 termék/ }).click();
    await delegate.getByRole('dialog', { name: 'Kosarad' }).waitFor();
    assert.ok(await delegate.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await delegate.setViewportSize({ width: 390, height: 900 });
    await goto(page, `${storePath}/orders`);
    const orderRow = page.getByRole('row').filter({ hasText: orderId });
    await orderRow.getByRole('link', { name: 'Részletek' }).click();
    await page.waitForURL(`**/${orderId}`);
    await page.getByText(orderId, { exact: true }).waitFor();
    await goto(page, storePath);
    await page.getByText('Összes rendelés', { exact: true }).waitFor();
    const analyticsPath = `${apiURL.origin}/analytics/store/${store.id}?calendar=iso`;
    for (const [status, payload] of [[503, { message: 'Synthetic unavailable' }], [200, {}]]) {
      await page.route(analyticsPath, route => route.fulfill({
        status, json: payload, headers: { 'Access-Control-Allow-Origin': webURL.origin },
      }), { times: 1 });
      await goto(page, storePath);
      await page.getByRole('alert').filter({ hasText: 'Az analitika betöltése sikertelen.' }).waitFor();
      assert.equal(await page.getByText('Összes rendelés', { exact: true }).count(), 0);
      await page.getByRole('button', { name: 'Újrapróbálás' }).click();
      await page.getByText('Összes rendelés', { exact: true }).waitFor();
    }
    await goto(page, `${storePath}/marketing`);
    const campaign = `Acceptance campaign ${suffix}`;
    await page.getByRole('textbox').fill(campaign);
    const sent = page.waitForResponse(response =>
      new URL(response.url()).pathname === `/notifications/store/${store.id}/marketing` && response.request().method() === 'POST');
    await page.getByRole('button', { name: /Értesítés Kiküldése/ }).click();
    assert.equal((await sent).status(), 201);
    await page.getByText('Anti-Spam Védelem Aktív').waitFor();
    const received = await api.get('/notifications/my-notifications', { headers: headers(member) });
    assert.ok((await received.json()).some(entry => entry.message.includes(campaign)));
    console.log('Owner could open the order, view analytics and send a campaign to its buyer.');

    let foreignProduct;
    for (let count = 1; count <= 31; count++) {
      foreignProduct = await fixture(`/product/store/${foreign.id}`, {
        name: `Lapozási próba ${count}`, price: 500, stock: 1, categoryName: 'Lapozási kategória',
      }, owner);
    }
    await goto(page, `/stores/${foreign.id}/products`);
    const pagination = page.getByRole('navigation', { name: 'Lapozás' });
    await pagination.getByText('1. oldal / 2', { exact: true }).waitFor();
    await pagination.getByRole('button', { name: 'Következő' }).click();
    await pagination.getByText('2. oldal / 2', { exact: true }).waitFor();
    await page.getByRole('heading', { name: 'Lapozási próba 1', exact: true }).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'Lapozási próba 31', exact: true }).count(), 0);
    await pagination.getByRole('button', { name: 'Előző' }).click();
    await page.getByRole('heading', { name: 'Lapozási próba 31', exact: true }).waitFor();
    console.log('Product management fetched and navigated two server pages.');
    for (const [path, item] of [[shopPath, product], [`/shop/${foreign.slug}`, foreignProduct]]) {
      await goto(delegate, `${path}/product/${item.id}`);
      await delegate.getByRole('button', { name: /Kosárba rakom/ }).click();
      const currentCart = delegate.getByRole('dialog', { name: 'Kosarad' });
      await currentCart.getByText(item.name, { exact: true }).waitFor();
      const other = item.id === product.id ? foreignProduct.name : product.name;
      assert.equal(await currentCart.getByText(other, { exact: true }).count(), 0);
    }
    await goto(delegate, `${shopPath}/product/${product.id}`);
    await delegate.reload();
    const baskets = await delegate.evaluate(([first, second]) => [first, second].map(
      slug => JSON.parse(localStorage.getItem(`cart_${slug}`) || '[]').map(item => item.product.id),
    ), [store.slug, foreign.slug]);
    assert.deepEqual(baskets, [[product.id], [foreignProduct.id]]);
    console.log('Two storefront baskets remain independent after navigation and reload.');
    await goto(page, `${storePath}/team`);
    await invitedRow.waitFor();
    const removed = page.waitForResponse(response => response.request().method() === 'DELETE' &&
      new URL(response.url()).pathname === `${membersPath}/${membership.id}`);
    page.once('dialog', dialog => dialog.accept());
    await invitedRow.getByRole('button', { name: 'Törlés' }).click();
    assert.ok((await removed).ok());
    await invitedRow.waitFor({ state: 'detached' });
    await goto(delegate, `${storePath}/products`);
    await delegate.getByText('Termékkezelés zárolva').waitFor();
    console.log('The owner invited and removed a team member through the UI; the existing member token lost access.');
    assert.deepEqual(pageErrors, []);
    console.log('Cart focus and signed-in cash checkout verified against the real order API.');
  } finally {
    await browser.close();
    await api.dispose();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
