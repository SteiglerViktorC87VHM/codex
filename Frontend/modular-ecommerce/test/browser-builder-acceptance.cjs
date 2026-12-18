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
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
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
      const target = box.locator(':scope > [data-builder-dropbox]');
      await palette(page).dragTo(target, { targetPosition: { x: 45, y: 30 } });
      const nested = box.locator('[data-block-type=TEXT][data-nested=true]');
      await nested.waitFor();
      await nested.click();
      const editor = panel(page).getByLabel('SZÖVEG TARTALMA');
      await editor.fill('Natív húzással létrehozott blokk');
      const settings = panel(page);
      const placement = settings.getByRole('checkbox', { name: 'Strukturált elrendezés', exact: true });
      assert.equal(await placement.isChecked(), true);
      await placement.uncheck();
      await settings.getByRole('spinbutton', { name: 'Szélesség (px)', exact: true }).fill('250');
      const nestedId = await nested.getAttribute('id');
      await page.waitForFunction(id => document.getElementById(id)?.offsetWidth === 250, nestedId);
      const originalLeft = await nested.evaluate(node => node.offsetLeft);
      await nested.dragTo(target, { sourcePosition: { x: 18, y: 18 }, targetPosition: { x: 125, y: 45 } });
      await page.waitForFunction(({ id, left }) => document.getElementById(id)?.offsetLeft > left,
        { id: nestedId, left: originalLeft });
      const moved = await nested.evaluate(node => node.offsetLeft);
      assert.ok(moved > originalLeft, 'Nested block did not move right');
      await nested.dragTo(target, { sourcePosition: { x: 36, y: 36 }, targetPosition: { x: 25, y: 25 } });
      await page.waitForFunction(id => {
        const node = document.getElementById(id);
        return node?.offsetLeft === 0 && node.offsetTop === 0;
      }, nestedId);
      await nested.dragTo(target, { sourcePosition: { x: 18, y: 18 }, targetPosition: { x: 125, y: 45 } });

      await page.waitForFunction(id => document.getElementById(id)?.offsetLeft > 0, nestedId);
      const leftBeforeResize = await nested.evaluate(node => node.offsetLeft);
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
      await page.waitForFunction(({ id, width, height }) => {
        const node = document.getElementById(id);
        return node?.draggable && Math.abs(node.offsetWidth - width) <= 1 &&
          Math.abs(node.offsetHeight - height) <= 1;
      }, { id: nestedId, width: beforeResize.width + 26, height: beforeResize.height + 20 });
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
        left: node.offsetLeft, width: node.offsetWidth, height: node.offsetHeight,
      }));
      assert.deepEqual(reloaded, { left: leftBeforeResize, ...resized });
      await go(page, `/shop/${shop.slug}`);
      await page.getByText('Natív húzással létrehozott blokk', { exact: true }).waitFor();
    });

    await scenario('H-BUILDER-FULL-BLOCKS', async page => {
      const shop = await createStore();
      const productResponse = await api.post(`/product/store/${shop.id}`, {
        headers, data: { name: 'Mátrix próbatermék', categoryName: 'Próba', stock: 3, price: 2500 },
      });
      assert.equal(productResponse.status(), 201);
      const product = await productResponse.json();
      await go(page, builderPath(shop));
      await canvas(page).getByRole('heading', { name: /Építse fel/ }).waitFor();
      const inspector = panel(page);
      const actions = inspector.getByRole('group', { name: 'Komponensműveletek' });
      const blocks = canvas(page).locator('[data-block-type][data-nested=false]');
      await blocks.and(page.locator('[data-block-type=HERO]')).press('Enter');
      await actions.getByRole('button', { name: 'Törlés' }).click();
      assert.equal(await blocks.count(), 0);
      const image = {
        name: 'matrix.png', mimeType: 'image/png',
        buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64'),
      };
      const cases = [
        ['HERO', /Főcím \(Hero\)/, 'FŐCÍM', 'title', 'Mátrix főcím'],
        ['TEXT', /Szöveg/, 'SZÖVEG TARTALMA', 'text', 'Mátrix szöveg'],
        ['BUTTON', /Gomb/, 'GOMB SZÖVEG', 'text', 'Mátrix gomb'],
        ['IMAGE', /Kép/, 'KÉP ALÁÍRÁS', 'caption', 'Mátrix kép'],
        ['LOGO', /Logó/, 'LOGÓ SZÖVEG', 'text', 'Mátrix logó'],
        ['NAV', /Menü Linkek/, null, null, null],
        ['PRODUCT_GRID', /Termék ?[Rr]ács/, 'SZEKCIÓ CÍME', 'title', 'Mátrix termékrács'],
        ['EMPTY_BOX', /Üres Doboz/, null, null, null],
        ['REVIEWS', 'Értékelések', 'Értékelésblokk címe', 'title', 'Mátrix értékelés'],
        ['VIDEO', 'Videó', 'Videó felirata', 'caption', 'Mátrix videó'],
        ['DIVIDER', 'Elválasztó', null, null, null],
        ['PROMOTION', 'Promóciós sáv', 'Blokk címe', 'title', 'Mátrix promóció'],
        ['COUNTDOWN', 'Visszaszámláló', 'Blokk címe', 'title', 'Mátrix visszaszámláló'],
        ['FAQ', 'Gyakori kérdések', 'Blokk címe', 'title', 'Mátrix GYIK'],
        ['GALLERY', 'Galéria', 'Blokk címe', 'title', 'Mátrix galéria'],
        ['CAROUSEL', 'Lapozható képváltó', 'Blokk címe', 'title', 'Mátrix képváltó'],
        ['SOCIAL_LINKS', 'Közösségi hivatkozások', 'Blokk címe', 'title', 'Mátrix közösségi hivatkozások'],
        ['CATEGORY_GRID', 'Kategóriarács', 'Blokk címe', 'title', 'Mátrix kategóriarács'],
        ['NEWSLETTER', 'Hírlevél', 'Blokk címe', 'title', 'Mátrix hírlevél'],
        ['CONTACT', 'Kapcsolat', 'Blokk címe', 'title', 'Mátrix kapcsolat'],
      ];
      const expected = new Map();
      async function geometrySettings(block) {
        const id = await block.getAttribute('id');
        const details = inspector.locator(`[data-builder-design-for="${id}"] > details`).first();
        const summary = details.locator(':scope > summary');
        await summary.waitFor();
        if (await details.getAttribute('open') === null) await summary.click();
        return details;
      }
      for (const [index, [type, name, field, key, value]] of cases.entries()) {
        const block = blocks.and(page.locator(`[data-block-type=${type}]`));
        await controls(page).getByRole('button', { name }).click();
        await block.waitFor();
        // Select the original through the canvas before opening its own inspector.
        await block.press('Enter');
        const color = `#${(32 + index).toString(16)}4056`;
        await inspector.getByLabel('Háttérszín', { exact: true }).fill(color);
        await inspector.getByRole('button', { name: 'Jobb', exact: true }).click();
        const content = {};
        const styles = { backgroundColor: color, textAlign: 'right' };
        if (field) {
          await inspector.getByLabel(field, { exact: true }).fill(value);
          content[key] = value;
        }
        if (type === 'HERO') {
          await inspector.getByLabel('ALCÍM', { exact: true }).fill('Mátrix alcím');
          content.subtitle = 'Mátrix alcím';
        }
        if (type === 'TEXT') {
          await inspector.getByLabel('Betűtípus').selectOption('monospace');
          await inspector.getByLabel('Szövegszín').fill('#f0efee');
          await inspector.getByRole('button', { name: 'B', exact: true }).click();
          await inspector.getByRole('button', { name: 'I', exact: true }).click();
          Object.assign(styles, { fontFamily: 'monospace', textColor: '#f0efee', fontWeight: 'bold', fontStyle: 'italic' });
        }
        if (type === 'NAV') await inspector.locator('input[value="Főoldal"]').fill('Mátrix menü');
        if (type === 'PRODUCT_GRID') {
          await inspector.getByRole('checkbox', { name: product.name, exact: true }).check();
          content.productIds = [product.id];
        }
        if (type === 'LOGO' || type === 'IMAGE') {
          await inspector.getByLabel(type === 'LOGO' ? 'Logó feltöltése' : 'Kép feltöltése').setInputFiles(image);
          await block.getByRole('img').waitFor();
        }

        const geometry = await geometrySettings(block);
        await geometry.getByRole('spinbutton', { name: 'Szélesség (px)', exact: true }).fill('250');
        const grip = block.locator(':scope > [data-builder-resize-handle]');
        await grip.scrollIntoViewIfNeeded();
        const bounds = await grip.boundingBox();
        assert.ok(bounds);
        const x = bounds.x + bounds.width / 2;
        const y = bounds.y + bounds.height / 2;
        const before = await block.evaluate(node => node.offsetHeight);
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, y + 24, { steps: 4 });
        await page.mouse.up();
        const dimensions = await block.evaluate(node => ({ rendered: node.offsetHeight, height: node.style.height }));
        assert.ok(dimensions.rendered > before, `${type} height`);
        styles.height = dimensions.height;
        const placement = inspector.getByRole('checkbox', { name: 'Strukturált elrendezés', exact: true });
        assert.equal(await placement.isChecked(), true, `${type} starts in flow`);
        await placement.uncheck();
        await block.locator('xpath=self::*[contains(@style, "position: absolute")]').waitFor();
        await placement.check();
        await block.locator('xpath=self::*[contains(@style, "position: relative")]').waitFor();
        styles.height = await block.evaluate(node => node.style.height);
        styles.layoutMode = 'flow';
        styles.width = '250px';


        if (index) {
          await actions.getByRole('button', { name: 'Feljebb' }).click();
          assert.equal(await blocks.nth(index - 1).getAttribute('data-block-type'), type);
        }
        const originalId = await block.getAttribute('id');
        await actions.getByRole('button', { name: 'Duplikálás' }).click();
        assert.equal(await block.count(), 2);
        assert.notEqual(await block.last().getAttribute('id'), originalId);
        await actions.getByRole('button', { name: 'Törlés' }).click();
        assert.equal(await block.count(), 1);
        assert.equal(await block.getAttribute('id'), originalId);
        expected.set(type, { styles, content });
      }

      const box = blocks.and(page.locator('[data-block-type=EMPTY_BOX]'));
      const nestedCases = cases.filter(([type]) => type !== 'TEXT').concat(cases.filter(([type]) => type === 'TEXT'));
      for (const [type, name] of nestedCases) {
        await box.press('Enter');
        await actions.getByRole('button', { name: 'Blokk hozzáadása a dobozhoz' }).click();
        await controls(page).getByRole('button', { name }).click();
        const nested = box.locator(`[data-block-type=${type}][data-nested=true]`);
        await nested.waitFor();
        const placement = inspector.getByRole('checkbox', { name: 'Strukturált elrendezés', exact: true });
        assert.equal(await placement.isChecked(), true, `${type} starts in flow inside a box`);
        assert.equal(await nested.evaluate(node => getComputedStyle(node).position), 'relative');
      }
      await inspector.getByLabel('SZÖVEG TARTALMA').fill('Mátrix beágyazott blokk');
      await box.press('Enter');
      const boxGeometry = await geometrySettings(box);
      await boxGeometry.getByRole('spinbutton', { name: 'Magasság (px)', exact: true }).fill('');
      expected.get('EMPTY_BOX').styles.height = 'auto';
      await publish(page);

      const pages = await (await api.get(`/page/store/${shop.id}`)).json();
      const components = await (await api.get(`/component/page/${pages.find(record => record.isHome).id}`)).json();
      assert.equal(components.length, cases.length);
      const byBlockType = type => components.find(component => component.type === type).config;
      for (const [type, { content, styles }] of expected) {
        const persisted = byBlockType(type);
        for (const [key, value] of Object.entries(content)) assert.deepEqual(persisted.content[key], value, `${type} ${key}`);
        for (const [key, value] of Object.entries(styles)) assert.equal(persisted.styles[key], value, `${type} ${key}`);
      }
      assert.equal(byBlockType('NAV').content.links[0].text, 'Mátrix menü');
      const savedChildren = byBlockType('EMPTY_BOX').children;
      assert.deepEqual(savedChildren.map(child => child.type), nestedCases.map(([type]) => type));
      assert.ok(savedChildren.every(child => child.styles.layoutMode === 'flow'));
      assert.equal(savedChildren.find(child => child.type === 'TEXT').content.text, 'Mátrix beágyazott blokk');
      for (const type of ['IMAGE', 'LOGO']) assert.match(byBlockType(type).content.url, /^data:image\/png;base64,/);

      await page.reload();
      await canvas(page).getByText('Mátrix beágyazott blokk').waitFor();
      assert.equal(await blocks.count(), cases.length);
      for (const [type, { styles }] of expected) {
        const block = blocks.and(page.locator(`[data-block-type=${type}]`));
        assert.equal(await block.evaluate(element => element.style.height), styles.height);
      }
      const blockGeometry = (container, selector) => container.locator(selector).evaluateAll(nodes => nodes.map(node => {
        const area = node.parentElement.getBoundingClientRect();
        const rect = node.getBoundingClientRect();
        const css = getComputedStyle(node);
        return {
          x: Math.round(rect.left - area.left), y: Math.round(rect.top - area.top),
          width: Math.round(rect.width), height: Math.round(rect.height),
          margin: css.margin, padding: css.padding, align: css.textAlign,
        };
      }));
      const compareGeometry = (actual, expected, scope) => {
        assert.equal(actual.length, expected.length, scope);
        const mismatches = actual.flatMap((block, index) => {
          const prior = expected[index];
          return Object.entries(block).flatMap(([field, value]) => {
            const reference = prior[field];
            const matches = typeof value === 'number' ? Math.abs(value - reference) <= 1 : value === reference;
            return matches ? [] : [[index, field, value, reference]];
          });
        });
        if (mismatches.length && process.env.GITHUB_ACTIONS === 'true') {
          console.error(`::error title=Builder parity::${scope} ${JSON.stringify(mismatches.slice(0, 6))}`);
        }
        assert.deepEqual(mismatches, [], scope);
      };
      const settleLayout = async (container, selector) => {
        await container.locator(selector).getByText('Próba', { exact: true }).waitFor();
        await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        });
      };
      const compareBlocks = async width => {
        await page.setViewportSize({ width, height: 1000 });
        const nestedReview = canvas(page).locator('[data-block-type=REVIEWS][data-nested=true]');
        await nestedReview.press('Enter');
        await nestedReview.getByText('Nincs a szűrőknek megfelelő értékelés.', { exact: true }).waitFor();
        await canvas(page).locator('[data-block-type=NEWSLETTER][data-nested=true]')
          .getByText('Feliratkozás', { exact: true }).waitFor();
        await settleLayout(canvas(page), '[data-block-type=CATEGORY_GRID][data-nested=true]');
        const builderGeometry = await blockGeometry(canvas(page), '[data-block-type][data-nested=false]');
        const nestedBuilderGeometry = await blockGeometry(canvas(page), '[data-block-type][data-nested=true]');
        await go(page, `/shop/${shop.slug}`);
        for (const [type] of cases) await page.locator(`[data-storefront-block="${type}"]`).first().waitFor();
        const nestedPublicReview = page.locator('[data-storefront-block=EMPTY_BOX] [data-storefront-block=REVIEWS]');
        await nestedPublicReview.getByText('Nincs a szűrőknek megfelelő értékelés.', { exact: true }).waitFor();
        await page.locator('[data-storefront-block=EMPTY_BOX] [data-storefront-block=NEWSLETTER]')
          .getByText('Feliratkozás', { exact: true }).waitFor();
        await settleLayout(page.locator('main'), '[data-storefront-block=EMPTY_BOX] [data-storefront-block=CATEGORY_GRID]');
        const publicGeometry = await blockGeometry(page.locator('main'), ':scope > div > [data-storefront-block]');
        const nestedPublicGeometry = await blockGeometry(page.locator('main'), '[data-storefront-block=EMPTY_BOX] [data-storefront-block]');
        compareGeometry(nestedPublicGeometry, nestedBuilderGeometry, `Nested blocks at ${width}px`);
        compareGeometry(publicGeometry, builderGeometry, `Root blocks at ${width}px`);
      };
      await compareBlocks(1440);
      for (const text of ['Mátrix főcím', 'Mátrix alcím', 'Mátrix szöveg', 'Mátrix gomb',
        'Mátrix menü', 'Mátrix termékrács', 'Mátrix próbatermék', 'Mátrix beágyazott blokk']) {
        await page.getByText(text, { exact: true }).waitFor();
      }
      await page.getByRole('img', { name: 'Mátrix kép', exact: true }).waitFor();
      assert.equal(await page.locator('main img[src^="data:image/png"]').count(), 2);
      const publicStyles = await page.locator('main [data-storefront-block]').evaluateAll(nodes => nodes.map(node => ({
        color: node.style.backgroundColor, height: node.style.height,
      })));
      for (const [index, [type]] of cases.entries()) {
        assert.ok(publicStyles.some(style => style.color === `rgb(${32 + index}, 64, 86)` &&
          style.height === expected.get(type).styles.height), `${type} public dimensions and color`);
      }
      for (const width of [360, 390, 768, 1024, 1920]) {
        await go(page, builderPath(shop));
        await canvas(page).getByText('Mátrix beágyazott blokk').waitFor();
        await compareBlocks(width);
      }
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
      const original = canvas(page).locator('[data-block-type=TEXT]');
      const originalId = await original.getAttribute('id');
      await original.focus();
      await page.keyboard.press('Control+c');
      await tabs.getByRole('button', { name: homeName, exact: true }).click();
      await canvas(page).getByRole('heading', { name: /üres|Építse fel/ }).waitFor();
      await page.keyboard.press('Control+v');
      const copy = canvas(page).locator('[data-block-type=TEXT]');
      await copy.getByText('Publikált aloldali szöveg', { exact: true }).waitFor();
      assert.notEqual(await copy.getAttribute('id'), originalId);
      await panel(page).getByLabel('SZÖVEG TARTALMA').fill('Főoldali másolat');
      await copy.focus();
      await page.keyboard.press('Control+s');
      await page.getByRole('status').filter({ hasText: 'sikeresen mentve' }).waitFor();
      await controls(page).getByRole('button', { name: /Menü Linkek/ }).click();
      const firstLink = panel(page).locator('input[value="Főoldal"]');
      await firstLink.fill('Elfogadási menühivatkozás');
      await canvas(page).getByText('Elfogadási menühivatkozás', { exact: true }).waitFor();
      await page.getByRole('button', { name: /Navigáció/ }).first().click();
      await controls(page).getByRole('button', { name: /Elfogadási menühivatkozás/ }).click();
      await controls(page).getByRole('button', { name: /Elfogadási aloldal/ }).click();
      await publish(page);
      await go(page, `/shop/${shop.slug}`);
      await page.getByText('Főoldali másolat', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Elfogadási menühivatkozás', exact: true }).click();
      await page.getByText('Publikált aloldali szöveg', { exact: true }).waitFor();
      await page.waitForFunction(() => {
        const container = document.querySelector('main')?.parentElement;
        return container && getComputedStyle(container).backgroundColor === 'rgb(36, 65, 92)';
      });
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
