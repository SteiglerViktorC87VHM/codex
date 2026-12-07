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
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const interactionProbe = process.env.SMOKE_BUILDER_INTERACTIONS === 'yes';
    const renderProbe = process.env.SMOKE_BUILDER_RENDER_PROFILE === 'yes';
    const continuous = process.env.SMOKE_BUILDER_CONTINUOUS === 'yes';
    await page.route('**/*', route => local.includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort());
    await page.addInitScript(({ token, interactionProbe, renderProbe }) => {
      localStorage.setItem('token', token);
      if (interactionProbe || renderProbe) {
        window.profileReactCommits = 0;
        window.profileBlockUpdates = 0;
        const scanBlocks = root => {
          const blocks = new Map();
          const pending = [root?.current];
          while (pending.length) {
            const fiber = pending.pop();
            if (!fiber) continue;
            if (fiber.child) pending.push(fiber.child);
            if (fiber.sibling) pending.push(fiber.sibling);
            const props = fiber.memoizedProps;
            if (props?.['data-block-type']) blocks.set(props.id, props.onClick);
          }
          return blocks;
        };
        let lastRoot;
        let lastBlocks;
        window.startBlockProfile = () => {
          window.profileBlockUpdates = 0;
          lastBlocks = scanBlocks(lastRoot);
        };
        window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
          supportsFiber: true,
          inject: () => 1,
          onCommitFiberRoot: (_renderer, root) => {
            window.profileReactCommits++;
            lastRoot = root;
            if (renderProbe && window.profileTrackBlocks) {
              const next = scanBlocks(root);
              for (const [id, handler] of next) {
                if (handler !== lastBlocks.get(id)) window.profileBlockUpdates++;
              }
              lastBlocks = next;
            }
          },
          onCommitFiberUnmount: () => {},
        };
      }
      if (renderProbe) {
        window.profileLongTasks = [];
        window.profileDraftWrites = [];
        window.profileDraftSerialization = [];
        new PerformanceObserver(list => {
          window.profileLongTasks.push(...list.getEntries().map(entry => entry.duration));
        }).observe({ type: 'longtask', buffered: true });
        const stringify = JSON.stringify;
        JSON.stringify = function (value, ...args) {
          if (!value || typeof value.revision !== 'string' || !Array.isArray(value.pages)) {
            return stringify.call(this, value, ...args);
          }
          const started = performance.now();
          const result = stringify.call(this, value, ...args);
          window.profileDraftSerialization.push(performance.now() - started);
          return result;
        };
        const transaction = IDBDatabase.prototype.transaction;
        IDBDatabase.prototype.transaction = function (...args) {
          const started = performance.now();
          const result = transaction.apply(this, args);
          if (this.name === 'store-builder-drafts' && args[1] === 'readwrite') {
            result.addEventListener('complete', () => window.profileDraftWrites.push(performance.now() - started));
          }
          return result;
        };
      }
      window.profileLcp = 0;
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) window.profileLcp = entry.startTime;
      }).observe({ type: 'largest-contentful-paint', buffered: true });
    }, { token, interactionProbe, renderProbe });
    const navigationProbe = continuous || process.env.SMOKE_BUILDER_NAVIGATION === 'yes';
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
    const storefront = continuous ? await context.newPage() : page;
    if (continuous) {
      await storefront.route('**/*', route => local.includes(new URL(route.request().url()).hostname)
        ? route.continue() : route.abort());
      await storefront.addInitScript(() => {
        window.profileLcp = 0;
        new PerformanceObserver(list => {
          for (const entry of list.getEntries()) window.profileLcp = entry.startTime;
        }).observe({ type: 'largest-contentful-paint', buffered: true });
      });
    }
    const cdp = await page.context().newCDPSession(page);
    const storefrontCdp = continuous ? await page.context().newCDPSession(storefront) : cdp;
    await cdp.send('Performance.enable');
    const cpuRate = Number(process.env.SMOKE_BUILDER_CPU_RATE ?? 1);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
    const measureInteraction = async (probe) => {
      const read = async () => {
        const { metrics } = await cdp.send('Performance.getMetrics');
        return Object.fromEntries(metrics.filter(metric => [
          'LayoutCount', 'RecalcStyleCount', 'LayoutDuration', 'ScriptDuration', 'TaskDuration',
        ].includes(metric.name)).map(metric => [metric.name, metric.value]));
      };
      const before = await read();
      await page.evaluate(() => {
        window.startBlockProfile();
        window.profileReactCommits = 0;
        window.profileLongTasks = [];
        window.profileTrackBlocks = true;
      });
      const details = await probe();
      const measures = await page.evaluate(() => {
        window.profileTrackBlocks = false;
        return { blocks: window.profileBlockUpdates, commits: window.profileReactCommits, longTasks: window.profileLongTasks };
      });
      const after = await read();
      return { ...details, ...measures, ...Object.fromEntries(Object.keys(after).map(name => [name, after[name] - before[name]])) };
    };

    const measureDrag = canvas => canvas.getByLabel('Oldal tartalma').evaluate(async target => {
      const box = target.querySelector('[data-block-type="EMPTY_BOX"] > div');
      const source = box?.querySelector('[data-nested=true]');
      if (!box || !source) throw new Error('Missing draggable nested fixture');
      const transfer = new DataTransfer();
      const rect = source.getBoundingClientRect();
      source.dispatchEvent(new DragEvent('dragstart', {
        bubbles: true, cancelable: true, dataTransfer: transfer, clientX: rect.x + 8, clientY: rect.y + 8,
      }));
      const frameMs = [];
      let previous = await new Promise(requestAnimationFrame);
      let activeTarget = box;
      for (let frame = 0; frame < 36; frame++) {
        const nextTarget = frame % 12 < 6 ? box : target;
        if (nextTarget !== activeTarget) activeTarget.dispatchEvent(new DragEvent('dragleave', {
          bubbles: true, dataTransfer: transfer, relatedTarget: nextTarget,
        }));
        nextTarget.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer }));
        activeTarget = nextTarget;
        const now = await new Promise(requestAnimationFrame);
        frameMs.push(now - previous);
        previous = now;
      }
      source.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: transfer }));
      target.dispatchEvent(new DragEvent('dragleave', { bubbles: true, dataTransfer: transfer }));
      return { frameMs };
    });
    const traceDrag = process.env.SMOKE_BUILDER_TRACE === 'yes' ? async (canvas) => {
      const events = [];
      const collect = ({ value }) => events.push(...value);
      cdp.on('Tracing.dataCollected', collect);
      try {
        await cdp.send('Tracing.start', { categories: 'devtools.timeline', transferMode: 'ReportEvents' });
        const drag = await measureInteraction(() => measureDrag(canvas));
        const complete = new Promise(resolve => cdp.once('Tracing.tracingComplete', resolve));
        await cdp.send('Tracing.end');
        await complete;
        const paint = events.filter(event => event.name === 'Paint' && typeof event.dur === 'number');
        return { ...drag, paintCount: paint.length, paintMs: paint.reduce((sum, event) => sum + event.dur / 1000, 0) };
      } finally { cdp.off('Tracing.dataCollected', collect); }
    } : undefined;
    const measureGeometry = async (canvas, round) => {
      const { id, dropMs, offset } = await canvas.getByLabel('Oldal tartalma').evaluate(async (target, round) => {
        const box = target.querySelector('[data-block-type="EMPTY_BOX"] > div');
        const source = box?.querySelector('[data-nested=true]');
        if (!box || !source) throw new Error('Missing nested geometry fixture');
        const offset = 34 + round;
        const position = source.getBoundingClientRect();
        const destination = box.getBoundingClientRect();
        const dataTransfer = new DataTransfer();
        source.dispatchEvent(new DragEvent('dragstart', {
          bubbles: true, cancelable: true, dataTransfer, clientX: position.x + 8, clientY: position.y + 8,
        }));
        const dropStarted = performance.now();
        box.dispatchEvent(new DragEvent('drop', {
          bubbles: true, cancelable: true, dataTransfer, clientX: destination.x + offset + 8, clientY: destination.y + 32,
        }));
        let updated;
        for (let frame = 0; frame < 12; frame++) {
          await new Promise(requestAnimationFrame);
          updated = document.getElementById(source.id);
          if (updated && Math.abs(parseFloat(updated.style.left) - offset) <= 2) break;
        }
        if (!updated || !(Math.abs(parseFloat(updated.style.left) - offset) <= 2)) {
          throw new Error(`Nested drop applied ${updated?.style.left ?? 'no position'} instead of ${offset}px (source ${dataTransfer.getData('existingBlockId') === source.id})`);
        }
        return { id: updated.id, dropMs: performance.now() - dropStarted, offset };
      }, round);
      const resized = canvas.locator(`[id="${id}"]`);
      const grip = resized.locator(':scope > [data-builder-resize-handle]');
      await grip.scrollIntoViewIfNeeded();
      const handle = await grip.boundingBox();
      assert.ok(handle);
      const x = handle.x + handle.width / 2;
      const y = handle.y + handle.height / 2;
      assert.ok(await grip.evaluate((el, point) => document.elementFromPoint(point.x, point.y) === el,
        { x, y }), 'The nested resize grip receives input after repositioning');
      const dimensions = await resized.evaluate(el => ({ width: el.offsetWidth, height: el.offsetHeight }));
      const dx = 133 + round - dimensions.width;
      const dy = 76 - dimensions.height;
      await page.mouse.move(x, y);
      await page.mouse.down();
      const resizeStarted = performance.now();
      await page.mouse.move(x + dx, y + dy);
      await page.mouse.up();
      const width = `${133 + round}px`;
      assert.equal(await resized.evaluate(el => el.style.width), width);
      return { dropMs, resizeMs: performance.now() - resizeStarted, width, offset };
    };
    const measureMemory = async (target = page, session = cdp) => {
      await session.send('HeapProfiler.collectGarbage');
      const heap = await session.send('Runtime.getHeapUsage');
      const dom = await session.send('Memory.getDOMCounters');
      const detached = navigationProbe ? await session.send('DOM.getDetachedDomNodes').catch(() => undefined) : undefined;
      const storage = continuous ? await target.evaluate(() => navigator.storage.estimate()) : undefined;
      return { heapMiB: +(heap.usedSize / 1_048_576).toFixed(1), nodes: dom.nodes, listeners: dom.jsEventListeners,
        detachedRoots: detached?.detachedNodes.length, indexedDBBytes: storage?.usageDetails?.indexedDB };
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
      const started = performance.now();
      let documentId;
      for (let round = 0; round < rounds; round++) {
        if (continuous) await page.bringToFront();
        const start = performance.now();
        if (continuous && round > 0) {
          await page.getByRole('link', { name: 'Store Builder' }).first().click();
          await page.waitForURL(/\/builder$/);
          assert.equal(await page.evaluate(() => window.builderTimers.id), documentId);
        } else {
          await page.goto(new URL(`/stores/${shop.id}/builder`, webUrl).href);
          if (continuous) documentId = await page.evaluate(() => window.builderTimers.id);
        }
        const canvas = page.getByRole('region', { name: 'Szerkesztővászon' });
        await canvas.getByText(`Block ${size - 1}`, { exact: true }).waitFor();
        const loaded = performance.now();
        const input = page.getByLabel('SZÖVEG TARTALMA');
        const selection = async () => {
          await canvas.getByText(round === 0 ? 'Block 0' : `Edited ${round - 1}`, { exact: true }).click();
          if (interactionProbe || renderProbe) await input.waitFor();
        };
        const edit = async () => {
          await input.fill(`Edited ${round}`);
          await canvas.getByText(`Edited ${round}`, { exact: true }).waitFor();
        };
        const selectionProfile = renderProbe ? await measureInteraction(selection) : await selection();
        const selected = performance.now();
        const editProfile = renderProbe ? await measureInteraction(edit) : await edit();
        if (continuous) {
          await page.getByRole('button', { name: 'Visszavonás', exact: true }).click();
          await canvas.getByText(round === 0 ? 'Block 0' : `Edited ${round - 1}`, { exact: true }).waitFor();
          await page.getByRole('button', { name: 'Újraalkalmazás', exact: true }).click();
          await canvas.getByText(`Edited ${round}`, { exact: true }).waitFor();
        }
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
          const draftProcessing = renderProbe ? await page.evaluate(() => ({
            serializeMs: window.profileDraftSerialization,
            transactionMs: window.profileDraftWrites.at(-1),
          })) : undefined;
          draft = { draftMs, payloadBytes, draftProcessing };
        }
        const dragProfile = renderProbe
          ? await (traceDrag ? traceDrag(canvas) : measureInteraction(() => measureDrag(canvas)))
          : undefined;
        const geometry = renderProbe ? await measureInteraction(() => measureGeometry(canvas, round)) : undefined;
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
        if (geometry) {
          const nested = result.request().postDataJSON().pages
            .flatMap(row => row.components).find(row => row.type === 'EMPTY_BOX').config.children[0];
          assert.equal(nested.styles.width, geometry.width);
          assert.equal(nested.styles.height, '76px');
          assert.ok(Math.abs(parseFloat(nested.styles.left) - geometry.offset) <= 2);
        }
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
        await storefront.goto(new URL(`/shop/${shop.slug}`, webUrl).href);
        await storefront.getByText(`Edited ${round}`, { exact: true }).waitFor();
        await storefront.waitForTimeout(100);
        const lcp = await storefront.evaluate(() => window.profileLcp);
        samples.push({
          loadMs: Math.round(loaded - start), selectEditMs: Math.round(edited - loaded),
          saveMs: Math.round(saved - saveStarted), saveBytes: result.request().postDataBuffer().length,
          builder, storefront: await measureMemory(storefront, storefrontCdp), storefrontLcpMs: Math.round(lcp), ...transferred, lifecycle,
          draft, interactions, profile: renderProbe ? { selection: selectionProfile, edit: editProfile, drag: dragProfile, geometry } : undefined,
        });
      }
      console.log(JSON.stringify({ size, continuous, seconds: (performance.now()-started)/1000, samples }));
    }
  } finally { await browser.close(); await api.dispose(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
