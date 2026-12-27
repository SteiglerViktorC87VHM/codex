const { reportBrowserFailure } = require('./browser-engine.cjs');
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
let currentCase = 'fixtures';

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
  const loginLogs = [];
  const webhookLogs = [];
  const auditLogs = [];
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
  function watch(page, method, path, matchesQuery = () => true) {
    const response = page.waitForResponse(result => result.request().method() === method &&
      new URL(result.url()).origin === apiURL.origin && new URL(result.url()).pathname === path &&
      matchesQuery(new URL(result.url()).searchParams), { timeout: 10000 });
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

    currentCase = 'H-TEAM-COMBOS.roles-and-revocation';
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
    assert.equal(await delegatePage.getByRole('textbox', { name: 'Kuponkód' }).count(), 0);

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

    currentCase = 'H-AUDIT-STORE.filter-and-redact';
    const auditMarker = `Synthetic audit ${tag}`;
    const privateMarker = `Fixture value ${tag}`;
    const entry = async (storeId, actor, pluginName) => {
      const { rows } = await db.query(
        `INSERT INTO audit_logs ("storeId", "actorUserId", action, "entityType", metadata)
         VALUES ($1, $2, 'PLUGIN_UPDATED', 'INSTALLED_PLUGIN', $3) RETURNING id`,
        [storeId, actor, { pluginName, snapshot: { config: { marker: privateMarker } } }],
      );
      auditLogs.push(rows[0].id);
      return rows[0].id;
    };
    const ownLog = await entry(store.id, owner.id, auditMarker);
    await entry(store.id, delegate.id, `Other actor ${tag}`);
    const foreignLog = await entry(foreign.id, otherOwner.id, `Foreign audit ${tag}`);
    const auditResult = watch(delegatePage, 'GET', `/audit-logs/store/${store.id}`);
    await go(delegatePage, `${management}/audit-logs`);
    const auditResponse = await auditResult;
    assert.equal(auditResponse.status(), 200);
    const auditData = await auditResponse.json();
    assert.equal(auditData.logs.some(log => log.id === foreignLog), false);
    const { rows: expectedLogs } = await db.query(
      'SELECT id FROM audit_logs WHERE "storeId" = $1 ORDER BY "createdAt" DESC LIMIT 250', [store.id],
    );
    assert.deepEqual(new Set(auditData.logs.map(log => log.id)), new Set(expectedLogs.map(log => log.id)));
    assert.deepEqual(auditData.logs.find(log => log.id === ownLog)?.metadata.snapshot.config, { redacted: true });

    await delegatePage.getByLabel('Felhasználó (ki végezte)').selectOption(owner.id);
    await delegatePage.getByLabel('Terület', { exact: true }).selectOption('INSTALLED_PLUGIN');
    const { rows: filtered } = await db.query(
      `SELECT count(*)::int AS count FROM audit_logs
       WHERE "storeId" = $1 AND "actorUserId" = $2 AND "entityType" = 'INSTALLED_PLUGIN'`,
      [store.id, owner.id],
    );
    const auditDetails = delegatePage.getByRole('button', { name: /Részletek \/ Diff/ });
    await delegatePage.getByText(auditMarker, { exact: false }).waitFor();
    assert.equal(await auditDetails.count(), filtered[0].count);
    await auditDetails.click();
    assert.doesNotMatch(await delegatePage.locator('pre').textContent(), new RegExp(privateMarker));
    assert.match(await delegatePage.locator('pre').textContent(), /"redacted": true/);
    await delegatePage.getByLabel('Keresés felhasználóra vagy műveletre').fill('No such audit marker');
    await delegatePage.getByText('Nincs a szűrésnek megfelelő tevékenységbejegyzés.').waitFor();
    console.log(JSON.stringify({ id: currentCase, status: 'PASS' }));

    currentCase = 'H-TEAM-COMBOS.roles-and-revocation';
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

    currentCase = 'H-MARKETING-COMBINATIONS.delegate-send-and-revoke';
    const campaignShop = await fixture('/store', { name: `Campaign ${tag}` }, owner.token);
    stores.push(campaignShop.id);
    const campaignPath = `/stores/${campaignShop.id}/marketing`;
    const campaignAPI = `/notifications/store/${campaignShop.id}/marketing`;
    const campaignTeam = `/store-team/store/${campaignShop.id}`;
    const lockedMarketing = 'Vásárlók elérése korlátozva';
    const assignMarketing = async () => {
      const grant = await fixture(`${campaignTeam}/roles`, { name: 'Marketing', canManageCustomers: true }, owner.token);
      await fixture(`${campaignTeam}/members`, { email: delegate.email, roleId: grant.id }, owner.token);
      return grant;
    };
    const removeCampaignMembership = async () => {
      const list = await api.get(`${campaignTeam}/members`, { headers: headers(owner.token) });
      assert.equal(list.status(), 200);
      const registered = (await list.json()).find(member => member.user?.id === delegate.id);
      assert.ok(registered);
      assert.equal((await api.delete(`${campaignTeam}/members/${registered.id}`, { headers: headers(owner.token) })).status(), 200);
    };
    await fixture(`${campaignTeam}/members`, { email: delegate.email }, owner.token);
    await go(delegatePage, campaignPath);
    await heading(delegatePage, lockedMarketing);
    await removeCampaignMembership();
    const campaignGrant = await assignMarketing();
    await go(delegatePage, `/stores/${foreign.id}/marketing`);
    await heading(delegatePage, lockedMarketing);
    await go(delegatePage, campaignPath);
    const message = delegatePage.getByRole('textbox');
    const sendCampaign = delegatePage.getByRole('button', { name: /Értesítés Kiküldése/ });
    const campaignMessage = `Szintetikus kampány ${tag}`;
    const send = async status => {
      await message.fill(campaignMessage);
      const observed = watch(delegatePage, 'POST', campaignAPI);
      await sendCampaign.click();
      const response = await observed;
      assert.equal(response.status(), status);
      return response.json();
    };
    const auditCampaigns = () => db.query(`SELECT "actorUserId", metadata FROM audit_logs
      WHERE "storeId" = $1 AND action = 'STORE_MARKETING_SENT'`, [campaignShop.id]);
    const deliveredTo = () => db.query('SELECT user_id FROM notifications WHERE store_id = $1 AND message LIKE $2',
      [campaignShop.id, `%${campaignMessage}`]);
    await message.fill(campaignMessage);
    await delegatePage.getByText(/A boltban még nincs fiókhoz kapcsolt rendelés/).waitFor();
    assert.equal(await message.inputValue(), campaignMessage);
    assert.equal(await sendCampaign.isDisabled(), true);
    const emptyAudience = await api.post(campaignAPI, {
      headers: headers(delegate.token), data: { message: campaignMessage },
    });
    assert.equal(emptyAudience.status(), 400);
    assert.match((await emptyAudience.json()).message, /nincsenek regisztrált vásárlóid/);
    assert.equal((await auditCampaigns()).rowCount, 0);

    const recipient = await account('marketing-recipient', 'user');
    const optedOut = await account('marketing-opt-out', 'user');
    const preferences = await api.patch('/user/preferences', {
      headers: headers(optedOut.token), data: { preferences: { marketing_opt_out: true } },
    });
    assert.equal(preferences.status(), 200);
    await db.query('INSERT INTO orders (store_id, user_id, total) VALUES ($1, $2, 1000), ($1, $3, 1000)',
      [campaignShop.id, recipient.id, optedOut.id]);
    await go(delegatePage, campaignPath);
    await delegatePage.getByText(/Jogosult címzettek:.*1 \/ 2/).waitFor();
    assert.equal((await api.delete(`${campaignTeam}/roles/${campaignGrant.id}`, { headers: headers(owner.token) })).status(), 200);
    await send(403);
    await heading(delegatePage, lockedMarketing);
    assert.equal((await auditCampaigns()).rowCount, 0);
    assert.equal((await deliveredTo()).rowCount, 0);
    await removeCampaignMembership();
    await assignMarketing();
    await go(delegatePage, campaignPath);
    assert.deepEqual(await send(201), { success: true, count: 1 });
    await delegatePage.getByRole('heading', { name: 'Anti-Spam Védelem Aktív' }).waitFor();
    await delegatePage.reload();
    await delegatePage.getByRole('heading', { name: 'Anti-Spam Védelem Aktív' }).waitFor();
    assert.deepEqual((await deliveredTo()).rows, [{ user_id: recipient.id }]);
    const { rows: campaigns } = await auditCampaigns();
    assert.equal(campaigns.length, 1);
    assert.equal(campaigns[0].actorUserId, delegate.id);
    assert.equal(campaigns[0].metadata.recipientCount, 1);
    console.log(JSON.stringify({ id: currentCase, status: 'PASS' }));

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
      await row(otherRowName).waitFor({ state: 'hidden' });
      const before = await read();
      const edit = row(rowName).getByRole('button', { name: 'Szerkesztés' });
      const dialog = adminPage.getByRole('dialog', { name: dialogTitle });
      await edit.press('Enter');
      await dialog.waitFor();
      assert.equal(await dialog.getByRole('heading').evaluate(node => node === document.activeElement), true);
      await adminPage.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(await edit.evaluate(node => node === document.activeElement), true);
      await edit.click();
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

    currentCase = 'H-ADMIN-PAGES-CRUD.filter-edit-delete';
    const pageTitle = `Helyi oldal ${tag}`;
    const foreignTitle = `Másik oldal ${tag}`;
    const localPage = await fixture('/page', { title: pageTitle, slug: `local-${tag}`, storeId: store.id }, adminToken);
    const foreignPage = await fixture('/page', { title: foreignTitle, slug: `foreign-${tag}`, storeId: foreign.id }, adminToken);
    await checkProtectedDelete('/page', localPage.id);
    await go(delegatePage, '/admin/pages');
    await delegatePage.waitForURL('**/stores');
    let storeOptionReads = 0;
    await adminPage.route(new URL('/store', apiURL).href, async route => {
      if (route.request().method() !== 'GET') return route.continue();
      const response = await route.fetch();
      const options = await response.json();
      storeOptionReads++;
      await route.fulfill({ response, json: [{ id: 'invalid-option', name: null }, ...options] });
    });
    const globalList = watch(adminPage, 'GET', '/page');
    await go(adminPage, '/admin/pages');
    await adminPage.getByText(foreignTitle, { exact: true }).waitFor();
    const scopedList = watch(adminPage, 'GET', '/page');
    await selectStore(store.name);
    assert.equal(storeOptionReads, 1, 'Changing the URL filter must reuse the store choices');
    await adminPage.unroute(new URL('/store', apiURL).href);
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

    currentCase = 'H-ADMIN-CATEGORY-CRUD.filter-edit-delete';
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

    currentCase = 'H-ORDERS-FILTER.pagination';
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

    currentCase = 'H-PLUGIN-SECRETS.masking-preservation-replacement';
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
    const pluginMember = await assign(orderMember, pluginRole);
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

    currentCase = 'H-PLUGIN-LIFECYCLE.install-disable-archive-reinstall';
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

    currentCase = 'H-ADMIN-PLUGIN-CRUD.catalog-write-and-delete';
    const pluginRead = async id => (await db.query(
      'SELECT id, name, version, category, ui_manifest FROM plugins WHERE id = $1', [id],
    )).rows[0];
    const catalogDialog = adminPage.getByRole('dialog', { name: 'Plugin rögzítése' });
    const catalogSave = catalogDialog.getByRole('button', { name: 'Mentés', exact: true });
    const installedCatalogBefore = await pluginRead(plugin.id);
    await pluginRow.getByRole('button', { name: 'Szerk', exact: true }).click();
    await catalogDialog.getByLabel('Plugin kategóriája').selectOption('logistics');
    const conflict = watch(adminPage, 'PATCH', `/plugins/${plugin.id}`);
    await catalogSave.click();
    assert.equal((await conflict).status(), 409);
    await catalogDialog.getByRole('alert').filter({ hasText: /Használatban lévő plugin/ }).waitFor();
    assert.equal(await catalogDialog.getByLabel('Plugin kategóriája').inputValue(), 'logistics');
    assert.deepEqual(await pluginRead(plugin.id), installedCatalogBefore);
    await catalogDialog.getByRole('button', { name: 'Mégse' }).click();
    assert.equal((await api.delete(`/plugins/${plugin.id}`, { headers: adminHeaders })).status(), 409);
    assert.deepEqual(await pluginRead(plugin.id), installedCatalogBefore);
    assert.deepEqual((await db.query('SELECT id FROM installed_plugins WHERE plugin_id = $1 ORDER BY id', [plugin.id])).rows.map(row => row.id), [newId, other.id].sort());

    await adminPage.getByRole('button', { name: /Új Plugin Rögzítése/ }).click();
    const catalogName = `Katalógus próba ${tag}`;
    const catalogNameField = catalogDialog.getByLabel(/Plugin neve/);
    await catalogSave.click();
    assert.ok(await catalogNameField.evaluate(node => node.validity.valueMissing && node === document.activeElement));
    await catalogNameField.fill(catalogName);
    await catalogDialog.getByLabel(/Identifier/).fill(`catalog-${tag}`);
    await catalogDialog.getByLabel('Plugin kategóriája').selectOption('other');
    await catalogDialog.getByRole('button', { name: /Új beviteli mező/ }).click();
    await catalogDialog.getByLabel(/Mező belső neve/).fill('label');
    await catalogDialog.getByLabel(/Megjelenő címke/).fill('Megnevezés');
    const catalogCreated = watch(adminPage, 'POST', '/plugins');
    await catalogSave.click();
    const made = await catalogCreated;
    assert.equal(made.status(), 201);
    const catalogId = (await made.json()).id;
    plugins.push(catalogId);
    const expectedManifest = { authType: 'API_KEY', fields: [{ name: 'label', label: 'Megnevezés', type: 'text', tooltip: '' }] };
    assert.deepEqual((await pluginRead(catalogId)).ui_manifest, expectedManifest);
    const catalogRow = adminPage.getByRole('row').filter({ hasText: catalogName });
    await catalogRow.getByRole('button', { name: 'Szerk', exact: true }).click();
    await catalogDialog.getByLabel(/Verzió/).fill('1.2.3');
    const catalogPatched = watch(adminPage, 'PATCH', `/plugins/${catalogId}`);
    await catalogSave.click();
    assert.equal((await catalogPatched).status(), 200);
    await adminPage.reload();
    await catalogRow.getByText('v1.2.3', { exact: true }).waitFor();
    assert.equal((await pluginRead(catalogId)).version, '1.2.3');
    assert.equal((await api.delete(`/plugins/${catalogId}`, { headers: headers(owner.token) })).status(), 403);
    assert.ok(await pluginRead(catalogId));
    assert.equal((await api.delete(`/plugins/${catalogId}`, { headers: adminHeaders })).status(), 200);
    assert.equal(await pluginRead(catalogId), undefined);
    assert.deepEqual(await pluginRead(plugin.id), installedCatalogBefore);
    console.log(JSON.stringify({ id: 'H-ADMIN-PLUGIN-CRUD.catalog-write-and-delete', status: 'PASS' }));

    currentCase = 'H-PREF-STORE.persistence';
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
    const subscription = name => buyerPage.getByRole('checkbox', { name: `Hírlevél engedélyezése – ${name}`, exact: true });
    const language = buyerPage.getByLabel('Nyelv', { exact: true });
    const currency = buyerPage.getByLabel('Alapértelmezett Pénznem', { exact: true });
    const timezone = buyerPage.getByLabel('Időzóna', { exact: true });
    await newsletter.click();
    assert.equal(await subscription(store.name).isChecked(), true);
    await subscription(store.name).uncheck();
    assert.equal(await subscription(foreign.name).isChecked(), true);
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
    assert.equal(await subscription(store.name).isChecked(), false);
    assert.equal(await subscription(foreign.name).isChecked(), true);
    await optOut.click();
    await savePreferences(buyerPage);
    const restoredPreferences = await preferenceData(buyer);
    assert.equal(restoredPreferences.marketing_opt_out, false);
    assert.deepEqual(restoredPreferences.store_opt_outs, { [store.id]: true });
    await subscription(store.name).check();
    await savePreferences(buyerPage);
    assert.deepEqual((await preferenceData(buyer)).store_opt_outs, { [store.id]: false });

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

    currentCase = 'H-PROFILE-DELETE.http-only';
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

    currentCase = 'H-ANALYTICS-YEARS.calendar-and-empty-state';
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

    currentCase = 'H-ADMIN-ANALYTICS.multi-year-growth';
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

    currentCase = 'H-ADMIN-COUPON-CRUD.create-filter-edit-delete';
    await go(delegatePage, '/admin/coupons');
    await delegatePage.waitForURL('**/stores');
    const couponCode = `LOCAL-${tag.toUpperCase()}`;
    const foreignCoupon = await fixture(`/coupon/store/${foreign.id}`, {
      code: `FOREIGN-${tag.toUpperCase()}`, discountType: 'PERCENTAGE', discountValue: 7,
    }, otherOwner.token);
    const readCoupon = async id => (await db.query('SELECT id, "storeId", code, "discountValue"::int, "isActive" FROM coupons WHERE id = $1', [id])).rows[0];
    const foreignCouponBefore = await readCoupon(foreignCoupon.id);
    await go(adminPage, '/admin/coupons');
    await adminPage.getByRole('cell', { name: foreignCoupon.code, exact: true }).waitFor();
    await selectStore(store.name);
    await adminPage.getByText('Nincs megjeleníthető kupon ehhez a szűréshez.', { exact: true }).waitFor();
    const targetStore = adminPage.getByLabel('Kuponhoz tartozó bolt');
    assert.equal(await targetStore.isDisabled(), true);
    assert.equal(await targetStore.inputValue(), store.id);
    const code = adminPage.getByLabel('Kuponkód', { exact: true });
    const discount = adminPage.getByLabel('Kedvezmény értéke', { exact: true });
    const createCoupon = adminPage.getByRole('button', { name: /Kupon létrehozása/ });
    await code.fill(couponCode);
    await discount.fill('101');
    await createCoupon.click();
    assert.equal(await discount.evaluate(node => node.validity.rangeOverflow && node === document.activeElement), true);
    assert.deepEqual((await db.query('SELECT id FROM coupons WHERE code = $1', [couponCode])).rows, []);
    await discount.fill('20');
    const couponCreated = watch(adminPage, 'POST', `/coupon/store/${store.id}`);
    await createCoupon.click();
    const createdCoupon = await couponCreated;
    assert.equal(createdCoupon.status(), 201);
    const couponId = (await createdCoupon.json()).id;
    const couponPath = `/coupon/${couponId}`;
    assert.deepEqual(await readCoupon(couponId), {
      id: couponId, storeId: store.id, code: couponCode, discountValue: 20, isActive: true,
    });
    const couponRow = adminPage.getByRole('row').filter({ hasText: couponCode });
    await couponRow.getByRole('button', { name: 'Szerkesztés' }).click();
    await discount.fill('25');
    const couponSaved = watch(adminPage, 'PATCH', couponPath);
    await adminPage.getByRole('button', { name: 'Módosítások mentése' }).click();
    assert.equal((await couponSaved).status(), 200);
    await couponRow.getByRole('cell', { name: '25%', exact: true }).waitFor();
    assert.equal((await readCoupon(couponId)).discountValue, 25);
    const toggled = watch(adminPage, 'PATCH', couponPath);
    await couponRow.getByRole('button', { name: 'Aktív', exact: true }).click();
    assert.equal((await toggled).status(), 200);
    assert.equal((await readCoupon(couponId)).isActive, false);
    await adminPage.reload();
    await couponRow.getByRole('button', { name: 'Inaktív', exact: true }).waitFor();
    const deleteCoupon = couponRow.getByRole('button', { name: 'Törlés' });
    adminPage.once('dialog', confirm => confirm.dismiss());
    await deleteCoupon.click();
    assert.ok(await readCoupon(couponId));
    const couponDeleted = watch(adminPage, 'DELETE', couponPath);
    adminPage.once('dialog', confirm => confirm.accept());
    await deleteCoupon.click();
    assert.equal((await couponDeleted).status(), 200);
    await couponRow.waitFor({ state: 'hidden' });
    assert.equal(await readCoupon(couponId), undefined);
    assert.deepEqual(await readCoupon(foreignCoupon.id), foreignCouponBefore);
    console.log(JSON.stringify({ id: 'H-ADMIN-COUPON-CRUD.create-filter-edit-delete', status: 'PASS' }));

    currentCase = 'H-ADMIN-STORE-CRUD.search-filter-edit-delete';
    await checkProtectedDelete('/store', calendar.id);
    await go(adminPage, `/admin/stores?ownerId=${encodeURIComponent(owner.id)}`);
    const storeRow = name => adminPage.getByRole('row').filter({ hasText: name });
    await storeRow(calendar.name).waitFor();
    assert.equal(await storeRow(foreign.name).count(), 0);
    const storeSearch = adminPage.getByPlaceholder(/Keresés név vagy slug/);
    await storeSearch.fill(`empty-${tag}`);
    await storeSearch.press('Enter');
    await adminPage.getByText('Nincs regisztrált bolt a megadott szűrésekkel.', { exact: true }).waitFor();
    await storeSearch.fill(calendar.slug);
    await storeSearch.press('Enter');
    await storeRow(calendar.name).getByRole('button', { name: 'Szerkesztés' }).click();
    const editor = adminPage.locator('form').filter({ has: adminPage.getByRole('button', { name: 'Mentés', exact: true }) });
    const storeNameInput = editor.getByRole('textbox').first();
    await storeNameInput.fill('');
    await editor.getByRole('button', { name: 'Mentés', exact: true }).click();
    assert.equal(await storeNameInput.evaluate(node => node.validity.valueMissing && node === document.activeElement), true);
    const updatedStoreName = `Naptárbolt ${tag}`;
    await storeNameInput.fill(updatedStoreName);
    const storePatch = watch(adminPage, 'PATCH', `/store/${calendar.id}`);
    await editor.getByRole('button', { name: 'Mentés', exact: true }).click();
    assert.equal((await storePatch).status(), 200);
    const readStore = async id => (await db.query('SELECT id, name, slug FROM stores WHERE id = $1', [id])).rows[0];
    assert.equal((await readStore(calendar.id)).name, updatedStoreName);
    await go(adminPage, `/admin/stores?storeId=${calendar.id}`);
    await storeRow(updatedStoreName).waitFor();
    assert.equal(await storeRow(store.name).count(), 0);
    assert.equal(await storeRow(foreign.name).count(), 0);
    const storeDelete = storeRow(updatedStoreName).getByRole('button', { name: 'Törlés' });
    adminPage.once('dialog', confirm => confirm.dismiss());
    await storeDelete.click();
    assert.equal((await readStore(calendar.id)).name, updatedStoreName);
    const deletedStore = watch(adminPage, 'DELETE', `/store/${calendar.id}`);
    const acceptStoreDeletion = async dialog => {
      await dialog.accept();
      adminPage.once('dialog', feedback => feedback.accept());
    };
    adminPage.once('dialog', acceptStoreDeletion);
    await storeDelete.click();
    assert.equal((await deletedStore).status(), 200);
    await storeRow(updatedStoreName).waitFor({ state: 'hidden' });
    assert.equal(await readStore(calendar.id), undefined);
    assert.equal((await db.query('SELECT count(*)::int AS count FROM orders WHERE store_id = $1', [calendar.id])).rows[0].count, 0);
    assert.equal((await readStore(foreign.id)).name, foreign.name);
    console.log(JSON.stringify({ id: 'H-ADMIN-STORE-CRUD.search-filter-edit-delete', status: 'PASS' }));

    currentCase = 'H-ADMIN-REVIEW-CRUD.filter-paginate-moderate-delete';
    const reviewCategory = await fixture('/categories', { name: `Értékelés ${tag}`, storeId: store.id }, adminToken);
    const reviewSeed = await db.query(
      `WITH catalogue AS (
         INSERT INTO products (name, price, "storeId", "categoryId")
         SELECT $3 || '-' || number::text, 1000, $1, $2 FROM generate_series(1, 31) AS number
         RETURNING id, name
       ), numbered AS (
         SELECT id, row_number() OVER (ORDER BY name)::int AS position FROM catalogue
       )
       INSERT INTO reviews ("productId", "storeId", "userId", rating, title, "isFlagged", "createdAt")
       SELECT id, $1, $4, 4, $3 || '-' || position::text, position = 1, now() - position * interval '1 minute'
       FROM numbered RETURNING id, title, "createdAt"`, [store.id, reviewCategory.id, `review-${tag}`, buyer.id]
    );
    const reviews = reviewSeed.rows.sort((left, right) => right.createdAt - left.createdAt);
    const foreignReviewProduct = await fixture(`/product/store/${foreign.id}`, {
      name: `Foreign review item ${tag}`, price: 1200, categoryName: foreignCategory.name, stock: 1,
    }, otherOwner.token);
    const foreignReview = (await db.query(
      'INSERT INTO reviews ("productId", "storeId", "userId", rating, title, "isFlagged") VALUES ($1, $2, $3, 5, $4, true) RETURNING id, title',
      [foreignReviewProduct.id, foreign.id, buyer.id, `foreign-review-${tag}`]
    )).rows[0];
    const reviewRead = async id => (await db.query('SELECT "isFlagged", "deletedAt" FROM reviews WHERE id = $1', [id])).rows[0];
    currentCase = 'H-REVIEW-STORE.delegate-reply-and-flag';
    const reviewRole = await createRole('Értékeléskezelő szerepkör', [/Értékelések Kezelés/]);
    await assign(pluginMember, reviewRole);
    await go(delegatePage, `/stores/${foreign.id}/reviews`);
    await heading(delegatePage, 'Értékelések kezelése korlátozva');
    await go(delegatePage, `${management}/reviews`);
    await delegatePage.getByText(reviews[0].title, { exact: true }).waitFor();
    assert.equal(await delegatePage.getByText(foreignReview.title, { exact: true }).count(), 0);
    const shopPagination = delegatePage.getByRole('navigation', { name: 'Értékelések lapozása' });
    await shopPagination.getByRole('button', { name: 'Következő' }).click();
    const shopReview = reviews[30];
    const shopCard = delegatePage.locator('div.rounded-3xl').filter({
      has: delegatePage.getByText(shopReview.title, { exact: true }),
    });
    await shopCard.waitFor();
    assert.equal(await delegatePage.getByText(reviews[0].title, { exact: true }).count(), 0);
    const reply = 'Helyi válasz a vásárlónak';
    const reason = 'Helyi moderációs jelzés';
    const shopReviewData = async () => (await db.query(
      'SELECT "storeReply", "storeReplyByUserId", "isFlagged", "flagReason" FROM reviews WHERE id = $1',
      [shopReview.id],
    )).rows[0];
    await shopCard.getByPlaceholder(/Válasz írása/).fill(reply);
    const replied = watch(delegatePage, 'POST', `/reviews/${shopReview.id}/reply`);
    await shopCard.getByRole('button', { name: 'Válasz mentése' }).click();
    assert.equal((await replied).status(), 201);
    await shopCard.getByRole('button', { name: /Jelentés adminnak/ }).click();
    await shopCard.getByPlaceholder(/Indoklás a moderációhoz/).fill(reason);
    const flaggedReview = watch(delegatePage, 'POST', `/reviews/${shopReview.id}/flag`);
    await shopCard.getByRole('button', { name: 'Jelentés elküldése' }).click();
    assert.equal((await flaggedReview).status(), 201);
    const savedReview = { storeReply: reply, storeReplyByUserId: delegate.id, isFlagged: true, flagReason: reason };
    assert.deepEqual(await shopReviewData(), savedReview);
    await delegatePage.reload();
    await delegatePage.getByRole('checkbox', { name: 'Csak jelentett értékelések' }).check();
    await shopCard.getByText(`Jelentés oka: ${reason}`, { exact: true }).waitFor();
    assert.equal(await shopCard.getByPlaceholder(/Válasz írása/).inputValue(), reply);
    await shopCard.getByPlaceholder(/Válasz írása/).fill('Visszavont szerep válasza');
    await deleteRole(reviewRole);
    const revokedReply = watch(delegatePage, 'POST', `/reviews/${shopReview.id}/reply`);
    await shopCard.getByRole('button', { name: 'Válasz mentése' }).click();
    assert.equal((await revokedReply).status(), 403);
    await heading(delegatePage, 'Értékelések kezelése korlátozva');
    assert.deepEqual(await shopReviewData(), savedReview);
    assert.deepEqual(await reviewRead(foreignReview.id), { isFlagged: true, deletedAt: null });
    const clearedFlag = await api.post(`/reviews/${shopReview.id}/resolve-flag`, { headers: adminHeaders, data: { deleteReview: false } });
    assert.equal(clearedFlag.status(), 201);
    console.log(JSON.stringify({ id: currentCase, status: 'PASS' }));

    currentCase = 'H-ADMIN-REVIEW-CRUD.filter-paginate-moderate-delete';
    await go(delegatePage, '/admin/reviews');
    await delegatePage.waitForURL('**/stores');
    await go(adminPage, '/admin/reviews');
    await adminPage.getByRole('checkbox', { name: /Élő frissítés/ }).uncheck();
    const reviewPage = (page, flagged = false) => watch(adminPage, 'GET', '/reviews/admin/all', query =>
      query.get('storeId') === store.id && query.get('page') === String(page) &&
      (query.get('onlyFlagged') === 'true') === flagged);
    const scopedReviews = reviewPage(1);
    await selectStore(store.name);
    assert.ok((await scopedReviews).ok());
    await adminPage.getByText(reviews[0].title, { exact: true }).waitFor();
    await adminPage.getByText(foreignReview.title, { exact: true }).waitFor({ state: 'hidden' });
    const reviewPagination = adminPage.getByRole('navigation', { name: 'Értékelések lapozása' });
    const nextReviews = reviewPage(2);
    await reviewPagination.getByRole('button', { name: 'Következő' }).click();
    const secondPage = await nextReviews;
    assert.equal(new URL(secondPage.url()).searchParams.get('page'), '2');
    assert.deepEqual((await secondPage.json()).items.map(review => review.id), [reviews[30].id]);
    await adminPage.getByText(reviews[30].title, { exact: true }).waitFor();
    await reviewPagination.getByRole('button', { name: 'Előző' }).click();
    await adminPage.getByText(reviews[0].title, { exact: true }).waitFor();
    const flagged = adminPage.getByRole('checkbox', { name: 'Csak jelentettek' });
    await flagged.check();
    const resolve = watch(adminPage, 'POST', `/reviews/${reviews[0].id}/resolve-flag`);
    await adminPage.getByRole('button', { name: 'Jelentés elutasítása' }).click();
    assert.equal((await resolve).status(), 201);
    await adminPage.getByText('Nincs megjeleníthető értékelés ehhez a szűréshez.', { exact: true }).waitFor();
    assert.deepEqual(await reviewRead(reviews[0].id), { isFlagged: false, deletedAt: null });
    await flagged.uncheck();
    await adminPage.getByText(reviews[0].title, { exact: true }).waitFor();
    const reviewCard = adminPage.locator('div.rounded-3xl').filter({
      has: adminPage.getByText(reviews[0].title, { exact: true }),
    });
    const deleteReview = reviewCard.getByRole('button', { name: 'Admin törlés' });
    const dismissReviewConfirmation = async control => {
      const dismissal = adminPage.waitForEvent('dialog').then(dialog => dialog.dismiss());
      await Promise.all([control.click(), dismissal]);
    };
    await dismissReviewConfirmation(deleteReview);
    assert.equal((await reviewRead(reviews[0].id)).deletedAt, null);
    const reviewDeleted = watch(adminPage, 'DELETE', `/reviews/${reviews[0].id}`);
    adminPage.once('dialog', confirm => confirm.accept());
    await deleteReview.click();
    assert.equal((await reviewDeleted).status(), 200);
    await deleteReview.waitFor({ state: 'hidden' });
    assert.ok((await reviewRead(reviews[0].id)).deletedAt instanceof Date);
    await db.query('UPDATE reviews SET "isFlagged" = true WHERE id = $1', [reviews[1].id]);
    await flagged.check();
    const approve = adminPage.getByRole('button', { name: 'Jelentés jóváhagyása (Törlés)' });
    await dismissReviewConfirmation(approve);
    assert.deepEqual(await reviewRead(reviews[1].id), { isFlagged: true, deletedAt: null });
    const approved = watch(adminPage, 'POST', `/reviews/${reviews[1].id}/resolve-flag`);
    adminPage.once('dialog', confirm => confirm.accept());
    await approve.click();
    assert.equal((await approved).status(), 201);
    await approve.waitFor({ state: 'hidden' });
    assert.ok((await reviewRead(reviews[1].id)).deletedAt instanceof Date);
    assert.deepEqual(await reviewRead(foreignReview.id), { isFlagged: true, deletedAt: null });
    console.log(JSON.stringify({ id: 'H-ADMIN-REVIEW-CRUD.filter-paginate-moderate-delete', status: 'PASS' }));

    currentCase = 'H-ADMIN-PRODUCT-CRUD.search-page-edit-delete';
    await go(delegatePage, '/admin/products');
    await delegatePage.waitForURL('**/stores');
    await go(adminPage, '/admin/products');
    await selectStore(store.name);
    const productRows = (await db.query('SELECT id, name FROM products WHERE "storeId" = $1 ORDER BY "createdAt" DESC, id DESC', [store.id])).rows;
    await adminPage.getByText(productRows[0].name, { exact: true }).waitFor();
    await adminPage.getByText(foreignReviewProduct.name, { exact: true }).waitFor({ state: 'hidden' });
    const productPageTwo = watch(adminPage, 'GET', '/product');
    await adminPage.getByRole('button', { name: 'Következő' }).click();
    const pagedProducts = await productPageTwo;
    assert.equal(new URL(pagedProducts.url()).searchParams.get('page'), '2');
    assert.deepEqual((await pagedProducts.json()).items.map(item => item.id), productRows.slice(30).map(item => item.id));
    const targetProduct = productRows[30];
    await adminPage.getByText(targetProduct.name, { exact: true }).waitFor();
    const productSearch = adminPage.getByPlaceholder(/Keresés termék neve/);
    await productSearch.fill(`empty-${tag}`);
    await productSearch.press('Enter');
    await adminPage.getByText('Nincs termék a megadott szűrésekkel.', { exact: true }).waitFor();
    await productSearch.fill(targetProduct.name);
    await productSearch.press('Enter');
    const productRow = adminPage.getByRole('row').filter({ has: adminPage.getByText(targetProduct.name, { exact: true }) });
    await productRow.getByRole('button', { name: 'Szerkesztés' }).click();
    const productForm = adminPage.locator('form').filter({ has: adminPage.getByRole('button', { name: 'Mentés', exact: true }) });
    const nameInput = productForm.getByRole('textbox').first();
    const [priceInput, listPriceInput, stockInput] = await productForm.getByRole('spinbutton').all();
    await nameInput.fill('');
    await productForm.getByRole('button', { name: 'Mentés', exact: true }).click();
    assert.ok(await nameInput.evaluate(node => node.validity.valueMissing && node === document.activeElement));
    await nameInput.fill(targetProduct.name);
    await priceInput.fill('2250');
    await listPriceInput.fill('2750');
    await stockInput.fill('3');
    const targetProductPath = `/product/${targetProduct.id}`;
    const productSaved = watch(adminPage, 'PATCH', targetProductPath);
    await productForm.getByRole('button', { name: 'Mentés', exact: true }).click();
    assert.equal((await productSaved).status(), 200);
    const readProduct = async id => (await db.query(
      'SELECT name, price::int, "compareAtPrice"::int, stock, "storeId" FROM products WHERE id = $1', [id]
    )).rows[0];
    assert.deepEqual(await readProduct(targetProduct.id), {
      name: targetProduct.name, price: 2250, compareAtPrice: 2750, stock: 3, storeId: store.id,
    });
    const foreignProductBefore = await readProduct(foreignReviewProduct.id);
    await adminPage.reload();
    await productRow.getByText('3 db', { exact: true }).waitFor();
    const removeProduct = productRow.getByRole('button', { name: 'Törlés' });
    adminPage.once('dialog', confirm => confirm.dismiss());
    await removeProduct.click();
    assert.ok(await readProduct(targetProduct.id));
    const productDeleted = watch(adminPage, 'DELETE', targetProductPath);
    adminPage.once('dialog', confirm => confirm.accept());
    await removeProduct.click();
    assert.equal((await productDeleted).status(), 200);
    await productRow.waitFor({ state: 'hidden' });
    assert.equal(await readProduct(targetProduct.id), undefined);
    assert.deepEqual(await readProduct(foreignReviewProduct.id), foreignProductBefore);
    console.log(JSON.stringify({ id: 'H-ADMIN-PRODUCT-CRUD.search-page-edit-delete', status: 'PASS' }));

    currentCase = 'H-ADMIN-USER-COMBOS.roles-search-and-delete';
    const pagedAccounts = (await db.query(
      `INSERT INTO users (email, password, "createdAt")
       SELECT $1 || number::text || '@example.test', 'unused', now() - number * interval '1 minute'
       FROM generate_series(1, 30) AS number RETURNING id`, [`p24-user-page-${tag}-`]
    )).rows.map(user => user.id);
    users.push(...pagedAccounts);
    await db.query('INSERT INTO store_member ("userId", "storeId") SELECT unnest($1::uuid[]), $2', [pagedAccounts, store.id]);
    await go(delegatePage, '/admin/users');
    await delegatePage.waitForURL('**/stores');
    await go(adminPage, '/admin/users');
    await selectStore(store.name);
    const userRow = email => adminPage.getByRole('row').filter({ hasText: email });
    await userRow(delegate.email).waitFor();
    await userRow(owner.email).waitFor();
    await userRow(otherOwner.email).waitFor({ state: 'hidden' });
    const userIds = (await db.query(
      'SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY "createdAt" DESC, id DESC',
      [[owner.id, delegate.id, ...pagedAccounts]]
    )).rows.map(user => user.id);
    const usersPageTwo = watch(adminPage, 'GET', '/user');
    await adminPage.getByRole('button', { name: 'Következő' }).click();
    const pagedUsers = await usersPageTwo;
    assert.equal(new URL(pagedUsers.url()).searchParams.get('page'), '2');
    assert.deepEqual((await pagedUsers.json()).items.map(user => user.id), userIds.slice(30));
    await adminPage.getByRole('button', { name: 'Előző' }).click();
    await userRow(delegate.email).waitFor();
    const userSearch = adminPage.getByPlaceholder(/Keresés név, e-mail vagy rang/);
    async function searchUsers(value) {
      await userSearch.fill(value);
      await userSearch.press('Enter');
      await adminPage.waitForURL(url => url.searchParams.get('search') === value);
    }
    await searchUsers(`empty-${tag}`);
    await adminPage.getByText('Nincs regisztrált felhasználó a rendszerben a megadott szűrésekkel.', { exact: true }).waitFor();
    await searchUsers('store_owner');
    await userRow(owner.email).waitFor();
    await userRow(delegate.email).waitFor({ state: 'hidden' });
    await userRow(otherOwner.email).waitFor({ state: 'hidden' });
    await searchUsers(delegate.email);
    await userRow(delegate.email).waitFor();
    const userPath = `/user/${delegate.id}`;
    const readUser = async id => (await db.query('SELECT id, username, role, "passwordVersion" FROM users WHERE id = $1', [id])).rows[0];
    const initialUser = await readUser(delegate.id);
    const initialOther = await readUser(otherOwner.id);
    const updatedUserName = `Moderált fiók ${tag}`;
    for (const [index, role] of ['STORE_OWNER', 'ADMIN', 'USER'].entries()) {
      await userRow(delegate.email).getByRole('button', { name: 'Szerkesztés' }).click();
      const dialog = adminPage.getByRole('dialog', { name: 'Felhasználó szerkesztése' });
      await dialog.getByLabel('Felhasználónév').fill(updatedUserName);
      await dialog.getByLabel('Szerepkör').selectOption(role);
      const updated = watch(adminPage, 'PATCH', `${userPath}/admin-update`);
      adminPage.once('dialog', feedback => feedback.accept());
      await dialog.getByRole('button', { name: 'Mentés' }).click();
      assert.equal((await updated).status(), 200);
      await dialog.waitFor({ state: 'hidden' });
      assert.deepEqual(await readUser(delegate.id), {
        id: delegate.id, username: updatedUserName, role: role.toLowerCase(), passwordVersion: initialUser.passwordVersion + index + 1,
      });
    }
    assert.equal((await delegateGet(userPath)).status(), 401);
    await adminPage.reload();
    await userRow(delegate.email).getByText(updatedUserName, { exact: true }).waitFor();
    await searchUsers(updatedUserName);
    await userRow(delegate.email).waitFor();
    const deniedUserDelete = await api.delete(`${userPath}/admin-delete`, { headers: headers(buyer.token) });
    assert.equal(deniedUserDelete.status(), 403);
    const invalidUserDelete = await api.delete('/user/invalid-id/admin-delete', { headers: adminHeaders });
    assert.equal(invalidUserDelete.status(), 400);
    const deleteUser = userRow(delegate.email).getByRole('button', { name: 'Törlés' });
    adminPage.once('dialog', confirm => confirm.dismiss());
    await deleteUser.click();
    assert.ok(await readUser(delegate.id));
    const userDeleted = watch(adminPage, 'DELETE', `${userPath}/admin-delete`);
    adminPage.once('dialog', async confirm => {
      await confirm.accept();
      adminPage.once('dialog', feedback => feedback.accept());
    });
    await deleteUser.click();
    assert.equal((await userDeleted).status(), 200);
    await userRow(delegate.email).waitFor({ state: 'hidden' });
    assert.equal(await readUser(delegate.id), undefined);
    assert.deepEqual(await readUser(otherOwner.id), initialOther);
    console.log(JSON.stringify({ id: 'H-ADMIN-USER-COMBOS.roles-search-and-delete', status: 'PASS' }));

    currentCase = 'H-ADMIN-LOGS-FILTERS.webhook-and-login';
    const webhookType = `p24-webhook-${tag}`;
    const hiddenValue = `Synthetic-${randomUUID()}`;
    const seededEvents = (await db.query(
      `INSERT INTO webhook_events (event_type, payload, created_at)
       SELECT $1, $2, now() - number * interval '1 minute' FROM generate_series(1, 51) AS number
       RETURNING id, created_at`, [webhookType, { status: 'fixture', client_secret: hiddenValue }]
    )).rows.sort((left, right) => right.created_at - left.created_at);
    webhookLogs.push(...seededEvents.map(event => event.id));
    await go(ownerPage, '/admin/webhooks');
    await ownerPage.waitForURL('**/stores');
    await go(adminPage, '/admin/webhooks');
    const webhookSearch = adminPage.getByPlaceholder(/Keresés esemény típusa/);
    await webhookSearch.fill(webhookType);
    await webhookSearch.press('Enter');
    const firstEvent = adminPage.getByRole('row').filter({ hasText: seededEvents[0].id });
    await firstEvent.waitFor();
    const webhookDetail = await Promise.all([
      adminPage.waitForEvent('dialog').then(async alert => {
        const message = alert.message();
        await alert.accept();
        return message;
      }),
      firstEvent.getByRole('button', { name: 'JSON' }).click(),
    ]).then(([message]) => message);
    assert.match(webhookDetail, /"status": "fixture"/);
    assert.ok(!webhookDetail.includes(hiddenValue) && !webhookDetail.includes('client_secret'));
    const webhookPageTwo = watch(adminPage, 'GET', '/webhook-events');
    const webhookPagination = adminPage.getByRole('navigation', { name: 'Webhooknapló lapozása' });
    await webhookPagination.getByRole('button', { name: 'Következő' }).click();
    const nextWebhook = await webhookPageTwo;
    assert.equal(new URL(nextWebhook.url()).searchParams.get('page'), '2');
    assert.deepEqual((await nextWebhook.json()).items.map(event => event.id), [seededEvents[50].id]);
    await adminPage.getByRole('row').filter({ hasText: seededEvents[50].id }).waitFor();
    await webhookPagination.getByRole('button', { name: 'Előző' }).click();
    await firstEvent.waitFor();

    const loginMarker = `p24-audit-${tag}`;
    const city = `Tesztváros ${tag}`;
    const ip = '192.0.2.41';
    const loginIds = (await db.query(
      `INSERT INTO login_audit_logs ("attemptedEmail", success, "ipAddress", city, "userAgent") VALUES
        ($1, true, $5, $6, 'P24 Browser Fixture/1.0'),
        ($2, false, $5, $6, 'P24 Browser Fixture/2.0'),
        ($3, true, '192.0.2.42', $6, 'P24 Browser Fixture/3.0'),
        ($4, true, $5, 'Másik város', 'P24 Browser Fixture/4.0')
        RETURNING id, "attemptedEmail"`,
      [`${loginMarker}-success@example.test`, `${loginMarker}-failed@example.test`,
        `${loginMarker}-other-ip@example.test`, `${loginMarker}-other-city@example.test`, ip, city]
    )).rows;
    loginLogs.push(...loginIds.map(log => log.id));
    await adminPage.getByRole('button', { name: /Belépési napló/ }).click();
    const searchLogin = adminPage.getByPlaceholder(/E-mail, név, Chrome/);
    const ipFilter = adminPage.getByPlaceholder(/127\.0\.0\.1/);
    const cityFilter = adminPage.getByPlaceholder(/Pécs, Szekszárd/);
    const successFilter = adminPage.getByRole('combobox');
    await searchLogin.fill(loginMarker);
    await cityFilter.fill(city);
    await ipFilter.fill(ip);
    const filteredLogin = adminPage.waitForResponse(response => {
      const { pathname, searchParams } = new URL(response.url());
      return pathname === '/auth/login-logs' && searchParams.get('search') === loginMarker &&
        searchParams.get('success') === 'true' && searchParams.get('city') === city && searchParams.get('ip') === ip;
    });
    await successFilter.selectOption('true');
    const matchingLogin = await (await filteredLogin).json();
    assert.deepEqual(matchingLogin.map(entry => entry.id), [loginIds[0].id]);
    assert.equal(matchingLogin[0].userAgent, null, 'The login audit API redacts the legacy raw user agent');
    await adminPage.getByText(`(${loginIds[0].attemptedEmail})`, { exact: true }).waitFor();
    assert.equal(await adminPage.getByText(`(${loginIds[1].attemptedEmail})`, { exact: true }).count(), 0);
    await adminPage.getByRole('button', { name: /User-Agent/ }).click();
    const redactedAgent = adminPage.getByText('Nincs rögzített User-Agent', { exact: true });
    await redactedAgent.waitFor();
    assert.equal(await adminPage.getByText('P24 Browser Fixture/1.0', { exact: true }).count(), 0);
    await adminPage.getByRole('button', { name: /Bezárás/ }).click();
    await redactedAgent.waitFor({ state: 'hidden' });
    await successFilter.selectOption('false');
    await adminPage.getByText(`(${loginIds[1].attemptedEmail})`, { exact: true }).waitFor();
    await ipFilter.fill('192.0.2.99');
    await adminPage.getByText('Nincs a szűrésnek megfelelő belépési bejegyzés.', { exact: true }).waitFor();
    assert.equal((await api.get('/auth/login-logs', { headers: headers(buyer.token) })).status(), 403);
    console.log(JSON.stringify({ id: 'H-ADMIN-LOGS-FILTERS.webhook-and-login', status: 'PASS' }));
  } finally {
    try {
      if (webhookLogs.length) await db.query('DELETE FROM webhook_events WHERE id = ANY($1::uuid[])', [webhookLogs]);
      if (auditLogs.length) await db.query('DELETE FROM audit_logs WHERE id = ANY($1::uuid[])', [auditLogs]);
      if (loginLogs.length) await db.query('DELETE FROM login_audit_logs WHERE id = ANY($1::uuid[])', [loginLogs]);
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
  reportBrowserFailure(currentCase, error);
  if (process.env.GITHUB_ACTIONS === 'true') console.error(`::error title=Phase 24 browser acceptance::${currentCase} failed`);
  console.error(`${currentCase}: ${error.message}`);
  process.exitCode = 1;
});
