const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { chromium, request } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');

assert.equal(process.env.SMOKE_SYNTHETIC_DB, 'yes');
const apiUrl = new URL(process.env.SMOKE_API_URL || 'http://localhost:3900');
const webUrl = new URL(process.env.SMOKE_WEB_URL || 'http://localhost:3901');
const local = ['127.0.0.1', 'localhost'];
assert.ok(local.includes(apiUrl.hostname) && local.includes(webUrl.hostname));

async function run() {
  const api = await request.newContext({ baseURL: apiUrl.href });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const email = `builder-profile-${randomUUID()}@example.test`;
    const password = randomUUID();
    assert.equal((await api.post('/user', { data: { email, password, role: 'store_owner' } })).status(), 201);
    const login = await api.post('/auth/login', { data: { email, password } });
    assert.equal(login.status(), 201);
    const token = (await login.json()).access_token;
    const headers = { Authorization: 'Bearer ' + token };
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    const interactionProbe = process.env.SMOKE_BUILDER_INTERACTIONS === 'yes';
    await page.route('**/*', route => local.includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort());
    await page.addInitScript(({ token, interactionProbe }) => {
      localStorage.setItem('token', token);
      if (interactionProbe) {
        window.profileReactCommits = 0;
        window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
          supportsFiber: true,
          inject: () => 1,
          onCommitFiberRoot: () => { window.profileReactCommits++; },
          onCommitFiberUnmount: () => {},
        };
      }
      window.profileLcp = 0;
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) window.profileLcp = entry.startTime;
      }).observe({ type: 'largest-contentful-paint', buffered: true });
    }, { token, interactionProbe });
    const navigationProbe = process.env.SMOKE_BUILDER_NAVIGATION === 'yes';
    const pendingRequests = new Set();
    if (navigationProbe) {
      page.on('request', request => pendingRequests.add(request));
      page.on('requestfinished', request => pendingRequests.delete(request));
      page.on('requestfailed', request => pendingRequests.delete(request));
      await page.addInitScript(() => {
        const scheduled = new Map();
        const set = window.setTimeout.bind(window);
        const clear = window.clearTimeout.bind(window);
        window.builderTimers = { id: Math.random(), active: () => [...scheduled.keys()] };
        window.setTimeout = (callback, ms, ...args) => {
          if (typeof callback !== 'function' || ![2500, 3000, 5000].includes(ms)) return set(callback, ms, ...args);
          const handle = set((...values) => {
            scheduled.delete(handle);
            callback(...values);
          }, ms, ...args);
          scheduled.set(handle, true);
          return handle;
        };
        window.clearTimeout = handle => {
          scheduled.delete(handle);
          clear(handle);
        };
      });
    }
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    const measureMemory = async () => {
      await cdp.send('HeapProfiler.collectGarbage');
      const heap = await cdp.send('Runtime.getHeapUsage');
      const dom = await cdp.send('Memory.getDOMCounters');
      const detached = navigationProbe ? await cdp.send('DOM.getDetachedDomNodes').catch(() => undefined) : undefined;
      return { heapMiB: +(heap.usedSize / 1_048_576).toFixed(1), nodes: dom.nodes, listeners: dom.jsEventListeners,
        detachedRoots: detached?.detachedNodes.length };
    };

    const rounds = Number(process.env.SMOKE_BUILDER_ROUNDS ?? 6);
    assert.ok(Number.isInteger(rounds) && rounds >= 1 && rounds <= 30);
    for (const size of [50, 200, 500]) {
      const createdShop = await api.post('/store', { headers, data: { name: `Builder benchmark ${randomUUID()}` } });
      assert.equal(createdShop.status(), 201);
      const shop = await createdShop.json();
      const createdPage = await api.post('/page', { headers, data: { storeId: shop.id, title: 'Benchmark', slug: 'benchmark', isHome: true } });
      assert.equal(createdPage.status(), 201);
      const record = await createdPage.json();
      const fixturePages = [];
      if (interactionProbe) {
        const secondPage = await api.post('/page', {
          headers, data: { storeId: shop.id, title: 'Második próbaoldal', slug: 'benchmark-second' },
        });
        assert.equal(secondPage.status(), 201);
        const second = await secondPage.json();
        fixturePages.push({
          id: second.id, title: second.title, slug: second.slug,
          components: [{ type: 'TEXT', config: { content: { text: 'Second page marker' }, styles: {} } }],
        });
      }
      const blocks = Array.from({ length: size }, (_, n) => ({
        type: n === 1 ? 'EMPTY_BOX' : 'TEXT',
        config: n === 1 ? {
          content: {}, styles: { width: 170, height: 80 },
          children: [{ id: randomUUID(), type: 'TEXT', content: { text: 'Nested' }, styles: {} }],
        } : { content: { text: `Block ${n}` }, styles: {} },
      }));
      const builderEndpoint = `/component/store/${shop.id}/builder`;
      const seeded = await api.put(builderEndpoint, { headers, data: {
        config: {}, pages: [{ id: record.id, title: record.title, slug: record.slug, components: blocks }, ...fixturePages],
      }});
      assert.equal(seeded.status(), 200);
      const samples = [];
      for (let round = 0; round < rounds; round++) {
        const start = performance.now();
        await page.goto(new URL(`/stores/${shop.id}/builder`, webUrl).href);
        const canvas = page.getByRole('region', { name: 'Szerkesztővászon' });
        await canvas.getByText(`Block ${size - 1}`, { exact: true }).waitFor();
        const loaded = performance.now();
        await canvas.getByText(round === 0 ? 'Block 0' : `Edited ${round - 1}`, { exact: true }).click();
        const input = page.getByLabel('SZÖVEG TARTALMA');
        if (interactionProbe) await input.waitFor();
        const selected = performance.now();
        await input.fill(`Edited ${round}`);
        await canvas.getByText(`Edited ${round}`, { exact: true }).waitFor();
        const edited = performance.now();
        let draft;
        if (process.env.SMOKE_EXPECT_DRAFT === 'yes') {
          await page.getByText('Helyi vázlat elmentve.', { exact: true }).waitFor();
          const draftMs = Math.round(performance.now() - edited);
          const payloadBytes = await page.evaluate(() => new Promise((resolve, reject) => {
            const opening = indexedDB.open('store-builder-drafts', 1);
            opening.onerror = () => reject(opening.error);
            opening.onsuccess = () => {
              const db = opening.result;
              const transaction = db.transaction('metadata');
              transaction.oncomplete = () => db.close();
              const rows = transaction.objectStore('metadata').getAll();
              rows.onsuccess = () => resolve(Math.max(...rows.result.map(row => row.bytes)));
              rows.onerror = () => reject(rows.error);
            };
          }));
          draft = { draftMs, payloadBytes };
        }
        let interactions;
        if (interactionProbe) {
          const textBlocks = canvas.locator('[data-block-type="TEXT"][data-nested=false]');
          const previousCount = await textBlocks.count();
          const palette = page.getByRole('button', { name: /Blokkok/ });
          const source = page.getByRole('complementary', { name: 'Komponenskatalógus és oldalkapcsolatok' })
            .getByRole('button', { name: /Szöveg/ });
          if (!await source.isVisible()) await palette.click();
          const transfer = await page.evaluateHandle(() => new DataTransfer());
          await source.dispatchEvent('dragstart', { dataTransfer: transfer });
          const dropStarted = performance.now();
          await canvas.getByLabel('Oldal tartalma').dispatchEvent('drop', { dataTransfer: transfer });
          await textBlocks.nth(previousCount).waitFor();
          const dropMs = Math.round(performance.now() - dropStarted);
          await transfer.dispose();
          const switchStarted = performance.now();
          await page.getByRole('button', { name: 'Második próbaoldal' }).click();
          await canvas.getByText('Second page marker', { exact: true }).waitFor();
          const nextPageMs = Math.round(performance.now() - switchStarted);
          const returnStarted = performance.now();
          await page.getByRole('button', { name: 'Benchmark', exact: true }).click();
          await canvas.getByText(`Edited ${round}`, { exact: true }).waitFor();
          const returnPageMs = Math.round(performance.now() - returnStarted);
          const reactCommits = await page.evaluate(() => window.profileReactCommits);
          assert.ok(reactCommits > 0);
          interactions = {
            selectMs: Math.round(selected - loaded), editMs: Math.round(edited - selected),
            dropMs, nextPageMs, returnPageMs, reactCommits,
          };
        }
        const beforeNavigation = navigationProbe ? await measureMemory() : null;
        const timerSnapshot = async () => page.evaluate(() => ({
          id: window.builderTimers.id, active: window.builderTimers.active(),
        }));
        const beforeSave = navigationProbe ? await timerSnapshot() : null;
        const saveStarted = performance.now();
        const save = page.waitForResponse(response => new URL(response.url()).pathname === builderEndpoint);
        await page.getByRole('button', { name: 'MENTÉS ADATBÁZISBA' }).click();
        const result = await save;
        assert.ok(result.ok());
        const saved = performance.now();
        let lifecycle;
        if (navigationProbe) {
          await page.getByRole('status').filter({ hasText: 'sikeresen mentve' }).waitFor();
          const scheduled = await timerSnapshot();
          const saveTimers = scheduled.active.filter(handle => !beforeSave.active.includes(handle));
          assert.ok(saveTimers.length > 0, 'No save feedback timer was observed');
          await page.getByRole('link', { name: /Termékek/ }).first().click();
          await page.waitForURL(/\/products$/);
          await canvas.waitFor({ state: 'detached' });
          const left = await timerSnapshot();
          assert.equal(left.id, beforeSave.id, 'Client navigation must retain the document');
          const retained = saveTimers.filter(handle => left.active.includes(handle)).length;
          if (process.env.SMOKE_EXPECT_TIMER_CLEANUP === 'yes') assert.equal(retained, 0);
          lifecycle = { retainedSaveTimers: retained, pendingRequests: pendingRequests.size, afterNavigation: await measureMemory() };
        }
        const transferred = await page.evaluate(() => ({
          jsBytes: performance.getEntriesByType('resource').filter(r => /\/_next\/static\/.*\.js(?:\?|$)/.test(r.name))
            .reduce((sum, r) => sum + r.transferSize, 0),
        }));
        const builder = beforeNavigation ?? await measureMemory();
        await page.goto(new URL(`/shop/${shop.slug}`, webUrl).href);
        await page.getByText(`Edited ${round}`, { exact: true }).waitFor();
        await page.waitForTimeout(100);
        const lcp = await page.evaluate(() => window.profileLcp);
        samples.push({
          loadMs: Math.round(loaded - start), selectEditMs: Math.round(edited - loaded),
          saveMs: Math.round(saved - saveStarted), saveBytes: result.request().postDataBuffer().length,
          builder, storefront: await measureMemory(), storefrontLcpMs: Math.round(lcp), ...transferred, lifecycle,
          draft, interactions,
        });
      }
      console.log(JSON.stringify({ size, samples }));
    }
  } finally { await browser.close(); await api.dispose(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
