const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { launchBrowser, reportBrowserFailure } = require('./browser-engine.cjs');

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
    let reviewPosted = false;
    const checkoutAttempts = [];
    const productId = '93eaaf9a-b209-4d63-91d1-54a9c5e66160';
    const reviews = [{ id: 'existing-review', productId, productName: 'Próba termék', authorName: 'Próba Anna',
      rating: 5, title: 'Eredeti vélemény', isVerifiedPurchase: true }];
    const cors = {
      'access-control-allow-origin': web.origin,
      'access-control-allow-methods': 'GET, POST, PUT, PATCH, OPTIONS',
      'access-control-allow-headers': 'authorization, content-type, x-builder-revision',
    };
    const token = (role, sub = 'fixture-owner') => `fixture.${Buffer.from(JSON.stringify({ role, sub })).toString('base64url')}.fixture`;
    await context.addInitScript(value => {
      if (!localStorage.getItem('token')) localStorage.setItem('token', value);
    }, token('store_owner'));
    const mediaOrigin = 'https://video.example.test';
    const videoFixture = await readFile(join(__dirname, 'fixtures', 'builder-video.webm'));
    await context.route(url => url.origin !== web.origin, async route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin === mediaOrigin) {
        const headers = { 'access-control-allow-origin': web.origin };
        if (url.pathname === '/demo.webm') return route.fulfill({ contentType: 'video/webm', headers, body: videoFixture });
        if (url.pathname === '/cover.png') return route.fulfill({
          contentType: 'image/png', headers, body: Buffer.from(pngFixtures[2].split(',')[1], 'base64'),
        });
        if (url.pathname === '/subtitles.vtt') return route.fulfill({
          contentType: 'text/vtt', headers, body: 'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nSzintetikus videó\n',
        });
      }
      if (url.origin !== api.origin) return route.abort();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      let json;
      if (url.pathname === '/component/store/builder-fixture/builder-revision') json = { revision: String(revision), actorId: 'fixture-owner' };
      else if (['/store/builder-fixture', '/store/by-slug/builder-fixture'].includes(url.pathname)) json = store;
      else if (url.pathname === '/page/store/builder-fixture') json = [home];
      else if (url.pathname === '/store/my-stores') json = [];
      else if (url.pathname === '/categories/store/builder-fixture') json = [{ id: 'fixture-category', name: 'Próba kategória' }];
      else if (url.pathname === '/store/builder-fixture/category/fixture-category/products') json = {
        items: [{ id: productId, name: 'Kategória próba termék', price: 2500 }], total: 1,
      };
      else if (url.pathname === '/user/purchased-stores') json = [store];
      else if (url.pathname === '/user/preferences' && req.method() === 'PATCH') {
        assert.equal(req.postDataJSON().preferences.store_opt_outs[store.id], false);
        json = req.postDataJSON().preferences;
      }
      else if (url.pathname === '/store/builder-fixture/contact' && req.method() === 'POST') {
        assert.equal(req.postDataJSON().message, 'Szintetikus kapcsolatfelvétel');
        json = { sent: true };
      }
      else if (url.pathname === '/notifications/store/builder-fixture/marketing-status') json = {
        canSend: true, cooldownDays: 7, remainingDays: 0, totalCustomersCount: 2, eligibleCustomersCount: 1,
      };
      else if (url.pathname === '/notifications/store/builder-fixture/marketing' && req.method() === 'POST') json = { success: true, count: 1 };
      else if (url.pathname === '/user/fixture-next') json = { fullName: 'Próba Béla', email: 'bela@example.test' };
      else if (url.pathname === '/product/store/builder-fixture/builder-options') json = {
        items: [{ id: productId, name: 'Próba termék' }], total: 1,
      };
      else if (url.pathname === '/user/fixture-owner') json = {
        fullName: 'Próba Anna', email: 'anna@example.test', phone: '+3612345678', zip: '0123', city: 'Pécs', address: 'Próba utca 5',
      };
      else if (url.pathname === '/reviews/public/store/builder-fixture/summary') json = {
        count: reviews.length, average: 5, distribution: [0, 0, 0, 0, reviews.length],
      };
      else if (url.pathname === '/reviews/store/builder-fixture/eligible-products') json = [{
        id: productId, name: 'Próba termék', reviewId: reviewPosted ? 'new-review' : null,
        rating: reviewPosted ? reviews[0].rating : null, title: reviewPosted ? reviews[0].title : null, comment: null,
      }];
      else if (url.pathname === '/reviews/public/store/builder-fixture/products') json = [{ id: productId, name: 'Próba termék' }];
      else if (url.pathname === '/reviews/public/store/builder-fixture') {
        const items = reviews.filter(review => !url.searchParams.get('rating') || String(review.rating) === url.searchParams.get('rating'));
        json = { items, total: items.length };
      } else if (url.pathname === '/reviews/store/builder-fixture/product/' + productId && req.method() === 'POST') {
        assert.match(req.headers().authorization, /^Bearer fixture\./);
        assert.equal(req.postDataJSON().rating, 5);
        reviews.unshift({ id: 'new-review', productId, productName: 'Próba termék', authorName: 'Próba vásárló', ...req.postDataJSON() });
        reviewPosted = true;
        json = reviews[0];
      }
      else if (url.pathname === '/reviews/new-review' && req.method() === 'PATCH') {
        Object.assign(reviews[0], req.postDataJSON());
        json = reviews[0];
      } else if (url.pathname === '/reviews/new-review' && req.method() === 'DELETE') {
        reviews.shift();
        reviewPosted = false;
        json = { success: true };
      }
      else if (url.pathname === '/order' && req.method() === 'POST') {
        checkoutAttempts.push(req.postDataJSON());
        if (checkoutAttempts.length === 1) return route.abort();
        return route.fulfill({ status: 503, headers: cors, json: { message: 'Ideiglenesen nem elérhető.' } });
      }
      else if (url.pathname === '/order/order-fixture') json = {
        id: 'order-fixture', store, items: [], status: 'DELIVERED', total: 2500, created_at: '2026-01-01',
      };
      else if (url.pathname === '/component/page/page-fixture') json = rows;
      else if (url.pathname === '/store/builder-fixture/catalog-cards') {
        json = req.postDataJSON().ids.includes(productId) ? [
          { id: productId, name: 'Fekvő termékkép', price: 2500, imageUrl: pngFixtures[0], createdAt: '2026-01-01T00:00:00Z' },
        ] : [];
      }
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

    await text.click();
    await page.keyboard.press('Control+d');
    await text.nth(1).waitFor();
    await page.keyboard.press('Control+z');
    await text.nth(1).waitFor({ state: 'detached' });
    await page.keyboard.press('Control+Shift+z');
    await text.nth(1).waitFor();
    await text.nth(1).click();
    await page.keyboard.press('Control+x');
    await text.nth(1).waitFor({ state: 'detached' });
    await page.keyboard.press('Control+v');
    await text.nth(1).waitFor();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Delete');
    assert.equal(await text.count(), 2);
    await page.keyboard.press('Control+z');
    await text.nth(1).waitFor({ state: 'detached' });
    await text.click();
    await page.keyboard.press('Control+c');
    await page.keyboard.press('Control+v');
    await text.nth(1).waitFor();
    await page.keyboard.press('Control+z');
    await text.nth(1).waitFor({ state: 'detached' });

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

    const smallImageWidth = await small.getByRole('img').evaluate(image => image.getBoundingClientRect().width);
    assert.ok(smallImageWidth <= 49, 'A small original is not upscaled in contain mode');
    await images.first().press('Enter');
    await page.getByLabel('Képillesztés', { exact: true }).selectOption('cover');
    await page.getByLabel('Kivágás pozíciója', { exact: true }).selectOption('left');
    assert.equal(await images.first().getByRole('img').evaluate(image => getComputedStyle(image).objectFit), 'cover');

    const placement = page.getByRole('checkbox', { name: 'Strukturált elrendezés' });
    await text.press('Enter');
    await placement.uncheck();
    assert.equal(await text.evaluate(node => getComputedStyle(node).position), 'absolute');
    await text.scrollIntoViewIfNeeded();
    const textGrip = await text.locator('[data-builder-resize-handle]').boundingBox();
    await page.mouse.move(textGrip.x + 5, textGrip.y + 5);
    await page.mouse.down();
    await page.mouse.move(textGrip.x - 150, textGrip.y + 5, { steps: 6 });
    await page.mouse.up();
    const previousPosition = await text.evaluate(node => ({ left: node.offsetLeft, top: node.offsetTop }));
    // Drop a short distance inside the same visible area; dragTo can scroll distant targets out of view.
    const source = await text.boundingBox();
    assert.ok(source);
    await page.mouse.move(source.x + 25, source.y + 25);
    await page.mouse.down();
    await page.mouse.move(source.x + 105, source.y + 25, { steps: 10 });
    await page.mouse.move(source.x + 106, source.y + 25);
    await page.mouse.up();
    const movedTextId = await text.getAttribute('id');
    await page.waitForFunction(({ id, left }) => document.getElementById(id)?.offsetLeft > left,
      { id: movedTextId, left: previousPosition.left });
    const movedPosition = await text.evaluate(node => ({ left: node.offsetLeft, top: node.offsetTop }));
    assert.ok(movedPosition.left > previousPosition.left,
      `Free positioning responds to a mouse drag: ${JSON.stringify({ previousPosition, movedPosition, source })}`);
    await page.getByRole('spinbutton', { name: 'X (px)' }).fill('67');
    await page.waitForFunction(id => document.getElementById(id)?.offsetLeft === 67, movedTextId);
    await page.getByRole('button', { name: 'Háttérbe', exact: true }).click();
    await page.waitForFunction(id => getComputedStyle(document.getElementById(id)).zIndex === '-1', movedTextId);
    await page.getByRole('button', { name: 'Előtérbe', exact: true }).click();
    await page.waitForFunction(id => getComputedStyle(document.getElementById(id)).zIndex === '1', movedTextId);

    await page.getByLabel('Réteg neve', { exact: true }).fill('Rögzített bemutatkozás');
    await page.getByRole('checkbox', { name: 'Pozíció zárolása' }).check();
    assert.equal(await placement.isDisabled(), true);
    assert.equal(await text.getAttribute('draggable'), 'false');
    await page.getByRole('checkbox', { name: 'Méret zárolása' }).check();
    assert.equal(await text.locator('[data-builder-resize-handle]').count(), 0);
    await page.getByRole('checkbox', { name: 'Réteg elrejtése' }).check();
    await text.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Rétegek', exact: true }).click();
    await page.getByRole('button', { name: /Rögzített bemutatkozás · rejtett/ }).click();
    await page.getByRole('checkbox', { name: 'Réteg elrejtése' }).uncheck();
    await text.waitFor();
    await page.getByRole('checkbox', { name: 'Méret zárolása' }).uncheck();
    await page.getByRole('checkbox', { name: 'Pozíció zárolása' }).uncheck();

    const device = page.getByLabel('Eszköz előnézete', { exact: true });
    await device.selectOption('mobile');
    await page.getByRole('spinbutton', { name: 'Eszköz X koordinátája' }).fill('24');
    await page.getByRole('spinbutton', { name: 'Eszköz szélessége' }).fill('180');
    await page.getByRole('combobox', { name: 'Eszköz igazítása' }).selectOption('left');
    await page.waitForFunction(id => {
      const node = document.getElementById(id);
      return node?.offsetLeft === 24 && node.offsetWidth === 180 && getComputedStyle(node).textAlign === 'left';
    }, movedTextId);
    await device.selectOption('tablet');
    await page.getByLabel('Eszköz láthatósága', { exact: true }).selectOption('true');
    await text.waitFor({ state: 'hidden' });
    await device.selectOption('desktop');
    await text.waitFor();
    assert.match(await text.evaluate(node => node.style.left), /^min\(67px,/);

    await page.getByRole('button', { name: 'MENTÉS ADATBÁZISBA' }).click();
    await page.getByRole('status').filter({ hasText: 'sikeresen mentve' }).waitFor();
    assert.deepEqual(rows.map(row => row.type), ['IMAGE', 'TEXT', 'IMAGE', 'IMAGE']);
    const free = rows.find(row => row.type === 'TEXT').config.styles;
    assert.equal(free.layoutMode, 'free');
    assert.equal(free.zIndex, 1);
    assert.deepEqual(free.responsive, { mobile: { left: '24px', width: '180px', textAlign: 'left' }, tablet: { hidden: true } });
    await page.reload();
    await text.waitFor();
    assert.deepEqual(await order(), ['IMAGE', 'TEXT', 'IMAGE', 'IMAGE']);
    assert.equal(await text.evaluate(node => getComputedStyle(node).zIndex), '1');
    await shop();
    const publicText = page.locator('[data-storefront-block=TEXT]');
    await publicText.waitFor();
    assert.deepEqual(await publicText.evaluate(node => {
      const css = getComputedStyle(node);
      return [css.top, css.zIndex, css.position];
    }), [free.top, '1', 'absolute']);
    await page.setViewportSize({ width: 390, height: 900 });
    await page.waitForFunction(() => {
      const node = document.querySelector('[data-storefront-block="TEXT"]');
      return node?.offsetLeft === 24 && node.offsetWidth === 180 && getComputedStyle(node).textAlign === 'left';
    });
    await page.setViewportSize({ width: 820, height: 900 });
    await publicText.waitFor({ state: 'hidden' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await publicText.waitFor();
    assert.equal(await publicText.evaluate(node => node.offsetLeft), 67);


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
          assert.equal(geometry.fit, caption === 'Fekvő kép' ? 'cover' : 'contain');
          assert.ok(geometry.left >= geometry.parent.left && geometry.right <= geometry.parent.right + 1 &&
            geometry.top >= geometry.parent.top && geometry.bottom <= geometry.parent.bottom + 1,
          `${caption} stays in its block at ${width}px`);
        }
        const horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert.ok(horizontalOverflow <= 1, `Unexpected page overflow at ${width}px`);
      }
    }
    const adminLink = page.getByRole('link', { name: 'Vissza az adminfelületre' });
    const checkAdminLink = async () => {
      if (await page.getByRole('button', { name: 'Menü', exact: true }).isVisible()) {
        await page.getByRole('button', { name: 'Menü', exact: true }).click();
      }
      await adminLink.waitFor();
      assert.equal(await adminLink.getAttribute('href'), '/admin');
    };
    await page.goto(new URL('/stores', web).href);
    await page.getByRole('heading', { name: /Üdv/ }).waitFor();
    await page.getByRole('button', { name: 'Menü', exact: true }).click();
    assert.equal(await adminLink.count(), 0, 'Store owners do not get the platform-admin link');
    await page.evaluate(value => localStorage.setItem('token', value), token('ADMIN'));
    await page.reload();
    await checkAdminLink();
    await editor();
    await checkAdminLink();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(new URL('/stores', web).href);
    await checkAdminLink();

    await page.goto(new URL('/customer/orders/order-fixture', web).href);
    const orderedStore = page.getByRole('link', { name: store.name });
    await orderedStore.waitFor();
    assert.equal(await orderedStore.getAttribute('href'), '/shop/builder-fixture');
    await editor();
    await text.waitFor();
    await page.getByRole('button', { name: 'Blokkok', exact: false }).click();
    const palette = page.getByRole('complementary', { name: 'Komponenskatalógus és oldalkapcsolatok' });
    await palette.getByRole('button', { name: 'Értékelések', exact: true }).click();
    const reviewBlock = canvas.locator('[data-block-type=REVIEWS]');
    await reviewBlock.press('Enter');
    await page.getByLabel('Értékelésblokk címe').fill('Bolt véleményei');
    const configuredProduct = page.getByRole('checkbox', { name: 'Próba termék', exact: true });
    const scopedReviews = page.waitForRequest(request => new URL(request.url()).searchParams.get('products') === productId);
    await configuredProduct.check();
    await scopedReviews;
    assert.equal(await configuredProduct.isChecked(), true);
    await page.getByText('Értékelések megjelenítése', { exact: true }).click();
    await page.getByLabel('Értékelések elrendezése', { exact: true }).selectOption('horizontal');
    await page.getByLabel('Értékelések száma oldalanként').fill('1');
    await page.getByRole('checkbox', { name: '5 csillag', exact: true }).check();
    await page.getByRole('checkbox', { name: 'Átlag', exact: true }).check();
    await page.getByRole('checkbox', { name: 'Nyilvános név', exact: true }).uncheck();
    await page.getByText('Tipográfia', { exact: true }).click();
    await page.getByLabel('Betűméret', { exact: true }).fill('19');
    await page.getByLabel('Sormagasság', { exact: true }).fill('28');
    await page.getByText('Háttér, keret és hatások', { exact: true }).click();
    await page.getByLabel('Lekerekítés', { exact: true }).fill('13');
    await page.getByLabel('Keretvastagság', { exact: true }).fill('2');
    await page.getByLabel('Árnyék', { exact: true }).selectOption('small');
    await page.getByText('Méretek és térközök', { exact: true }).click();
    await page.getByLabel('Felső belső térköz', { exact: true }).fill('14');
    await page.getByLabel('Maximum szélesség', { exact: true }).fill('300');
    const readDesign = block => block.evaluate(node => {
      const surface = getComputedStyle(node);
      const title = getComputedStyle(node.querySelector('h2, p'));
      return [surface.maxWidth, surface.paddingTop, surface.borderRadius, surface.borderTopWidth, title.fontSize, title.lineHeight];
    });
    const reviewId = await reviewBlock.getAttribute('id');
    await page.waitForFunction(id => {
      const node = document.getElementById(id);
      return node?.style.maxWidth.includes('300px') && getComputedStyle(node).maxWidth === node.style.maxWidth;
    }, reviewId);
    const design = await readDesign(reviewBlock);
    assert.deepEqual(design.slice(1), ['14px', '13px', '2px', '19px', '28px']);

    await page.getByRole('button', { name: 'Blokkok', exact: false }).click();
    await palette.getByRole('button', { name: 'Videó', exact: true }).click();
    await canvas.locator('[data-block-type=VIDEO]').press('Enter');
    await page.getByLabel('Közvetlen HTTPS-videó URL (MP4, WebM vagy Ogg)').fill('https://video.example.test/demo.webm');
    await page.getByLabel('Videó felirata').fill('Próba videó');
    await page.getByLabel('Videó borítóképének HTTPS-címe').fill(mediaOrigin + '/cover.png');
    await page.getByLabel('Magyar WebVTT-felirat HTTPS-címe').fill(mediaOrigin + '/subtitles.vtt');
    await page.getByText('Videó előnézete', { exact: true }).click();
    const videoPreview = page.locator('details[open] video');
    const playVideo = async player => {
      await player.evaluate(async video => {
        video.muted = true;
        await video.play();
      });
      await page.waitForFunction(() => Array.from(document.querySelectorAll('video')).some(video => video.currentTime > .1));
      assert.equal(await player.evaluate(video => video.videoWidth), 64);
      await player.evaluate(video => video.pause());
    };
    await playVideo(videoPreview);
    await page.getByRole('button', { name: 'MENTÉS ADATBÁZISBA' }).click();
    await page.getByRole('status').filter({ hasText: 'sikeresen mentve' }).waitFor();
    await shop();
    await page.getByRole('heading', { name: 'Bolt véleményei', exact: true }).waitFor();
    const publicReviews = page.locator('[data-storefront-block="REVIEWS"]');
    await publicReviews.getByText('Átlag: 5 / 5', { exact: true }).waitFor();
    assert.deepEqual(await readDesign(publicReviews), design);
    assert.equal(await publicReviews.getByText('Próba Anna', { exact: true }).count(), 0);
    const storefrontVideo = page.locator('video');
    assert.equal(await storefrontVideo.getAttribute('src'), mediaOrigin + '/demo.webm');
    assert.equal(await storefrontVideo.getAttribute('poster'), mediaOrigin + '/cover.png');
    assert.equal(await storefrontVideo.locator('track').getAttribute('src'), mediaOrigin + '/subtitles.vtt');
    await playVideo(storefrontVideo);
    const caption = await storefrontVideo.evaluate(async video => {
      const track = video.querySelector('track');
      const loaded = new Promise((resolve, reject) => {
        track.addEventListener('load', resolve, { once: true });
        track.addEventListener('error', reject, { once: true });
      });
      track.track.mode = 'showing';
      if (track.readyState !== 2) await loaded;
      return track.track.cues[0]?.text;
    });
    assert.equal(caption, 'Szintetikus videó');
    await page.getByRole('link', { name: 'Értékelések', exact: true }).click();
    await page.getByText('Eredeti vélemény', { exact: true }).waitFor();
    await page.getByText('Átlag: 5 / 5 · 1 értékelés', { exact: true }).waitFor();
    const sortedReviews = page.waitForRequest(request => new URL(request.url()).searchParams.get('sort') === 'lowest');
    await page.getByLabel('Rendezés', { exact: true }).selectOption('lowest');
    await sortedReviews;
    await page.getByLabel('Csillagok', { exact: true }).selectOption('1');
    await page.getByText('Nincs a szűrőknek megfelelő értékelés.').waitFor();
    await page.getByLabel('Csillagok', { exact: true }).selectOption('5');
    await page.getByLabel('Termék', { exact: true }).selectOption(productId);
    await page.getByRole('option', { name: 'Próba termék' }).last().waitFor({ state: 'attached' });
    await page.getByLabel('Értékelhető termék', { exact: true }).selectOption(productId);
    await page.getByLabel('Cím', { exact: true }).fill('Új szintetikus értékelés');
    await page.getByRole('button', { name: 'Értékelés elküldése' }).click();
    await page.getByText('Új szintetikus értékelés', { exact: true }).waitFor();
    assert.equal(reviewPosted, true);
    const ownProduct = page.getByLabel('Értékelhető termék', { exact: true });
    await ownProduct.selectOption(productId);
    await page.getByLabel('Cím', { exact: true }).fill('Javított szintetikus értékelés');
    await page.getByRole('button', { name: 'Módosítás mentése' }).click();
    await page.getByText('Javított szintetikus értékelés', { exact: true }).waitFor();
    await ownProduct.selectOption(productId);
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Saját értékelés törlése' }).click();
    await page.getByText('Az értékelésedet töröltük.', { exact: true }).waitFor();
    assert.equal(reviewPosted, false);

    await page.evaluate(id => localStorage.setItem('cart_builder-fixture', JSON.stringify([
      { product: { id, name: 'Próba termék', price: 2500 }, quantity: 1 },
    ])), productId);
    await page.goto(new URL('/shop/builder-fixture/checkout', web).href);
    const recipient = page.getByRole('textbox', { name: 'Név', exact: true });
    await recipient.waitFor();
    await page.waitForFunction(() => document.querySelector('input[name=name]')?.value === 'Próba Anna');
    await recipient.fill('Másik név');
    assert.equal(await recipient.inputValue(), 'Másik név');
    assert.equal(await page.getByRole('textbox', { name: 'Irányítószám', exact: true }).inputValue(), '0123');
    await page.getByRole('button', { name: 'Utánvét', exact: true }).click();
    const checkout = page.getByRole('button', { name: /^Fizetés •/ });
    await checkout.click();
    await page.getByText('Megszakadt a kapcsolat. Próbáld újra ugyanazokkal az adatokkal.').waitFor();
    assert.equal(await recipient.inputValue(), 'Másik név');
    await checkout.click();
    await page.getByRole('alert').filter({ hasText: /rendelés|elérhető/ }).waitFor();
    assert.equal(await recipient.inputValue(), 'Másik név');
    assert.equal(await page.locator('input[name=email]').inputValue(), 'anna@example.test');
    assert.equal(checkoutAttempts.length, 2);
    assert.deepEqual(checkoutAttempts[0], checkoutAttempts[1]);
    const otherTab = await context.newPage();
    await otherTab.goto(web.href);
    await otherTab.evaluate(value => localStorage.setItem('token', value), token('user', 'fixture-next'));
    await page.waitForFunction(() => document.querySelector('input[name=name]')?.value === 'Próba Béla');
    assert.equal(await page.getByRole('textbox', { name: 'Irányítószám', exact: true }).inputValue(), '');
    assert.equal(await page.locator('input[name=email]').inputValue(), 'bela@example.test');
    await otherTab.evaluate(value => localStorage.setItem('token', value), token('ADMIN'));
    await otherTab.close();
    await page.goto(new URL('/stores/builder-fixture/marketing', web).href);
    await page.getByText('Jogosult címzettek:', { exact: false }).waitFor();
    await page.locator('textarea').fill('Szintetikus üzenet a próba címzettnek.');
    await page.getByRole('button', { name: /Értesítés Kiküldése/ }).click();
    await page.getByRole('status').filter({ hasText: '1 vásárlód' }).waitFor();
    await editor();
    await text.waitFor();
    for (const [label, type] of [
      ['Elválasztó', 'DIVIDER'], ['Promóciós sáv', 'PROMOTION'], ['Visszaszámláló', 'COUNTDOWN'],
      ['Gyakori kérdések', 'FAQ'], ['Galéria', 'GALLERY'], ['Lapozható képváltó', 'CAROUSEL'], ['Közösségi hivatkozások', 'SOCIAL_LINKS'],
      ['Kategóriarács', 'CATEGORY_GRID'], ['Hírlevél', 'NEWSLETTER'], ['Kapcsolat', 'CONTACT'],
    ]) {
      await page.getByRole('button', { name: /Blokkok/ }).click();
      await palette.getByRole('button', { name: label, exact: true }).click();
      await canvas.locator(`[data-block-type="${type}"]`).press('Enter');
      if (type === 'PROMOTION') {
        await page.getByLabel('Promóció szövege', { exact: true }).fill('Próbaajánlat szövege');
        await page.getByLabel('Ajánlat HTTPS-linkje', { exact: true }).fill('https://example.test/offer');
      }
      if (type === 'COUNTDOWN') await page.getByLabel('Határidő (helyi idő)', { exact: true }).fill('2098-01-01T12:00');
      if (['GALLERY', 'CAROUSEL', 'FAQ', 'SOCIAL_LINKS'].includes(type)) {
        const fixture = type === 'FAQ' ? 'Meddig tart? | A készlet erejéig.'
          : type === 'SOCIAL_LINKS' ? 'https://example.test/social | Közösségi oldal'
          : `${pngFixtures[2]} | Első galériakép\n${pngFixtures[2]} | Második galériakép`;
        await page.getByLabel(/^Listaelemek soronként/).fill(fixture);
      }
    }
    await page.getByRole('button', { name: 'MENTÉS ADATBÁZISBA' }).click();
    await page.getByRole('status').filter({ hasText: 'sikeresen mentve' }).waitFor();
    await shop();
    const publicBlock = type => page.locator(`[data-storefront-block="${type}"]`);
    await publicBlock('DIVIDER').locator('hr').waitFor();
    if (process.env.AXE_SCRIPT) {
      await page.addScriptTag({ path: process.env.AXE_SCRIPT });
      const violations = await page.evaluate(async () => {
        const blocks = Array.from(document.querySelectorAll('main [data-storefront-block]')).map((node, i) => {
          node.dataset.a11yFixture = String(i);
          return `[data-a11y-fixture="${i}"]`;
        });
        const result = await axe.run({ include: blocks }, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
        return result.violations.map(rule => rule.id);
      });
      assert.deepEqual(violations, [], 'Accessibility checks for the published component set');
    }
    assert.equal(await publicBlock('PROMOTION').getByRole('link', { name: 'Ajánlat megnyitása' }).getAttribute('href'), 'https://example.test/offer');
    await publicBlock('COUNTDOWN').getByRole('timer').waitFor();
    await publicBlock('FAQ').getByText('Meddig tart?', { exact: true }).click();
    await publicBlock('FAQ').getByText('A készlet erejéig.', { exact: true }).waitFor();
    await publicBlock('GALLERY').getByRole('img', { name: 'Második galériakép' }).waitFor();
    await publicBlock('CAROUSEL').getByRole('button', { name: 'Következő kép' }).click();
    await publicBlock('CAROUSEL').getByRole('img', { name: 'Második galériakép' }).waitFor();
    assert.equal(await publicBlock('SOCIAL_LINKS').getByRole('link', { name: 'Közösségi oldal' }).getAttribute('href'), 'https://example.test/social');
    await publicBlock('NEWSLETTER').getByRole('button', { name: 'Feliratkozás', exact: true }).click();
    await publicBlock('NEWSLETTER').getByText('A bolti feliratkozást mentettük.', { exact: true }).waitFor();
    const contact = publicBlock('CONTACT');
    await contact.getByLabel('Név', { exact: true }).fill('Próba Anna');
    await contact.getByLabel('E-mail', { exact: true }).fill('fixture@example.test');
    await contact.getByLabel('Üzenet', { exact: true }).fill('Szintetikus kapcsolatfelvétel');
    await contact.getByRole('button', { name: 'Üzenet küldése' }).click();
    await contact.getByText('Az üzenetet elküldtük.', { exact: true }).waitFor();
    await publicBlock('CATEGORY_GRID').getByRole('link', { name: 'Próba kategória' }).click();
    await page.getByRole('heading', { name: 'Próba kategória' }).waitFor();
    await page.getByRole('link', { name: /Kategória próba termék/ }).waitFor();


    const nestedLayer = (id, label, zIndex) => ({
      id, type: 'TEXT', content: { text: label },
      styles: { layoutMode: 'free', left: '28px', top: '26px', width: '110px', height: '65px', zIndex, layerName: label },
    });
    rows = [{
      id: 'layer-box', type: 'EMPTY_BOX', config: { styles: { width: '230px', height: '200px' }, children: [
        nestedLayer('lower-layer', 'Hátsó próbaréteg', 1),
        nestedLayer('upper-layer', 'Elülső próbaréteg', 2),
        { id: 'nested-media', type: 'IMAGE', content: { url: pngFixtures[1], caption: 'Beágyazott kép', intrinsicWidth: 600, intrinsicHeight: 2400 },
          styles: { layoutMode: 'flow', width: '170px', height: '150px', imageFit: 'contain' } },
      ] },
    }, {
      id: 'media-products', type: 'PRODUCT_GRID', config: { styles: { width: '230px' },
        content: { title: 'Termékképes rács', productIds: [productId] } },
    }];
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const [view, selector] of [[editor, '[data-block-type=EMPTY_BOX]'], [shop, '[data-storefront-block=EMPTY_BOX]']]) {
        await view();
        const box = page.locator(selector);
        await box.scrollIntoViewIfNeeded();
        const topLayer = await box.evaluate(node => {
          const base = node.getBoundingClientRect();
          return document.elementsFromPoint(base.x + 65, base.y + 52)
            .find(element => element.matches('[data-block-type=TEXT], [data-storefront-block=TEXT]'))?.textContent;
        });
        assert.equal(topLayer, 'Elülső próbaréteg');
        if (view === editor) {
          await page.getByRole('button', { name: 'Rétegek', exact: true }).click();
          await page.getByRole('button', { name: 'Hátsó próbaréteg', exact: true }).click();
          assert.equal(await page.getByLabel('SZÖVEG TARTALMA').inputValue(), 'Hátsó próbaréteg');
        }
        const image = box.getByRole('img', { name: 'Beágyazott kép', exact: true });
        await image.evaluate(img => img.decode());
        const natural = await image.evaluate(img => [img.naturalWidth, img.naturalHeight, getComputedStyle(img).objectFit]);
        assert.deepEqual(natural, [600, 2400, 'contain']);
        const productImage = page.getByRole('img', { name: 'Fekvő termékkép', exact: true });
        await productImage.scrollIntoViewIfNeeded();
        await productImage.evaluate(img => img.decode());
        const thumbnail = await productImage.evaluate(img => {
          const image = img.getBoundingClientRect();
          const card = img.parentElement.getBoundingClientRect();
          return [img.naturalWidth, img.naturalHeight, getComputedStyle(img).objectFit,
            image.width <= card.width && image.height <= card.height];
        });
        assert.deepEqual(thumbnail, [2400, 600, 'cover', true]);
      }
    }

    const freeText = (id, left, top, styles = {}) => ({
      id, type: 'TEXT', config: { content: { text: id },
        styles: { layoutMode: 'free', left: `${left}px`, top: `${top}px`, width: '130px', height: '100px', ...styles } },
    });
    rows = [freeText('group-a', 20, 45), freeText('group-b', 195, 205),
      freeText('group-locked', 350, 45, { positionLocked: true })];
    await page.setViewportSize({ width: 1440, height: 1000 });
    await editor();
    const first = canvas.locator('#group-a');
    const second = canvas.locator('#group-b');
    const group = canvas.locator('[data-builder-group-selected]');
    const position = locator => locator.evaluate(node => ({ left: node.offsetLeft, top: node.offsetTop }));
    await first.click({ position: { x: 25, y: 25 } });
    await second.press('Shift+Enter');
    await page.getByText('2 blokk kijelölve', { exact: true }).waitFor();
    await canvas.locator('#group-locked').click({ modifiers: ['Shift'] });
    assert.equal(await group.count(), 2);
    assert.deepEqual(await position(first), { left: 20, top: 45 });
    const origin = await first.boundingBox();
    assert.ok(origin);
    await page.mouse.move(origin.x + 25, origin.y + 25);
    await page.mouse.down();
    await page.mouse.move(origin.x + 91, origin.y + 55, { steps: 10 });
    await page.mouse.move(origin.x + 92, origin.y + 55);
    await page.mouse.up();
    await page.waitForFunction(() => document.getElementById('group-a')?.offsetLeft > 20);
    const moved = await position(first);
    const movedSecond = await position(second);
    assert.deepEqual([movedSecond.left - moved.left, movedSecond.top - moved.top], [175, 160]);
    assert.deepEqual(await position(canvas.locator('#group-locked')), { left: 350, top: 45 });
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => document.getElementById('group-a')?.offsetLeft === 20);
    assert.deepEqual(await position(second), { left: 195, top: 205 });
    await page.keyboard.press('Control+Shift+z');
    await page.waitForFunction(left => document.getElementById('group-a')?.offsetLeft === left, moved.left);
    assert.deepEqual(await position(second), movedSecond);
    await page.keyboard.press('Escape');
    await group.first().waitFor({ state: 'detached' });
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => document.getElementById('group-b')?.offsetLeft === 195);

    const toggleAlignment = page.getByRole('checkbox', { name: 'Igazítási segédvonalak' });
    const toggleSnap = page.getByRole('checkbox', { name: 'Rácshoz igazítás' });
    await toggleAlignment.check();
    const dragPosition = async (left, top, checkGuide) => {
      await first.evaluate((node, { left, top, checkGuide }) => {
        const area = node.parentElement;
        const bounds = area.getBoundingClientRect();
        const source = node.getBoundingClientRect();
        const transfer = new DataTransfer();
        const dispatch = (target, type, clientX, clientY) =>
          target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer, clientX, clientY }));
        dispatch(node, 'dragstart', source.left + 20, source.top + 20);
        dispatch(area, 'dragover', bounds.left + left + 20, bounds.top + top + 20);
        if (checkGuide && area.style.getPropertyValue('--builder-guide-x') !== '195px') {
          throw new Error('Expected the neighboring block edge to be highlighted');
        }
        dispatch(area, 'drop', bounds.left + left + 20, bounds.top + top + 20);
        if (area.hasAttribute('data-builder-alignment')) throw new Error('Expected guide cleanup after drop');
      }, { left, top, checkGuide });
    };
    await dragPosition(191, 176, true);
    await page.waitForFunction(() => document.getElementById('group-a')?.offsetLeft === 195);
    await toggleSnap.check();
    await dragPosition(191, 179, false);
    await page.waitForFunction(() => document.getElementById('group-a')?.offsetLeft === 192);
    assert.equal((await position(first)).top, 176);
    await toggleAlignment.uncheck();
    await toggleSnap.uncheck();

    await first.press('Enter');
    const oneLayer = direction => page.getByRole('button', { name: `Egy réteggel ${direction}`, exact: true }).click();
    const higherLayer = id => Number(getComputedStyle(document.getElementById(id)).zIndex) >
      Number(getComputedStyle(document.getElementById(id === 'group-a' ? 'group-b' : 'group-a')).zIndex);
    await oneLayer('előrébb');
    await page.waitForFunction(higherLayer, 'group-a');
    await oneLayer('hátrébb');
    await page.waitForFunction(higherLayer, 'group-b');

    await page.getByRole('spinbutton', { name: 'X (px)', exact: true }).fill('24');
    await page.getByRole('spinbutton', { name: 'Y (px)', exact: true }).fill('45');
    await page.waitForFunction(() => document.getElementById('group-a')?.offsetTop === 45);
    const details = page.locator('[data-builder-design-for="group-a"]');
    await details.getByText('Méretek és térközök', { exact: true }).click();
    await details.getByRole('checkbox', { name: 'Képarány megtartása' }).check();
    const ratio = await first.evaluate(node => node.offsetWidth / node.offsetHeight);
    const resizeHandle = first.locator(':scope > [data-builder-resize-handle]');
    await resizeHandle.scrollIntoViewIfNeeded();
    const ratioGrip = await resizeHandle.boundingBox();
    assert.ok(ratioGrip);
    await page.mouse.move(ratioGrip.x + ratioGrip.width / 2, ratioGrip.y + ratioGrip.height / 2);
    await page.mouse.down();
    await page.mouse.move(ratioGrip.x + ratioGrip.width / 2 + 65, ratioGrip.y + ratioGrip.height / 2 + 14, { steps: 6 });
    await page.mouse.up();
    await page.waitForFunction(() => {
      const node = document.getElementById('group-a');
      return node.offsetWidth > 130 && node.offsetHeight > 100;
    });
    assert.ok(Math.abs(await first.evaluate(node => node.offsetWidth / node.offsetHeight) - ratio) < 0.02);
    await details.getByLabel('Maximum szélesség', { exact: true }).fill('165');
    await page.waitForFunction(() => document.getElementById('group-a')?.offsetWidth === 165);
    await details.getByText('Háttér, keret és hatások', { exact: true }).click();
    await details.getByLabel('Átlátszatlanság (%)', { exact: true }).fill('75');
    await details.getByLabel('Színátmenet végszíne', { exact: true }).fill('#996633');
    await page.waitForFunction(() => {
      const node = document.getElementById('group-a');
      if (!node) return false;
      const css = getComputedStyle(node);
      return css.opacity === '0.75' && css.backgroundImage.includes('linear-gradient') &&
        css.backgroundImage.includes('rgb(153, 102, 51)');
    });

    rows = [{ id: 'legacy-box', type: 'EMPTY_BOX', config: { content: {}, styles: { height: '255px' },
      children: [{ id: 'legacy-child', type: 'TEXT', content: { text: 'Régi szabad blokk' },
        styles: { position: 'absolute', top: '35px', left: '25px', height: '80px', width: '160px' } }],
    } }];
    await editor();
    const child = canvas.locator('#legacy-child');
    await child.waitFor();
    assert.equal(await child.getAttribute('data-nested'), 'true');
    const reparent = (id, x, y) => child.evaluate((node, { id, x, y }) => {
      const target = id ? document.querySelector(id) : node.closest('[data-builder-root]');
      const bounds = target.getBoundingClientRect();
      const transfer = new DataTransfer();
      transfer.setData('existingBlockId', node.id);
      target.dispatchEvent(new DragEvent('drop', {
        dataTransfer: transfer, bubbles: true, cancelable: true, clientX: bounds.left + x, clientY: bounds.top + y,
      }));
    }, { id, x, y });
    await page.getByLabel('Eszköz előnézete', { exact: true }).selectOption('mobile');
    await reparent(null, 25, 30);
    assert.equal(await child.getAttribute('data-nested'), 'true');
    await page.getByLabel('Eszköz előnézete', { exact: true }).selectOption('desktop');
    await reparent(null, 45, 275);
    await child.locator('xpath=self::*[@data-nested="false"]').waitFor();
    assert.equal(await child.evaluate(node => getComputedStyle(node).position), 'absolute');
    assert.ok(await child.evaluate(node => node.offsetTop + node.offsetHeight <= node.parentElement.offsetHeight));
    await reparent('#legacy-box > [data-builder-dropbox]', 95, 55);
    await child.locator('xpath=self::*[@data-nested="true"]').waitFor();
    assert.equal(await child.evaluate(node => getComputedStyle(node).position), 'absolute');
    await child.press('Enter');
    await child.press('Delete');
    await child.waitFor({ state: 'detached' });
    await page.keyboard.press('Control+z');
    await child.locator('xpath=self::*[@data-nested="true"]').waitFor();

    rows = Array.from({ length: 60 }, (_, index) => ({
      id: `long-${index}`, type: 'TEXT', config: { content: { text: `Hosszú oldal ${index}` } },
    }));
    for (const viewport of [{ width: 1440, height: 900 }, { width: 768, height: 720 }, { width: 390, height: 720 }]) {
      await page.setViewportSize(viewport);
      await editor();
      await canvas.getByText('Hosszú oldal 59', { exact: true }).waitFor();
      const bounds = await page.getByRole('region', { name: 'Szerkesztővászon' }).evaluate(node => {
        const scroller = node.querySelector('[data-builder-scroll]');
        const footer = node.querySelector('[aria-label="Szerkesztő oldalai"]');
        const before = footer.getBoundingClientRect().top;
        const height = scroller.clientHeight;
        scroller.scrollTop = scroller.scrollHeight;
        return { before, after: footer.getBoundingClientRect().top, end: scroller.getBoundingClientRect().bottom,
          scroll: scroller.scrollTop, height };
      });
      assert.ok(bounds.scroll > 200 && bounds.height > 100, 'The long page has its own scroll region');
      assert.ok(Math.abs(bounds.after - bounds.before) <= 1, 'Scrolling keeps the footer fixed in the editor');
      assert.ok(bounds.end <= bounds.after + 1, 'The footer and scrolling canvas do not overlap');
    }
    console.log('PASS: Builder keyboard/history, group drag, alignment/grid snapping, real images, resize, publication, responsive rendering, admin/order links, reviews, and checkout profile');
  } finally { await browser.close(); }
}

run().catch(error => {
  reportBrowserFailure('builder-interactions', error);
  console.error(error);
  process.exitCode = 1;
});
