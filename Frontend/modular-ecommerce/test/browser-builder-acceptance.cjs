const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { request } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const { launchBrowser, reportBrowserFailure } = require('./browser-engine.cjs');

const apiURL = new URL(process.env.SMOKE_API_URL);
const webURL = new URL(process.env.SMOKE_WEB_URL);
for (const url of [apiURL, webURL]) {
  assert.equal(url.protocol, 'http:');
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
}
assert.equal(process.env.SMOKE_SYNTHETIC_DB, 'yes');

async function run() {
  const api = await request.newContext({ baseURL: apiURL.href });
  const browser = await launchBrowser();
  const email = `p23-builder-${randomUUID()}@example.test`;
  const password = randomUUID();
  const user = await api.post('/user', { data: { email, password, role: 'store_owner' } });
  assert.equal(user.status(), 201);
  const account = await user.json();
  const login = await api.post('/auth/login', { data: { email, password } });
  assert.equal(login.status(), 201);
  const token = (await login.json()).access_token;
  const headers = { Authorization: `Bearer ${token}` };
  const stores = [];
  const createStore = async () => {
    const response = await api.post('/store', { headers, data: { name: `Builder acceptance ${randomUUID()}` } });
    assert.equal(response.status(), 201);
    const store = await response.json();
    stores.push(store.id);
    return store;
  };

  async function scenario(id, action) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    await context.route('**/*', route => [apiURL.origin, webURL.origin].includes(new URL(route.request().url()).origin)
      ? route.continue() : route.abort());
    await context.addInitScript(value => localStorage.setItem('token', value), token);
    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    try {
      await action(page);
      console.log(JSON.stringify({ id, status: 'PASS' }));
    } catch (error) {
      reportBrowserFailure(id, error);
      console.error(`${id}: ${error.message}`);
      console.log(JSON.stringify({ id, status: 'FAIL' }));
      process.exitCode = 1;
    } finally { await context.close(); }
  }

  const go = (page, path) => page.goto(new URL(path, webURL).href);
  const builderPath = store => `/stores/${store.id}/builder`;
  const canvas = page => page.getByRole('region', { name: 'Szerkesztővászon' });
  const controls = page => page.getByRole('complementary', { name: 'Komponenskatalógus és oldalkapcsolatok' });
  const palette = page => controls(page).getByRole('button', { name: /Szöveg/ });
  const panel = page => page.getByRole('region', { name: 'Szerkesztési beállítások' });
  const publish = async page => {
    await page.getByRole('button', { name: 'MENTÉS ADATBÁZISBA' }).click();
    await page.getByRole('status').filter({ hasText: 'sikeresen mentve' }).waitFor();
  };

  try {
    await scenario('H-BUILDER-HISTORY-LIMIT', async page => {
      const shop = await createStore();
      await go(page, builderPath(shop));
      await canvas(page).getByRole('heading', { name: /Építse fel/ }).waitFor();
      const blocks = canvas(page).locator('[data-block-type=TEXT][data-nested=false]');
      for (let index = 0; index < 23; index++) await palette(page).click();
      assert.equal(await blocks.count(), 23);
      const undo = page.getByRole('button', { name: 'Visszavonás', exact: true });
      const redo = page.getByRole('button', { name: 'Újraalkalmazás', exact: true });
      for (let index = 0; index < 20; index++) await undo.click();
      assert.ok(await undo.isDisabled());
      assert.equal(await blocks.count(), 3);
      for (let index = 0; index < 20; index++) await redo.click();
      assert.ok(await redo.isDisabled());
      assert.equal(await blocks.count(), 23);
      await undo.click();
      await palette(page).click();
      assert.ok(await redo.isDisabled());

      const bigShop = await createStore();
      const created = await api.post('/page', {
        headers, data: { storeId: bigShop.id, title: 'Előzménytár bájtpróba', slug: 'history-bytes', isHome: true },
      });
      assert.equal(created.status(), 201);
      const record = await created.json();
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/x1sAAAAASUVORK5CYII=', 'base64');
      const url = 'data:image/png;base64,' + Buffer.concat([png, Buffer.alloc(550_000)]).toString('base64');
      const seeded = await api.put(`/component/store/${bigShop.id}/builder`, {
        headers,
        data: { config: {}, pages: [{ id: record.id, slug: record.slug, title: record.title,
          components: [{ type: 'IMAGE', config: { content: { url, caption: 'Nagy helyi kép' } } }],
        }] },
      });
      assert.equal(seeded.status(), 200);
      await page.getByText('Helyi vázlat elmentve.', { exact: true }).waitFor();
      await go(page, builderPath(bigShop));
      await canvas(page).getByRole('img', { name: 'Nagy helyi kép' }).waitFor();
      for (let index = 0; index < 4; index++) await palette(page).click();
      assert.equal(await blocks.count(), 4);
      await undo.click();
      await undo.click();
      assert.ok(await undo.isDisabled());
      assert.equal(await blocks.count(), 2);
    });

    await scenario('H-BUILDER-DRAG', async page => {
      const shop = await createStore();
      await go(page, builderPath(shop));
      await canvas(page).getByRole('heading', { name: /Építse fel/ }).waitFor();
      await controls(page).getByRole('button', { name: /Üres Doboz/ }).click();
      const box = canvas(page).getByRole('group', { name: 'Blokk: Doboz', exact: true });
      const target = box.locator(':scope > div').first();
      await palette(page).dragTo(target, { targetPosition: { x: 45, y: 30 } });
      const nested = box.locator('[data-block-type=TEXT][data-nested=true]');
      await nested.waitFor();
      await nested.click();
      const editor = panel(page).getByLabel('SZÖVEG TARTALMA');
      await editor.fill('Natív húzással létrehozott blokk');
      const originalLeft = await nested.evaluate(node => parseFloat(node.style.left));
      await nested.dragTo(target, { sourcePosition: { x: 8, y: 8 }, targetPosition: { x: 125, y: 45 } });
      const moved = await nested.evaluate(node => parseFloat(node.style.left));
      assert.ok(moved > originalLeft, 'Nested block did not move right');
      await nested.dragTo(target, { sourcePosition: { x: 25, y: 25 }, targetPosition: { x: 14, y: 14 } });
      assert.deepEqual(await nested.evaluate(node => [node.style.left, node.style.top]), ['0px', '0px']);
      await nested.dragTo(target, { sourcePosition: { x: 8, y: 8 }, targetPosition: { x: 125, y: 45 } });

      const handle = nested.locator(':scope > [data-builder-resize-handle]');
      await handle.scrollIntoViewIfNeeded();
      const grip = await handle.boundingBox();
      assert.ok(grip, 'The resize grip is visible');
      const startX = grip.x + grip.width / 2;
      const startY = grip.y + grip.height / 2;
      assert.ok(await handle.evaluate((node, point) => document.elementFromPoint(point.x, point.y) === node,
        { x: startX, y: startY }), 'The resize grip receives input');
      const beforeResize = await nested.evaluate(node => ({ width: node.offsetWidth, height: node.offsetHeight }));
      const observedInput = await handle.evaluateHandle(node => {
        const events = [];
        for (const type of ['pointerdown', 'mousedown', 'gotpointercapture', 'lostpointercapture', 'pointercancel']) {
          node.addEventListener(type, event => {
            events.push([type, event.button, event.isPrimary, event.target === node]);
          }, { once: true });
        }
        return events;
      });
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      const captured = await nested.evaluate(node => !node.draggable);
      await page.mouse.move(startX + 26, startY + 20, { steps: 8 });
      await page.mouse.up();
      const resized = await nested.evaluate(node => ({ width: node.offsetWidth, height: node.offsetHeight }));
      if ((!captured || resized.width <= beforeResize.width) && process.env.GITHUB_ACTIONS === 'true') {
        console.error(`::error title=Builder grip events::${JSON.stringify(await observedInput.jsonValue())}`);
      }
      await observedInput.dispose();
      assert.ok(captured, 'The resize grip started tracking the pointer');
      assert.ok(resized.width > beforeResize.width && resized.height > beforeResize.height,
        'Native resize did not increase the width and height');
      assert.equal(await nested.evaluate(node => node.draggable), true);
      await publish(page);
      await page.reload();
      await nested.getByText('Natív húzással létrehozott blokk', { exact: true }).waitFor();
      const reloaded = await nested.evaluate(node => ({
        left: parseFloat(node.style.left), width: node.offsetWidth, height: node.offsetHeight,
      }));
      assert.deepEqual(reloaded, { left: moved, ...resized });
      await go(page, `/shop/${shop.slug}`);
      await page.getByText('Natív húzással létrehozott blokk', { exact: true }).waitFor();
    });

    await scenario('H-BUILDER-PAGES', async page => {
      const shop = await createStore();
      await go(page, builderPath(shop));
      await canvas(page).getByRole('heading', { name: /Építse fel/ }).waitFor();
      const tabs = page.getByRole('group', { name: 'Szerkesztő oldalai' });
      const home = tabs.locator('button[aria-current=page]');
      const homeName = await home.getAttribute('aria-label');
      await tabs.getByRole('button', { name: 'Új oldal hozzáadása' }).click();
      await page.getByRole('status').filter({ hasText: /oldal létrehozva/ }).waitFor();
      await canvas(page).getByLabel('Oldal neve').fill('Elfogadási aloldal');
      await panel(page).getByLabel('Oldal Egyedi Háttérszíne').fill('#24415c');
      await palette(page).click();
      await panel(page).getByLabel('SZÖVEG TARTALMA').fill('Publikált aloldali szöveg');
      await tabs.getByRole('button', { name: homeName, exact: true }).click();
      await controls(page).getByRole('button', { name: /Menü Linkek/ }).click();
      const firstLink = panel(page).locator('input[value="Főoldal"]');
      await firstLink.fill('Elfogadási menühivatkozás');
      await canvas(page).getByText('Elfogadási menühivatkozás', { exact: true }).waitFor();
      await page.getByRole('button', { name: /Navigáció/ }).first().click();
      await controls(page).getByRole('button', { name: /Elfogadási menühivatkozás/ }).click();
      await controls(page).getByRole('button', { name: /Elfogadási aloldal/ }).click();
      await publish(page);
      await go(page, `/shop/${shop.slug}`);
      await page.getByRole('button', { name: 'Elfogadási menühivatkozás', exact: true }).click();
      await page.getByText('Publikált aloldali szöveg', { exact: true }).waitFor();
      assert.equal(await page.locator('main').evaluate(el => getComputedStyle(el.parentElement).backgroundColor), 'rgb(36, 65, 92)');
      await go(page, builderPath(shop));
      await tabs.getByRole('button', { name: 'Elfogadási aloldal', exact: true }).click();
      page.once('dialog', dialog => dialog.accept());
      await canvas(page).getByRole('button', { name: /Oldal törlése/ }).click();
      await page.getByRole('status').filter({ hasText: /Oldal sikeresen törölve/ }).waitFor();
      const pages = await (await api.get(`/page/store/${shop.id}`)).json();
      assert.ok(!pages.some(row => row.title === 'Elfogadási aloldal'));
    });
  } finally {
    await browser.close();
    for (const id of stores) assert.ok((await api.delete(`/store/${id}`, { headers })).ok());
    assert.ok((await api.delete(`/user/${account.id}`, { headers })).ok());
    await api.dispose();
  }
}

run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
