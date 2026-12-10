const assert = require('node:assert/strict');
const { launchBrowser } = require('./browser-engine.cjs');

const web = new URL(process.env.SMOKE_WEB_URL || 'http://127.0.0.1:3001');
const api = new URL(process.env.SMOKE_API_URL || 'http://127.0.0.1:3000');
for (const url of [web, api]) {
  assert.equal(url.protocol, 'http:');
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
}

async function run() {
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const store = { id: 'builder-fixture', slug: 'builder-fixture', name: 'Builder fixture', config: {} };
    const home = { id: 'page-fixture', title: 'Próba', slug: 'home', isHome: true };
    const pngFixtures = await page.evaluate(() => [[2400, 600], [600, 2400], [48, 48]].map(([width, height]) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const drawing = canvas.getContext('2d');
      drawing.fillStyle = '#294eec';
      drawing.fillRect(0, 0, width, height);
      drawing.fillStyle = '#efc118';
      drawing.fillRect(0, 0, width, Math.ceil(height / 4));
      return canvas.toDataURL('image/png');
    }));
    let rows = [{ id: 'intro', type: 'TEXT', config: { content: { text: 'Bevezető' } } }];
    let revision = 1;
    const cors = {
      'access-control-allow-origin': web.origin,
      'access-control-allow-methods': 'GET, PUT, OPTIONS',
      'access-control-allow-headers': 'authorization, content-type, x-builder-revision',
    };
    const token = role => `fixture.${Buffer.from(JSON.stringify({ role, sub: 'fixture-owner' })).toString('base64url')}.fixture`;
    await context.addInitScript(value => {
      if (!localStorage.getItem('token')) localStorage.setItem('token', value);
    }, token('store_owner'));
    await context.route(url => url.origin !== web.origin, async route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin !== api.origin) return route.abort();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      let json;
      if (url.pathname === '/component/store/builder-fixture/builder-revision') json = { revision: String(revision), actorId: 'fixture-owner' };
      else if (['/store/builder-fixture', '/store/by-slug/builder-fixture'].includes(url.pathname)) json = store;
      else if (url.pathname === '/page/store/builder-fixture') json = [home];
      else if (url.pathname === '/store/my-stores') json = [];
      else if (url.pathname === '/order/order-fixture') json = {
        id: 'order-fixture', store, items: [], status: 'DELIVERED', total: 2500, created_at: '2026-01-01',
      };
      else if (url.pathname === '/component/page/page-fixture') json = rows;
      else if (url.pathname === '/store/builder-fixture/catalog-cards') json = [];
      else if (url.pathname === '/component/store/builder-fixture/builder' && req.method() === 'PUT') {
        assert.equal(req.headers()['x-builder-revision'], String(revision));
        const result = req.postDataJSON().pages.find(item => item.id === home.id);
        rows = result.components.map((row, i) => ({ id: 'saved-' + i, ...row }));
        json = { revision: String(++revision), pages: [{ id: home.id, components: rows }] };
      } else return route.fulfill({ status: 404, headers: cors, json: {} });
      return route.fulfill({ status: 200, headers: cors, json });
    });
    const editor = () => page.goto(new URL('/stores/builder-fixture/builder', web).href);
    const shop = () => page.goto(new URL('/shop/builder-fixture', web).href);
    const canvas = page.locator('[aria-label="Oldal tartalma"]');
    const text = canvas.locator('[data-block-type=TEXT]');
    const images = canvas.locator('[data-block-type=IMAGE]');
    await editor();
    await text.waitFor();
    await text.click();
    const input = page.getByLabel('SZÖVEG TARTALMA');
    await input.fill('Bevezetőx');
    await input.press('Home');
    await input.press('Delete');
    assert.equal(await input.inputValue(), 'evezetőx');
    assert.equal(await text.count(), 1);
    await text.press('Enter');
    await page.keyboard.press('Delete');
    await text.waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Visszavonás', exact: true }).click();
    await text.waitFor();

    const captions = ['Fekvő kép', 'Álló kép', 'Kis kép'];
    for (const [index, caption] of captions.entries()) {
      await page.getByRole('complementary', { name: 'Komponenskatalógus és oldalkapcsolatok' }).getByRole('button', { name: /Kép/ }).click();
      await images.nth(index).press('Enter');
      await page.getByLabel('KÉP ALÁÍRÁS').fill(caption);
      await page.getByLabel('Kép feltöltése').setInputFiles({
        name: 'fixture.png', mimeType: 'image/png', buffer: Buffer.from(pngFixtures[index].split(',')[1], 'base64'),
      });
      await images.nth(index).getByRole('img', { name: caption }).waitFor();
    }

    const order = () => canvas.locator('[data-block-type][data-nested=false]').evaluateAll(nodes => nodes.map(node => node.dataset.blockType));
    await images.first().dragTo(text, { sourcePosition: { x: 25, y: 25 }, targetPosition: { x: 25, y: 15 } });
    assert.deepEqual(await order(), ['IMAGE', 'TEXT', 'IMAGE', 'IMAGE']);

    const small = images.last();
    await small.scrollIntoViewIfNeeded();
    const before = await small.boundingBox();
    const grip = await small.locator('[data-builder-resize-handle]').boundingBox();
    assert.ok(before && grip);
    await page.mouse.move(grip.x + 5, grip.y + 5);
    await page.mouse.down();
    await page.mouse.move(grip.x - 75, grip.y + 45, { steps: 6 });
    await page.mouse.up();
    const resized = await small.boundingBox();
    assert.ok(resized.width < before.width && resized.height > before.height, 'Top-level two-axis resize');

    await page.getByRole('button', { name: 'MENTÉS ADATBÁZISBA' }).click();
    await page.getByRole('status').filter({ hasText: 'sikeresen mentve' }).waitFor();
    assert.deepEqual(rows.map(row => row.type), ['IMAGE', 'TEXT', 'IMAGE', 'IMAGE']);
    await page.reload();
    await text.waitFor();
    assert.deepEqual(await order(), ['IMAGE', 'TEXT', 'IMAGE', 'IMAGE']);

    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const view of [editor, shop]) {
        await view();
        for (const caption of captions) {
          const image = page.getByRole('img', { name: caption, exact: true });
          await image.scrollIntoViewIfNeeded();
          await image.evaluate(img => img.decode());
          const geometry = await image.evaluate(img => {
            const rect = img.getBoundingClientRect();
            const parent = img.parentElement.getBoundingClientRect();
            return { fit: getComputedStyle(img).objectFit, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, parent: { left: parent.left, right: parent.right, top: parent.top, bottom: parent.bottom } };
          });
          assert.equal(geometry.fit, 'contain');
          assert.ok(geometry.left >= geometry.parent.left && geometry.right <= geometry.parent.right + 1 &&
            geometry.top >= geometry.parent.top && geometry.bottom <= geometry.parent.bottom + 1,
          `${caption} stays in its block at ${width}px`);
        }
        const horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert.ok(horizontalOverflow <= 1, `Unexpected page overflow at ${width}px`);
      }
    }
    await page.goto(new URL('/stores', web).href);
    const adminLink = page.getByRole('link', { name: 'Vissza az adminfelületre' });
    await page.getByRole('heading', { name: /Üdv/ }).waitFor();
    assert.equal(await adminLink.count(), 0, 'Store owners do not get the platform-admin link');
    await page.evaluate(value => localStorage.setItem('token', value), token('ADMIN'));
    await page.reload();
    await adminLink.waitFor();
    assert.equal(await adminLink.getAttribute('href'), '/admin');
    await editor();
    await adminLink.waitFor();

    await page.goto(new URL('/customer/orders/order-fixture', web).href);
    const orderedStore = page.getByRole('link', { name: store.name });
    await orderedStore.waitFor();
    assert.equal(await orderedStore.getAttribute('href'), '/shop/builder-fixture');
    console.log('PASS: Builder keyboard deletion/undo, real images, mouse reorder/resize, mock publication, responsive rendering, and admin/order links');
  } finally { await browser.close(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
