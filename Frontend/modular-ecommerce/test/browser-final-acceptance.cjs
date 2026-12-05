const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { chromium, request } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const { Client } = require('../../../Backend/node_modules/pg');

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
    return { email, token: await login(email, password) };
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
  const watch = (page, method, path) => page.waitForResponse(response =>
    response.request().method() === method && new URL(response.url()).origin === apiURL.origin &&
    new URL(response.url()).pathname === path, { timeout: 10000 });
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
    await go(adminPage, '/admin/pages');
    await adminPage.getByText(foreignTitle, { exact: true }).waitFor();
    await selectStore(store.name);
    await adminPage.getByText(pageTitle, { exact: true }).waitFor();
    await editAndDelete({
      endpoint: '/page', rowName: pageTitle, id: localPage.id, dialogTitle: 'Oldal szerkesztése',
      field: 'Oldal Címe (Title)', otherRowName: foreignTitle,
      read: async () => (await db.query('SELECT id, title AS label, slug, "storeId" FROM pages WHERE id = ANY($1::uuid[]) ORDER BY id',
        [[localPage.id, foreignPage.id]])).rows,
    });
    console.log(JSON.stringify({ id: 'H-ADMIN-PAGES-CRUD.filter-edit-delete', status: 'PASS' }));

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
    await assign(activeMember, orderRole);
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
  } finally {
    try {
      if (stores.length) await db.query('DELETE FROM stores WHERE id = ANY($1::uuid[])', [stores]);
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
