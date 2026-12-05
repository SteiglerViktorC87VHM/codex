const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { chromium, request } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const { Client } = require('../../../Backend/node_modules/pg');
const { readPluginConfig } = require('../../../Backend/dist/modules/installed-plugin/plugin-config-encryption');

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

const tag = randomUUID().slice(0, 8);
const password = `Synthetic-${randomUUID()}`;
const headers = token => ({ Authorization: `Bearer ${token}` });

async function run() {
  const db = new Client({
    host: process.env.DATABASE_HOST, port: Number(process.env.DATABASE_PORT),
    user: process.env.DATABASE_USER, password: process.env.DATABASE_PASS, database: process.env.DATABASE_NAME,
  });
  const api = await request.newContext({ baseURL: apiURL.href });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const users = [];
  const stores = [];
  const plugins = [];
  async function fixture(path, data, token) {
    const response = await api.post(path, { data, headers: token ? headers(token) : {} });
    assert.equal(response.status(), 201, path);
    return response.json();
  }
  async function login(email, secret) {
    return (await fixture('/auth/login', { email, password: secret })).access_token;
  }
  async function account(label, role) {
    const email = `p24-${label}-${tag}@example.test`;
    const user = await fixture('/user', { email, password, role });
    users.push(user.id);
    return { id: user.id, email, token: await login(email, password) };
  }
  async function pageFor(token) {
    const page = await browser.newPage();
    await page.route('**/*', route => [apiURL.origin, webURL.origin].includes(new URL(route.request().url()).origin)
      ? route.continue() : route.abort());
    await page.addInitScript(value => {
      if (!localStorage.getItem('token')) localStorage.setItem('token', value);
    }, token);
    page.setDefaultTimeout(7500);
    return page;
  }
  const go = (page, path) => page.goto(new URL(path, webURL).href);
  function watch(page, method, path) {
    const response = page.waitForResponse(result => result.request().method() === method &&
      new URL(result.url()).origin === apiURL.origin && new URL(result.url()).pathname === path, { timeout: 10000 });
    response.catch(() => {}); // The action can fail before the caller awaits the response.
    return response;
  }
  const heading = (page, name) => page.getByRole('heading', { name, exact: true }).waitFor();

  try {
    await db.connect();
    const owner = await account('owner', 'store_owner');
    const delegate = await account('delegate', 'user');
    const otherOwner = await account('foreign', 'store_owner');
    const store = await fixture('/store', { name: `Acceptance ${tag}` }, owner.token);
    stores.push(store.id);
    const foreign = await fixture('/store', { name: `Foreign ${tag}` }, otherOwner.token);
    stores.push(foreign.id);
    const team = `/store-team/store/${store.id}`;
    const management = `/stores/${store.id}`;
    const ownerPage = await pageFor(owner.token);
    const delegatePage = await pageFor(delegate.token);
    const membership = await fixture(`${team}/members`, { email: delegate.email }, owner.token);
    const delegateGet = path => api.get(path, { headers: headers(delegate.token) });
    const check = async (path, status) => assert.equal((await delegateGet(path)).status(), status, path);

    async function createRole(name, labels) {
      await go(ownerPage, `${management}/team`);
      await ownerPage.getByRole('button', { name: /Szerepkörök/ }).click();
      await ownerPage.getByPlaceholder('Rang neve (pl. Raktáros)').fill(name);
      for (const label of labels) await ownerPage.getByRole('checkbox', { name: label }).check();
      const response = watch(ownerPage, 'POST', `${team}/roles`);
      await ownerPage.getByRole('button', { name: /Rang Mentése/ }).click();
      const result = await response;
      assert.equal(result.status(), 201);
      return result.json();
    }

    async function deleteRole(role) {
      const row = ownerPage.locator('.group').filter({ has: ownerPage.getByRole('heading', { name: role.name, exact: true }) });
      const response = watch(ownerPage, 'DELETE', `${team}/roles/${role.id}`);
      ownerPage.once('dialog', dialog => dialog.accept());
      await row.getByTitle('Törlés').click();
      assert.equal((await response).status(), 200);
      await row.waitFor({ state: 'hidden' });
    }

    const endpoints = id => [
      `/store-team/store/${id}/access/products`, `/coupon/store/${id}`, `/order/store/${id}`,
      `/installed-plugins/store/${id}`, `/audit-logs/store/${id}`,
      `/notifications/store/${id}/marketing-status`, `/store-team/store/${id}/members`,
      `/store-team/store/${id}/access/builder`,
    ];
    async function checkPermissions(expected) {
      const paths = endpoints(store.id);
      for (let index = 0; index < paths.length; index++) await check(paths[index], expected[index]);
      for (const path of endpoints(foreign.id)) await check(path, 403);
    }
    await checkPermissions([403, 403, 403, 403, 403, 403, 403, 403]);
    await go(delegatePage, `${management}/coupons`);
    await heading(delegatePage, 'Kuponkezelés zárolva');

    // The application changes a member's role by removing and inviting the member again.
    async function assign(previous, role) {
      const removed = await api.delete(`${team}/members/${previous.id}`, { headers: headers(owner.token) });
      assert.equal(removed.status(), 200);
      return fixture(`${team}/members`, { email: delegate.email, roleId: role.id }, owner.token);
    }

    const catalogRole = await createRole('Termékes szerepkör', [/Termék Kezelés/]);
    const catalogMember = await assign(membership, catalogRole);
    await checkPermissions([204, 200, 403, 403, 403, 403, 403, 403]);
    await go(delegatePage, `${management}/coupons`);
    await heading(delegatePage, 'Kuponok');

    const combined = await createRole('Összetett szerepkör', [
      /Termék Kezelés/, /Rendelés Kezelés/, /Bővítmények/, /Tevékenységnapló/,
      /Vásárlók & Hírlevél/, /Csapat Kezelés/, /Page Builder/,
    ]);
    const activeMember = await assign(catalogMember, combined);
    await checkPermissions([204, 200, 200, 200, 200, 200, 200, 403]);
    for (const [section, title] of [
      ['orders', 'Rendelések'], ['plugins', 'Integrációk & API'], ['marketing', /Vásárlók Elérése/],
      ['team', 'Csapatkezelés'], ['audit-logs', /Bolt Tevékenységnapló/], ['builder', 'Boltszerkesztő zárolva'],
    ]) {
      await go(delegatePage, `${management}/${section}`);
      await heading(delegatePage, title);
    }

    await go(delegatePage, `${management}/coupons`);
    await heading(delegatePage, 'Kuponok');
    const staleCode = `REVOKED-${tag.toUpperCase()}`;
    await delegatePage.getByRole('textbox', { name: 'Kuponkód' }).fill(staleCode);
    await delegatePage.getByRole('spinbutton', { name: 'Kedvezmény értéke' }).fill('15');
    await deleteRole(combined);
    const { rows } = await db.query('SELECT "roleId" FROM store_member WHERE id = $1 AND "storeId" = $2', [activeMember.id, store.id]);
    assert.deepEqual(rows, [{ roleId: null }]);
    // The delegate retains the original session and browser tab across the revocation.
    await checkPermissions([403, 403, 403, 403, 403, 403, 403, 403]);
    const denied = watch(delegatePage, 'POST', `/coupon/store/${store.id}`);
    const feedback = delegatePage.waitForEvent('dialog');
    await delegatePage.getByRole('button', { name: /Kupon létrehozása/ }).click();
    assert.equal((await denied).status(), 403);
    const deniedDialog = await feedback;
    assert.match(deniedDialog.message(), /jogosultság/i);
    await deniedDialog.accept();
    assert.equal(await delegatePage.getByRole('textbox', { name: 'Kuponkód' }).inputValue(), staleCode);
    assert.equal((await db.query('SELECT count(*)::int AS count FROM coupons WHERE code = $1', [staleCode])).rows[0].count, 0);
    await delegatePage.reload();
    await heading(delegatePage, 'Kuponkezelés zárolva');
    console.log(JSON.stringify({ id: 'H-TEAM-COMBOS.roles-and-revocation', status: 'PASS' }));

    const adminToken = await login(process.env.SMOKE_ADMIN_EMAIL || 'admin@platform.hu', process.env.SMOKE_ADMIN_PASSWORD);
    const adminPage = await pageFor(adminToken);
    async function checkProtectedDelete(endpoint, id) {
      assert.equal((await api.delete(`${endpoint}/${id}`, { headers: headers(delegate.token) })).status(), 403);
      assert.equal((await api.delete(`${endpoint}/invalid-id`, { headers: headers(adminToken) })).status(), 400);
    }
    async function selectStore(name) {
      await adminPage.getByRole('button', { name: /Összes Bolt/ }).click();
      await adminPage.getByRole('textbox', { name: 'Bolt keresése' }).fill(name);
      await adminPage.getByRole('button', { name: new RegExp(name) }).click();
      await adminPage.waitForURL(url => url.searchParams.get('storeId') === store.id);
    }

    async function editAndDelete({ endpoint, rowName, id, dialogTitle, field, otherRowName, read }) {
      const row = name => adminPage.getByRole('row').filter({ hasText: name });
      assert.equal(await row(otherRowName).count(), 0);
      const before = await read();
      await row(rowName).getByRole('button', { name: 'Szerkesztés' }).click();
      const dialog = adminPage.getByRole('dialog', { name: dialogTitle });
      const input = dialog.getByLabel(field);
      await input.fill('');
      await dialog.getByRole('button', { name: 'Mentés' }).click();
      assert.equal(await input.evaluate(node => node.validity.valueMissing && node === document.activeElement), true);
      assert.deepEqual(await read(), before);
      const updated = `${rowName} módosítva`;
      await input.fill(updated);
      const patched = watch(adminPage, 'PATCH', `${endpoint}/${id}`);
      await dialog.getByRole('button', { name: 'Mentés' }).click();
      assert.equal((await patched).status(), 200);
      await dialog.waitFor({ state: 'hidden' });
      assert.equal((await read()).find(record => record.id === id).label, updated);
      await adminPage.reload();
      await row(updated).waitFor();
      const remove = row(updated).getByRole('button', { name: 'Törlés' });
      adminPage.once('dialog', confirm => confirm.dismiss());
      await remove.click();
      assert.equal((await read()).find(record => record.id === id).label, updated);
      const deleted = watch(adminPage, 'DELETE', `${endpoint}/${id}`);
      adminPage.once('dialog', confirm => confirm.accept());
      await remove.click();
      assert.equal((await deleted).status(), 200);
      await row(updated).waitFor({ state: 'hidden' });
      const after = await read();
      assert.deepEqual(after, before.filter(record => record.id !== id));
    }

    const pageTitle = `Helyi oldal ${tag}`;
    const foreignTitle = `Másik oldal ${tag}`;
    const localPage = await fixture('/page', { title: pageTitle, slug: `local-${tag}`, storeId: store.id }, adminToken);
    const foreignPage = await fixture('/page', { title: foreignTitle, slug: `foreign-${tag}`, storeId: foreign.id }, adminToken);
    await checkProtectedDelete('/page', localPage.id);
    await go(delegatePage, '/admin/pages');
    await delegatePage.waitForURL('**/stores');
    const globalList = watch(adminPage, 'GET', '/page');
    await go(adminPage, '/admin/pages');
    await adminPage.getByText(foreignTitle, { exact: true }).waitFor();
    const scopedList = watch(adminPage, 'GET', '/page');
    await selectStore(store.name);
    const filteredPages = await scopedList;
    assert.equal(new URL(filteredPages.url()).searchParams.get('storeId'), store.id);
    assert.equal(filteredPages.status(), 200);
    const expectedPages = (await db.query('SELECT id FROM pages WHERE "storeId" = $1 ORDER BY id', [store.id])).rows.map(page => page.id);
    assert.deepEqual((await filteredPages.json()).map(page => page.id).sort(), expectedPages);
    const globalBytes = (await (await globalList).body()).length;
    const scopedBytes = (await filteredPages.body()).length;
    assert.ok(scopedBytes < globalBytes);
    await adminPage.getByText(pageTitle, { exact: true }).waitFor();
    await editAndDelete({
      endpoint: '/page', rowName: pageTitle, id: localPage.id, dialogTitle: 'Oldal szerkesztése',
      field: 'Oldal Címe (Title)', otherRowName: foreignTitle,
      read: async () => (await db.query('SELECT id, title AS label, slug, "storeId" FROM pages WHERE id = ANY($1::uuid[]) ORDER BY id',
        [[localPage.id, foreignPage.id]])).rows,
    });
    console.log(JSON.stringify({ id: 'H-ADMIN-PAGES-CRUD.filter-edit-delete', status: 'PASS', globalBytes, scopedBytes }));

    const categoryName = `Próba kategória ${tag}`;
    const foreignName = `Másik kategória ${tag}`;
    const categorySlug = `separate-slug-${tag}`;
    const localCategory = await fixture('/categories', { name: categoryName, slug: categorySlug, storeId: store.id }, adminToken);
    const foreignCategory = await fixture('/categories', { name: foreignName, storeId: foreign.id }, adminToken);
    await checkProtectedDelete('/categories', localCategory.id);
    await go(delegatePage, '/admin/categories');
    await delegatePage.waitForURL('**/stores');
    await go(adminPage, '/admin/categories');
    await selectStore(store.name);
    const search = adminPage.getByPlaceholder(/Keresés kategória neve/);
    await search.fill(`empty-${tag}`);
    await search.press('Enter');
    await adminPage.getByText('Nincs kategória a megadott szűrésekkel.', { exact: true }).waitFor();
    await search.fill(categoryName);
    await search.press('Enter');
    await adminPage.getByText(categoryName, { exact: true }).waitFor();
    await search.fill(categorySlug);
    await search.press('Enter');
    await adminPage.waitForURL(url => url.searchParams.get('search') === categorySlug);
    await adminPage.getByText(categoryName, { exact: true }).waitFor();
    await editAndDelete({
      endpoint: '/categories', rowName: categoryName, id: localCategory.id, dialogTitle: 'Kategória szerkesztése',
      field: 'Kategória Neve', otherRowName: foreignName,
      read: async () => (await db.query('SELECT id, name AS label, slug, "storeId" FROM category WHERE id = ANY($1::uuid[]) ORDER BY id',
        [[localCategory.id, foreignCategory.id]])).rows,
    });
    console.log(JSON.stringify({ id: 'H-ADMIN-CATEGORY-CRUD.filter-edit-delete', status: 'PASS' }));

    await go(ownerPage, `${management}/orders`);
    await ownerPage.getByText('Még nincsenek rendelések ebben a boltban.', { exact: true }).waitFor();
    const orders = (await db.query(
      `INSERT INTO orders (store_id, total, status, "paymentMethod", created_at)
       SELECT $1, 1500, 'PROCESSING', 'cash', now() - n * interval '1 minute'
       FROM generate_series(0, 30) AS n RETURNING id, created_at`, [store.id]
    )).rows.sort((left, right) => right.created_at - left.created_at);
    const foreignOrder = (await db.query(
      'INSERT INTO orders (store_id, total) VALUES ($1, 1000) RETURNING id', [foreign.id]
    )).rows[0];
    const orderRole = await createRole('Rendeléskezelő szerepkör', [/Rendelés Kezelés/]);
    const orderMember = await assign(activeMember, orderRole);
    const orderPath = `/order/store/${store.id}`;
    const invoicePath = `/order/${orders[0].id}/invoice-status`;
    await check(invoicePath, 200);
    await check(`/order/${foreignOrder.id}/invoice-status`, 403);
    const orderIds = page => page.getByRole('row').locator('td:first-child.font-mono').allTextContents();
    for (const page of [ownerPage, delegatePage]) {
      const first = watch(page, 'GET', orderPath);
      await go(page, `${management}/orders`);
      assert.equal((await first).status(), 200);
      await page.getByText(orders[0].id, { exact: true }).waitFor();
      assert.deepEqual(await orderIds(page), orders.slice(0, 30).map(order => order.id));
      const second = watch(page, 'GET', orderPath);
      await page.getByRole('button', { name: 'Következő' }).click();
      const result = await second;
      assert.equal(result.status(), 200);
      assert.equal(new URL(result.url()).searchParams.get('page'), '2');
      await page.getByText(orders[30].id, { exact: true }).waitFor();
      assert.deepEqual(await orderIds(page), [orders[30].id]);
      await page.getByRole('button', { name: 'Előző' }).click();
      await page.getByText(orders[0].id, { exact: true }).waitFor();
    }
    await go(ownerPage, `${management}/team`);
    await ownerPage.getByRole('button', { name: /Szerepkörök/ }).click();
    await deleteRole(orderRole);
    await check(invoicePath, 403);
    console.log(JSON.stringify({ id: 'H-ORDERS-FILTER.pagination', status: 'PASS' }));
    console.log(JSON.stringify({ id: 'H-TEAM-COMBOS.invoice-status', status: 'PASS' }));

    const pluginName = `Helyi integráció ${tag}`;
    const plugin = await fixture('/plugins', {
      name: pluginName, identifier: `fixture-${tag}`, version: '1', sdk_version: '1', category: 'other',
      ui_manifest: { authType: 'API_KEY', fields: [
        { name: 'credential', type: 'password', label: 'Próba titok' },
        { name: 'display', type: 'text', label: 'Megjelenítési név' },
      ] },
    }, adminToken);
    plugins.push(plugin.id);
    const pluginRole = await createRole('Plugin szerepkör', [/Bővítmények/]);
    await assign(orderMember, pluginRole);
    await go(delegatePage, `${management}/plugins`);
    const card = delegatePage.getByRole('article', { name: pluginName });
    const enabled = card.getByRole('switch', { name: `${pluginName} engedélyezése` });
    const add = watch(delegatePage, 'POST', '/installed-plugins');
    await card.getByRole('button', { name: 'Telepítés' }).click();
    const added = await add;
    assert.equal(added.status(), 201);
    const installation = await added.json();
    const installPath = `/installed-plugins/${installation.id}`;
    const readInstallation = async () => (await db.query('SELECT * FROM installed_plugins WHERE id = $1', [installation.id])).rows[0];
    assert.equal((await readInstallation()).enabled, true);
    const other = await fixture('/installed-plugins', { store_id: foreign.id, plugin_id: plugin.id, enabled: true }, otherOwner.token);
    const otherInstallation = async () => (await db.query('SELECT * FROM installed_plugins WHERE id = $1', [other.id])).rows[0];
    const originalForeign = await otherInstallation();
    assert.equal((await delegateGet(`/installed-plugins/store/${foreign.id}`)).status(), 403);
    const secret = card.getByLabel('Próba titok');
    const display = card.getByLabel('Megjelenítési név');
    const secretValue = `Synthetic-first-${randomUUID()}`;
    const replacement = `Synthetic-replacement-${randomUUID()}`;
    function checkStored(row, credential, name) {
      assert.equal(row.config.__codexInstalledPluginConfig, 1);
      assert.equal(row.config.keyId, process.env.PLUGIN_CONFIG_ACTIVE_KEY);
      assert.equal(Buffer.from(row.config.tag, 'base64url').length, 16);
      assert.ok(!JSON.stringify(row.config).includes(credential));
      const config = readPluginConfig(row);
      assert.ok(config.credential === credential, 'The fixture credential did not decrypt to the expected value');
      assert.equal(config.display, name);
    }
    async function savePlugin(status, message) {
      const dialog = delegatePage.waitForEvent('dialog');
      const saved = watch(delegatePage, 'PATCH', installPath);
      await card.getByRole('button', { name: 'Beállítások Mentése' }).click();
      const response = await saved;
      assert.equal(response.status(), status);
      const feedback = await dialog;
      assert.match(feedback.message(), message);
      await feedback.accept();
      if (response.ok()) return response.json();
    }
    await secret.fill(secretValue);
    await display.fill('Első név');
    const configured = await savePlugin(200, /sikeresen/);
    assert.deepEqual(configured.config, { display: 'Első név' });
    assert.deepEqual(configured.configuredSecrets, ['credential']);
    checkStored(await readInstallation(), secretValue, 'Első név');

    const adminHeaders = headers(adminToken);
    const hidden = await api.patch(installPath, {
      headers: adminHeaders, data: { config: { display: 'Első név', fixtureExtra: 'Internal test value' } },
    });
    assert.equal(hidden.status(), 200);
    assert.deepEqual((await hidden.json()).config, { display: 'Első név' });
    await delegatePage.reload();
    await secret.waitFor();
    assert.equal(await secret.getAttribute('type'), 'password');
    assert.equal(await secret.inputValue(), '');
    assert.match(await secret.getAttribute('placeholder'), /Mentve/);
    assert.equal(await display.inputValue(), 'Első név');
    assert.equal(await card.locator('input').count(), 2);
    await display.fill('Második név');
    await savePlugin(200, /sikeresen/);
    const updatedPlugin = await readInstallation();
    checkStored(updatedPlugin, secretValue, 'Második név');
    assert.equal(readPluginConfig(updatedPlugin).fixtureExtra, 'Internal test value');
    await display.fill('x'.repeat(8193));
    await savePlugin(400, /Hiba történt/);
    assert.deepEqual(await readInstallation(), updatedPlugin);
    await display.fill('Második név');
    await secret.fill(replacement);
    await savePlugin(200, /sikeresen/);
    checkStored(await readInstallation(), replacement, 'Második név');
    for (const value of [false, true]) {
      const change = watch(delegatePage, 'PATCH', installPath);
      await enabled.click();
      assert.equal((await change).status(), 200);
      await card.getByRole('switch', { checked: value }).waitFor();
      assert.equal((await readInstallation()).enabled, value);
    }
    assert.deepEqual(await otherInstallation(), originalForeign);
    await deleteRole(pluginRole);
    await display.fill('Elutasított név');
    await savePlugin(403, /jogosultság/);
    checkStored(await readInstallation(), replacement, 'Második név');
    console.log(JSON.stringify({ id: 'H-PLUGIN-SECRETS.masking-preservation-replacement', status: 'PASS' }));

    await go(adminPage, '/admin/plugins');
    const pluginRow = adminPage.getByRole('row').filter({ hasText: pluginName });
    const archivePath = `/plugins/${plugin.id}/toggle-archive`;
    const archived = watch(adminPage, 'PATCH', archivePath);
    await pluginRow.getByRole('button', { name: 'Archiválás' }).click();
    assert.equal((await archived).status(), 200);
    await pluginRow.waitFor({ state: 'hidden' });
    assert.equal((await readInstallation()).enabled, false);
    assert.equal((await otherInstallation()).enabled, false);
    await go(ownerPage, `${management}/plugins`);
    await heading(ownerPage, 'Integrációk & API');
    assert.equal(await ownerPage.getByRole('article', { name: pluginName }).count(), 0);
    assert.equal((await api.delete(installPath, { headers: headers(owner.token) })).status(), 200);
    assert.equal(await readInstallation(), undefined);
    const installData = { store_id: store.id, plugin_id: plugin.id };
    const unavailable = await api.post('/installed-plugins', { headers: headers(owner.token), data: installData });
    assert.equal(unavailable.status(), 409);
    await adminPage.getByRole('button', { name: 'Archivált', exact: true }).click();
    const restored = watch(adminPage, 'PATCH', archivePath);
    await pluginRow.getByRole('button', { name: 'Visszaállítás' }).click();
    assert.equal((await restored).status(), 200);
    await pluginRow.waitFor({ state: 'hidden' });
    await adminPage.getByRole('button', { name: 'Aktív & Deaktivált' }).click();
    const activated = watch(adminPage, 'PATCH', `/plugins/${plugin.id}/toggle-active`);
    adminPage.once('dialog', confirm => confirm.accept());
    await pluginRow.getByRole('button', { name: 'Aktiválás', exact: true }).click();
    assert.equal((await activated).status(), 200);
    await ownerPage.reload();
    const reinstall = watch(ownerPage, 'POST', '/installed-plugins');
    await ownerPage.getByRole('article', { name: pluginName }).getByRole('button', { name: 'Telepítés' }).click();
    const reinstalled = await reinstall;
    assert.equal(reinstalled.status(), 201);
    const newId = (await reinstalled.json()).id;
    assert.notEqual(newId, installation.id);
    assert.deepEqual((await db.query('SELECT enabled FROM installed_plugins WHERE id = $1', [newId])).rows, [{ enabled: true }]);
    assert.equal((await otherInstallation()).enabled, false);
    console.log(JSON.stringify({ id: 'H-PLUGIN-LIFECYCLE.install-disable-archive-reinstall', status: 'PASS' }));

    const buyer = await account('buyer', 'user');
    const buyerPage = await pageFor(buyer.token);
    await db.query('UPDATE orders SET user_id = $1 WHERE id = ANY($2::uuid[])', [buyer.id, [orders[0].id, foreignOrder.id]]);
    const preferenceData = async user => (await db.query('SELECT preferences FROM users WHERE id = $1', [user.id])).rows[0].preferences;
    async function savePreferences(page) {
      const saved = watch(page, 'PATCH', '/user/preferences');
      await page.getByRole('button', { name: 'Változások Mentése' }).click();
      assert.equal((await saved).status(), 200);
      await page.getByText(/Beállítások sikeresen mentve!/).waitFor();
    }

    await go(buyerPage, '/settings');
    const optOut = buyerPage.getByRole('switch', { name: /Globális Leiratkozás/ });
    const orderAlerts = buyerPage.getByRole('switch', { name: 'Rendelés Státusz Frissítések' });
    const newsletter = buyerPage.getByRole('button', { name: /Boltonkénti Hírlevél/ });
    const storeOptOut = name => buyerPage.getByText(name, { exact: true }).locator('../..').getByRole('checkbox');
    const language = buyerPage.getByLabel('Nyelv', { exact: true });
    const currency = buyerPage.getByLabel('Alapértelmezett Pénznem', { exact: true });
    const timezone = buyerPage.getByLabel('Időzóna', { exact: true });
    await newsletter.click();
    await storeOptOut(store.name).check();
    assert.equal(await storeOptOut(foreign.name).isChecked(), false);
    await optOut.click();
    await orderAlerts.click();
    await language.selectOption('en');
    await currency.selectOption('EUR');
    await timezone.selectOption('UTC');
    await savePreferences(buyerPage);
    const selected = await preferenceData(buyer);
    assert.equal(selected.marketing_opt_out, true);
    assert.equal(selected.email_order_updates, false);
    assert.equal(selected.language, 'en');
    assert.equal(selected.currency, 'EUR');
    assert.equal(selected.timezone, 'UTC');
    assert.deepEqual(selected.store_opt_outs, { [store.id]: true });
    await buyerPage.reload();
    await buyerPage.getByRole('switch', { name: /Globális Leiratkozás/, checked: true }).waitFor();
    assert.equal(await orderAlerts.getAttribute('aria-checked'), 'false');
    assert.equal(await language.inputValue(), 'en');
    assert.equal(await currency.inputValue(), 'EUR');
    assert.equal(await timezone.inputValue(), 'UTC');
    await newsletter.click();
    assert.equal(await storeOptOut(store.name).isChecked(), true);
    assert.equal(await storeOptOut(foreign.name).isChecked(), false);
    await optOut.click();
    await savePreferences(buyerPage);
    const restoredPreferences = await preferenceData(buyer);
    assert.equal(restoredPreferences.marketing_opt_out, false);
    assert.deepEqual(restoredPreferences.store_opt_outs, { [store.id]: true });

    await go(ownerPage, '/settings');
    for (const name of ['Azonnali Értesítés Új Rendelésről', 'Készlethiány Figyelmeztetés']) {
      await ownerPage.getByRole('switch', { name, checked: true }).click();
    }
    await savePreferences(ownerPage);
    const ownerPreferences = await preferenceData(owner);
    assert.equal(ownerPreferences.store_new_order_alert, false);
    assert.equal(ownerPreferences.store_low_stock_alert, false);
    await ownerPage.reload();
    for (const name of ['Azonnali Értesítés Új Rendelésről', 'Készlethiány Figyelmeztetés']) {
      await ownerPage.getByRole('switch', { name, checked: false }).waitFor();
    }
    console.log(JSON.stringify({ id: 'H-PREF-STORE.persistence', status: 'PASS' }));

    const disposable = await account('disposable', 'user');
    const secondSession = await login(disposable.email, password);
    const profilePath = `/user/${disposable.id}`;
    assert.equal((await api.get(profilePath, { headers: headers(secondSession) })).status(), 200);
    assert.equal((await api.delete(profilePath, { headers: headers(buyer.token) })).status(), 403);
    assert.equal((await api.delete(profilePath, { headers: headers(disposable.token) })).status(), 200);
    assert.deepEqual((await db.query('SELECT id FROM users WHERE id = $1', [disposable.id])).rows, []);
    for (const token of [disposable.token, secondSession]) {
      assert.equal((await api.get(profilePath, { headers: headers(token) })).status(), 401);
    }
    console.log(JSON.stringify({ id: 'H-PROFILE-DELETE.http-only', status: 'PASS' }));

    const calendar = await fixture('/store', { name: `Calendar ${tag}` }, owner.token);
    stores.push(calendar.id);
    const chartRoute = `/stores/${calendar.id}`;
    const chartPath = `/analytics/store/${calendar.id}`;
    const salesChart = ownerPage.locator('.recharts-wrapper').first();
    const empty = watch(ownerPage, 'GET', chartPath);
    await go(ownerPage, chartRoute);
    assert.deepEqual((await (await empty).json()).salesData, [{ date: 'Nincs adat', sales: 0 }]);
    await salesChart.getByText('Nincs adat', { exact: true }).waitFor();
    await db.query(
      `INSERT INTO orders (store_id, total, status, created_at) VALUES
       ($1, 1200, 'PROCESSING', '2023-02-28 13:15:00'),
       ($1, 2400, 'DELIVERED', '2024-02-28 14:15:00'),
       ($1, 4800, 'SHIPPED', '2024-02-29 10:15:00'),
       ($1, 700, 'PROCESSING', '2024-02-29 11:15:00'),
       ($1, 9600, 'PROCESSING', '2025-01-01 09:00:00'),
       ($1, 8000, 'CANCELLED', '2025-01-01 10:00:00'),
       ($2, 9999, 'DELIVERED', '2024-02-29 10:15:00')`, [calendar.id, foreign.id]
    );
    const storeSales = (await db.query(
      `SELECT created_at::date::text AS date, SUM(total)::int AS sales
       FROM orders WHERE store_id = $1 AND status <> 'CANCELLED'
       GROUP BY created_at::date ORDER BY created_at::date`, [calendar.id]
    )).rows;
    const sales = watch(ownerPage, 'GET', chartPath);
    await ownerPage.reload();
    assert.deepEqual((await (await sales).json()).salesData, storeSales);
    for (const { date } of storeSales) {
      await salesChart.getByText(date.replaceAll('-', '.'), { exact: true }).waitFor();
    }
    console.log(JSON.stringify({ id: 'H-ANALYTICS-YEARS.calendar-and-empty-state', status: 'PASS' }));

    await db.query(`UPDATE stores SET "createdAt" = '2023-12-31 13:00:00' WHERE id = $1`, [calendar.id]);
    await db.query(`UPDATE stores SET "createdAt" = '2025-01-01 13:00:00' WHERE id = $1`, [foreign.id]);
    await db.query(`UPDATE users SET "createdAt" = '2024-02-29 12:00:00' WHERE id = $1`, [buyer.id]);
    const growth = (await db.query(
      `WITH dates AS (
         SELECT "createdAt"::date AS day, 1 AS users, 0 AS stores FROM users
         UNION ALL
         SELECT "createdAt"::date AS day, 0 AS users, 1 AS stores FROM stores
       ), daily AS (
         SELECT day, SUM(users) AS users, SUM(stores) AS stores FROM dates GROUP BY day
       )
       SELECT day::text AS date, SUM(users) OVER (ORDER BY day)::int AS users,
         SUM(stores) OVER (ORDER BY day)::int AS stores FROM daily ORDER BY day`
    )).rows;
    const platform = watch(adminPage, 'GET', '/analytics/platform');
    await go(adminPage, '/admin');
    assert.deepEqual((await (await platform).json()).platformGrowth, growth);
    await adminPage.locator('.recharts-wrapper').getByText('2024.02.29', { exact: true }).waitFor();
    console.log(JSON.stringify({ id: 'H-ADMIN-ANALYTICS.multi-year-growth', status: 'PASS' }));
  } finally {
    try {
      if (stores.length) {
        await db.query('DELETE FROM installed_plugins WHERE store_id = ANY($1::uuid[])', [stores]);
        await db.query('DELETE FROM stores WHERE id = ANY($1::uuid[])', [stores]);
      }
      if (plugins.length) await db.query('DELETE FROM plugins WHERE id = ANY($1::uuid[])', [plugins]);
      if (users.length) await db.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [users]);
    } finally {
      await Promise.all([db.end(), api.dispose(), browser.close()]);
    }
  }
}

run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
