const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { chromium, request } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const { Client } = require('../../../Backend/node_modules/pg');

const apiURL = new URL(process.env.SMOKE_API_URL);
const webURL = new URL(process.env.SMOKE_WEB_URL);
const mailURL = new URL(process.env.SMOKE_MAILPIT_URL);
for (const url of [apiURL, webURL, mailURL]) {
  assert.equal(url.protocol, 'http:');
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
}
assert.equal(process.env.SMOKE_SYNTHETIC_DB, 'yes');
assert.ok(['localhost', '127.0.0.1'].includes(process.env.DATABASE_HOST));
assert.match(process.env.DATABASE_NAME || '', /_test$|^ci_ecommerce$/);
assert.ok(!process.env.DATABASE_URL);

const tag = randomUUID().slice(0, 8);
const password = `Synthetic-${randomUUID()}`;
const auth = token => ({ Authorization: `Bearer ${token}` });

async function run() {
  const db = new Client({
    host: process.env.DATABASE_HOST, port: Number(process.env.DATABASE_PORT),
    user: process.env.DATABASE_USER, password: process.env.DATABASE_PASS, database: process.env.DATABASE_NAME,
  });
  const api = await request.newContext({ baseURL: apiURL.href });
  const mailbox = await request.newContext({ baseURL: mailURL.href });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const users = [];
  let store;
  async function scenario(id, action) {
    const context = await browser.newContext();
    await context.route('**/*', route => [apiURL.origin, webURL.origin].includes(new URL(route.request().url()).origin)
      ? route.continue() : route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    try {
      await action(page, context);
      console.log(JSON.stringify({ id, status: 'PASS' }));
    } catch (error) {
      console.error(`${id}: ${error.message}`);
      console.log(JSON.stringify({ id, status: 'FAIL' }));
      process.exitCode = 1;
    } finally { await context.close(); }
  }
  const go = (page, path) => page.goto(new URL(path, webURL).href);
  const watch = (page, method, path) => page.waitForResponse(res =>
    res.request().method() === method && new URL(res.url()).origin === apiURL.origin && new URL(res.url()).pathname === path);
  const makeUser = async (label, role = 'user') => {
    const email = `p23-${label}-${tag}@example.test`;
    const res = await api.post('/user', { data: { email, password, role } });
    assert.equal(res.status(), 201);
    const user = await res.json();
    users.push(user.id);
    return { ...user, email };
  };
  const enterCredentials = async (page, user, secret) => {
    await page.getByLabel('Email', { exact: true }).fill(user.email);
    await page.getByLabel('Jelszó', { exact: true }).fill(secret);
  };
  async function login(page, user, secret = password) {
    await go(page, '/login');
    await enterCredentials(page, user, secret);
    await page.getByRole('button', { name: 'Bejelentkezés', exact: true }).click();
    await page.waitForURL(user.role === 'admin' ? '**/admin' : user.role === 'store_owner' ? '**/stores' : '**/customer/dashboard');
    return await page.evaluate(() => localStorage.getItem('token'));
  }

  try {
    await db.connect();
    const account = await makeUser('buyer');
    const foreign = await makeUser('other');
    const resetAccount = await makeUser('reset');
    const owner = await makeUser('owner', 'store_owner');
    const token = (await (await api.post('/auth/login', { data: { email: owner.email, password } })).json()).access_token;
    const created = await api.post('/store', { headers: auth(token), data: { name: `Account fixture ${tag}` } });
    assert.equal(created.status(), 201);
    store = await created.json();

    await scenario('H-REGISTER-INVALID', async page => {
      await go(page, '/login?mode=register');
      await page.getByLabel('Felhasználónév').fill(`duplicate-${tag}`);
      const email = page.getByLabel('Email', { exact: true });
      await enterCredentials(page, { email: 'not-an-email' }, password);
      const submit = page.getByRole('button', { name: 'Fiók létrehozása' });
      await submit.click();
      assert.equal(await email.evaluate(node => node.validity.typeMismatch), true);
      assert.equal(await email.evaluate(node => node === document.activeElement), true);
      await email.fill(account.email);
      const duplicate = watch(page, 'POST', '/user');
      await submit.click();
      assert.equal((await duplicate).status(), 409);
      await page.getByText('Ez az e-mail-cím már használatban van!', { exact: true }).waitFor();
      assert.equal((await db.query('SELECT count(*)::int AS count FROM users WHERE email=$1', [account.email])).rows[0].count, 1);
    });

    await scenario('H-LOGIN-INVALID', async page => {
      await go(page, '/login');
      await enterCredentials(page, account, 'Wrong-synthetic-password');
      const denied = watch(page, 'POST', '/auth/login');
      await page.getByRole('button', { name: 'Bejelentkezés', exact: true }).click();
      const response = await denied;
      assert.equal(response.status(), 401);
      const { message } = await response.json();
      await page.getByText(message, { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => localStorage.getItem('token')), null);
      await go(page, `/stores/${store.id}/builder`);
      await page.waitForURL('**/login');
      await page.getByRole('heading', { name: 'Bejelentkezés', exact: true }).waitFor();
    });

    await scenario('H-RESET-INVALID', async page => {
      const knownLinks = new Set();
      async function send(email) {
        await go(page, '/forgot-password');
        await page.getByLabel('E-mail-cím').fill(email);
        await page.getByRole('button', { name: 'Hivatkozás kérése' }).click();
        await page.getByRole('status').filter({ hasText: 'elküldjük' }).waitFor();
      }
      async function getLink() {
        const deadline = Date.now() + 8000;
        while (Date.now() < deadline) {
          const { messages } = await (await mailbox.get('/api/v1/messages')).json();
          const mail = messages.find(row => !knownLinks.has(row.ID) && row.To.some(to => to.Address === resetAccount.email));
          if (mail) {
            knownLinks.add(mail.ID);
            const { Text } = await (await mailbox.get('/api/v1/message/' + mail.ID)).json();
            const link = new URL(Text.match(/https?:\/\/[^\s]+/)[0]);
            assert.equal(link.origin, webURL.origin);
            return link.href;
          }
          await new Promise(resolve => setTimeout(resolve, 150));
        }
        throw new Error('Mailpit reset link did not arrive.');
      }
      async function confirm(link, accepted) {
        await page.goto(link);
        await page.getByLabel('Új jelszó').fill(password + '-reset');
        const result = watch(page, 'POST', '/auth/password-reset/confirm');
        await page.getByRole('button', { name: 'Új jelszó mentése' }).click();
        const response = await result;
        if (accepted) {
          assert.ok(response.ok());
          await page.getByRole('status').filter({ hasText: /jelszavad megváltozott/ }).waitFor();
        } else {
          assert.equal(response.status(), 400);
          await page.getByRole('alert').filter({ hasText: /érvénytelen, lejárt/ }).waitFor();
        }
      }
      await send(`p23-missing-${tag}@example.test`);
      await send(resetAccount.email);
      const expired = await getLink();
      await db.query('UPDATE users SET "passwordResetExpiresAt" = now() - interval \'1 minute\' WHERE id = $1', [resetAccount.id]);
      await confirm(expired, false);
      await send(resetAccount.email);
      const current = await getLink();
      await confirm(current, true);
      await confirm(current, false);
      await login(page, resetAccount, password + '-reset');
    });

    await scenario('H-CUSTOMER-PAGES', async page => {
      const rows = await db.query(`INSERT INTO orders (store_id,user_id,total,status,created_at)
        SELECT $1,$2,2500,'PROCESSING',now() - offset_id * interval '1 minute'
        FROM generate_series(1,31) AS fixture(offset_id) RETURNING id`, [store.id, account.id]);
      await login(page, account);
      const orderLinks = page.getByRole('link', { name: 'Részletek', exact: true });
      await orderLinks.first().waitFor();
      assert.equal(await orderLinks.count(), 30);
      const earlier = await orderLinks.evaluateAll(links => links.map(link => link.getAttribute('href')));
      await page.getByRole('button', { name: 'Következő', exact: true }).click();
      await page.getByText('2. oldal', { exact: true }).waitFor();
      assert.equal(await orderLinks.count(), 1);
      const last = await orderLinks.getAttribute('href');
      assert.ok(!earlier.includes(last));
      assert.ok(rows.rows.some(row => last.endsWith(row.id)));
      await page.getByRole('button', { name: 'Előző', exact: true }).click();
      await page.getByText('1. oldal', { exact: true }).waitFor();
      assert.equal(await orderLinks.count(), 30);
    });

    await scenario('H-PROFILE-FOREIGN', async page => {
      const token = await login(page, account);
      const own = watch(page, 'GET', `/user/${account.id}`);
      await go(page, `/customer/profile?userId=${foreign.id}`);
      assert.equal((await own).status(), 200);
      const email = page.getByLabel('Email cím', { exact: true });
      await page.waitForFunction(value => document.querySelector('#profile-email')?.value === value, account.email);
      assert.equal(await email.inputValue(), account.email);
      const denied = await api.get(`/user/${foreign.id}`, { headers: auth(token) });
      assert.equal(denied.status(), 403);
    });

    await scenario('H-NOTIFICATION-BULK', async page => {
      const table = 'notifications';
      await db.query(`INSERT INTO ${table} (user_id,message) VALUES ($1,'Első szintetikus'),($1,'Második szintetikus'),($2,'Idegen szintetikus')`,
        [account.id, foreign.id]);
      await login(page, account);
      const unread = page.getByRole('button', { name: 'Értesítések, 2 olvasatlan' });
      const read = watch(page, 'PATCH', '/notifications/read-all');
      await unread.click();
      assert.ok((await read).ok());
      const bell = page.getByRole('button', { name: 'Értesítések', exact: true });
      await bell.waitFor();
      const mine = await db.query('SELECT count(*)::int AS count FROM notifications WHERE user_id=$1 AND is_read', [account.id]);
      assert.equal(mine.rows[0].count, 2);
      page.once('dialog', dialog => dialog.accept());
      const removed = watch(page, 'DELETE', '/notifications/delete-all');
      await page.getByRole('button', { name: 'Összes törlése' }).click();
      assert.ok((await removed).ok());
      await bell.click();
      await page.getByText('Nincsenek értesítések.', { exact: true }).waitFor();
      const others = await db.query('SELECT is_read FROM notifications WHERE user_id=$1', [foreign.id]);
      assert.deepEqual(others.rows, [{ is_read: false }]);
    });

    await scenario('H-PREF-PASSWORD', async (page, context) => {
      const firstToken = await login(page, account);
      const another = await context.newPage();
      const anotherToken = await login(another, account);
      assert.notEqual(firstToken, anotherToken);
      await go(page, '/settings');
      const current = page.getByLabel('Jelenlegi Jelszó', { exact: true });
      const replacement = password + '-new';
      await current.fill('wrong-password-synthetic');
      await page.getByLabel('Új Jelszó', { exact: true }).fill(replacement);
      await page.getByLabel('Új Jelszó Még egyszer', { exact: true }).fill(replacement);
      const submit = page.getByRole('button', { name: 'Jelszó Frissítése' });
      const invalid = watch(page, 'PATCH', '/user/change-password');
      await submit.click();
      assert.equal((await invalid).status(), 400);
      await page.getByText(/jelenlegi jelszó helytelen/).waitFor();
      await current.fill(password);
      const updated = watch(page, 'PATCH', '/user/change-password');
      await submit.click();
      assert.ok((await updated).ok());
      await page.getByText('Jelszó sikeresen megváltoztatva!', { exact: false }).waitFor();
      for (const token of [firstToken, anotherToken]) {
        assert.equal((await api.get(`/user/${account.id}`, { headers: auth(token) })).status(), 401);
      }
      await another.reload();
      await another.waitForURL('**/login');
      await login(page, account, replacement);
    });

    await scenario('H-CUSTOMER-TABS', async (page, context) => {
      await login(page, foreign);
      const another = await context.newPage();
      await go(another, '/customer/profile');
      await another.getByLabel('Email cím').waitFor();
      await page.getByRole('button', { name: 'Kijelentkezés' }).click();
      await page.waitForURL('**/login');
      await another.reload();
      await another.waitForURL('**/login');
      await page.goBack();
      await page.waitForURL('**/login');
      await page.getByRole('heading', { name: 'Bejelentkezés' }).waitFor();
    });
    if (process.env.SMOKE_ADMIN_PASSWORD) {
      const admin = { email: process.env.SMOKE_ADMIN_EMAIL || 'admin@platform.hu', role: 'admin' };
      await scenario('H-ADMIN-SEND', async page => {
        await login(page, admin, process.env.SMOKE_ADMIN_PASSWORD);
        await go(page, '/admin/notifications');
        async function deliver(mode, endpoint, expected) {
          const message = `p23-admin-${tag}-${mode}`;
          await page.getByPlaceholder('Ide írd az értesítés szövegét...').fill(message);
          const [, sent] = await Promise.all([
            page.getByRole('button', { name: /értesítés küldése/i }).click(),
            watch(page, 'POST', '/notifications/' + endpoint),
          ]);
          assert.equal(sent.status(), 201);
          await page.getByText('Sikeres küldés!', { exact: false }).waitFor();
          const response = await db.query('SELECT user_id FROM notifications WHERE message=$1 ORDER BY user_id', [message]);
          assert.deepEqual(response.rows.map(row => row.user_id), [...expected].sort());
        }
        const recipient = page.getByRole('searchbox', { name: 'Célpontok keresése' });
        await page.getByRole('button', { name: 'Célzott Felhasználók' }).click();
        await recipient.fill(account.email);
        await page.getByRole('checkbox', { name: new RegExp(account.email) }).check();
        await deliver('user', 'send-users', [account.id]);

        await page.getByRole('button', { name: 'Célzott Boltok' }).click();
        await recipient.fill(store.name);
        await page.getByRole('checkbox', { name: new RegExp(store.name) }).check();
        await deliver('shop', 'send', [owner.id]);

        await page.getByRole('button', { name: /Tömeges \(Broadcast\)/ }).click();
        await page.getByRole('radio', { name: 'Csak Vásárlók' }).check();
        const customers = await db.query("SELECT id FROM users WHERE role='user' AND email LIKE '%@example.test'");
        const total = await db.query("SELECT count(*)::int AS count FROM users WHERE role='user'");
        assert.equal(customers.rowCount, total.rows[0].count, 'Broadcast requires only synthetic customer accounts');
        await deliver('broadcast', 'broadcast', customers.rows.map(user => user.id));
      });

      await scenario('H-ADMIN-SETTINGS-WRITES', async page => {
        const adminToken = await login(page, admin, process.env.SMOKE_ADMIN_PASSWORD);
        const headers = auth(adminToken);
        const previous = await api.get('/system-settings', { headers });
        const { id, ...before } = await previous.json();
        await go(page, '/settings');
        const maintenance = page.getByRole('switch', { name: /Karbantartási Mód/ });
        const newStores = page.getByRole('switch', { name: /Új Boltok Létrehozásának/ });
        const reserve = page.getByRole('spinbutton', { name: 'Kosárfoglalás lejárata (perc)' });
        const cooldown = page.getByRole('spinbutton', { name: 'Bolti marketing cooldown (nap)' });
        try {
          if (before.maintenance_mode !== true) await maintenance.click();
          if (before.allow_new_stores !== false) await newStores.click();
          await reserve.fill('23');
          await cooldown.fill('3');
          const maintenanceMessage = `Szintetikus karbantartás ${tag}`;
          await page.getByLabel(/Karbantartási üzenet/).fill(maintenanceMessage);
          const [, saved] = await Promise.all([
            page.getByRole('button', { name: 'Változások Mentése' }).click(),
            watch(page, 'PATCH', '/system-settings'),
          ]);
          assert.ok(saved.ok());
          await page.getByText('Beállítások sikeresen mentve!', { exact: false }).waitFor();
          const values = await db.query(`SELECT maintenance_mode, maintenance_message, allow_new_stores,
            cart_reservation_minutes, marketing_cooldown_days FROM system_settings WHERE id=1`);
          assert.deepEqual(values.rows[0], {
            maintenance_mode: true, maintenance_message: maintenanceMessage, allow_new_stores: false,
            cart_reservation_minutes: 23, marketing_cooldown_days: 3,
          });
          const blockedStore = await api.post('/store', { headers: auth(token), data: { name: `Blocked fixture ${tag}` } });
          assert.equal(blockedStore.status(), 403);
          const blockedOrder = await api.post('/order', { data: {} });
          assert.equal(blockedOrder.status(), 503);
          assert.equal((await blockedOrder.json()).message, maintenanceMessage);
          const [, clear] = await Promise.all([
            page.getByRole('button', { name: /Rendszer Cache Ürítése/ }).click(),
            watch(page, 'POST', '/system-settings/cache/clear'),
          ]);
          assert.ok(clear.ok());
        } finally {
          const restored = await api.patch('/system-settings', { headers, data: before });
          assert.ok(restored.ok(), 'Could not restore isolated platform settings');
          const state = await api.get('/system-settings', { headers });
          assert.deepEqual(await state.json(), { id, ...before });
        }
      });
    }
  } finally {
    try {
      if (store) {
        await db.query('DELETE FROM orders WHERE store_id=$1', [store.id]);
        await db.query('DELETE FROM stores WHERE id=$1', [store.id]);
      }
      await db.query('DELETE FROM notifications WHERE message LIKE $1', [`p23-admin-${tag}-%`]);
      if (users.length) {
        await db.query('DELETE FROM notifications WHERE user_id=ANY($1)', [users]);
        await db.query('DELETE FROM users WHERE id=ANY($1)', [users]);
      }
    } finally {
      await db.end();
      await browser.close();
      await api.dispose();
      await mailbox.dispose();
    }
  }
}

run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
