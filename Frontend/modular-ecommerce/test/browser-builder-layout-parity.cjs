const assert = require('node:assert/strict');
const { mkdir } = require('node:fs/promises');
const { join } = require('node:path');
const { launchBrowser } = require('./browser-engine.cjs');

const web = new URL(process.env.SMOKE_WEB_URL);
const api = new URL(process.env.SMOKE_API_URL);
for (const url of [web, api]) {
  assert.equal(url.protocol, 'http:');
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
}

const shop = { id: 'parity-shop', slug: 'parity-shop', name: 'Rácsok próbaboltja', config: { primaryColor: '#de4080' } };
const home = { id: 'parity-home', title: 'Rácsok', slug: 'home', isHome: true };
const item = { id: '93eaaf9a-b209-4d63-91d1-54a9c5e66160', name: 'Próba terméknév', price: 2500, createdAt: '2026-01-01T00:00:00Z' };
const grid = (id, title, products) => ({
  id, type: 'PRODUCT_GRID', content: { title, productIds: products ? [item.id] : [] },
  styles: { width: '230px', textAlign: 'center', backgroundColor: 'transparent' },
});
const blocks = [
  grid('empty-grid', 'Üres termékrács', false),
  grid('full-grid', 'Feltöltött termékrács', true),
  { id: 'grid-box', type: 'EMPTY_BOX', content: {}, styles: { width: '286px' },
    children: [grid('nested-grid', 'Beágyazott termékrács', true)] },
];
const rows = blocks.map(({ id, type, ...config }) => ({ id, type, config }));
const titles = ['Üres termékrács', 'Feltöltött termékrács', 'Beágyazott termékrács'];

async function geometry(page, title) {
  return page.locator('h3').filter({ hasText: title }).evaluate(heading => {
    const block = heading.closest('[data-block-type="PRODUCT_GRID"], [data-storefront-block="PRODUCT_GRID"]') ?? heading.parentElement.parentElement;
    const box = block.getBoundingClientRect();
    const marker = heading.nextElementSibling.getBoundingClientRect();
    const contents = heading.nextElementSibling.nextElementSibling.getBoundingClientRect();
    return {
      width: box.width, height: box.height,
      titleIndent: heading.getBoundingClientRect().left - box.left,
      markerOffset: marker.left - box.left, markerTop: marker.top - box.top,
      markerWidth: marker.width, contentOffset: contents.left - box.left, contentTop: contents.top - box.top,
      contentWidth: contents.width, contentHeight: contents.height,
    };
  });
}

async function markerPixels(page, title) {
  const marker = page.locator('h3').filter({ hasText: title }).locator('xpath=following-sibling::*[1]');
  const screenshot = await marker.screenshot({ scale: 'css' });
  return page.evaluate(async base64 => {
    const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    try {
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const drawing = canvas.getContext('2d');
      drawing.drawImage(bitmap, 0, 0);
      // The rounded edges blend with each editor's own background.
      return [...drawing.getImageData(4, 1, bitmap.width - 8, bitmap.height - 2).data];
    } finally { bitmap.close(); }
  }, screenshot.toString('base64'));
}

async function run() {
  const reportDir = process.env.SMOKE_SCREENSHOTS_DIR;
  const stage = process.env.SMOKE_PARITY_BASELINE === 'yes' ? 'before' : 'after';
  if (reportDir) await mkdir(reportDir, { recursive: true });
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await context.addInitScript(() => {
      if (!globalThis.PerformanceObserver?.supportedEntryTypes.includes('layout-shift')) return;
      window.builderParityShifts = [];
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) window.builderParityShifts.push([entry.startTime, entry.value]);
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });
    const token = `fixture.${Buffer.from(JSON.stringify({ role: 'store_owner', sub: 'fixture-owner' })).toString('base64url')}.fixture`;
    await context.addInitScript(value => localStorage.setItem('token', value), token);
    await context.route(url => url.origin !== web.origin, async route => {
      const url = new URL(route.request().url());
      if (url.origin !== api.origin) return route.abort();
      const headers = { 'access-control-allow-origin': web.origin,
        'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-allow-headers': 'authorization, content-type' };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const path = url.pathname;
      let json;
      if (path === '/store/parity-shop' || path === '/store/by-slug/parity-shop') json = shop;
      else if (path === '/page/store/parity-shop') json = [home];
      else if (path === '/component/page/parity-home') json = rows;
      else if (path === '/component/store/parity-shop/builder-revision') json = { revision: '1', actorId: 'fixture-owner' };
      else if (path === '/store/parity-shop/catalog-cards') json = [item];
      else return route.fulfill({ status: 404, headers, json: {} });
      return route.fulfill({ status: 200, headers, json });
    });
    const widths = process.env.SMOKE_PARITY_WIDTHS
      ? process.env.SMOKE_PARITY_WIDTHS.split(',').map(Number)
      : [320, 360, 390, 768, 1024, 1440, 1920];
    assert.ok(widths.length && widths.every(width => Number.isSafeInteger(width) && width >= 320 && width <= 1920));
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      const measurements = {};
      const markerColors = {};
      const loadLayoutShift = {};
      for (const [view, route] of [['builder', '/stores/parity-shop/builder'], ['storefront', '/shop/parity-shop']]) {
        await page.goto(new URL(route, web).href);
        await page.getByText(item.name, { exact: true }).nth(1).waitFor({ state: stage === 'before' ? 'attached' : 'visible' });
        if (stage === 'after') {
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          assert.ok(overflow <= 1, `${view} overflows horizontally at ${width}px`);
        }
        measurements[view] = await Promise.all(titles.map(title => geometry(page, title)));
        loadLayoutShift[view] = await page.evaluate(async () => {
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          if (!window.builderParityShifts) return null;
          let max = 0;
          let sum = 0;
          let first = -Infinity;
          let previous = -Infinity;
          for (const [time, value] of window.builderParityShifts) {
            if (time - previous >= 1000 || time - first >= 5000) {
              first = time;
              sum = 0;
            }
            previous = time;
            sum += value;
            max = Math.max(max, sum);
          }
          return +max.toFixed(4);
        });
        if (stage === 'after') {
          markerColors[view] = [];
          for (const title of titles) markerColors[view].push(await markerPixels(page, title));
        }
        if (reportDir) {
          await page.screenshot({ path: join(reportDir, `${stage}-${view}-${width}.png`), fullPage: true });
        }
      }
      console.log(JSON.stringify({ stage, width, loadLayoutShift, ...measurements }));
      if (stage === 'after' && process.env.SMOKE_PARITY_MEASURE_ONLY !== 'yes') {
        assert.deepEqual(markerColors.builder, markerColors.storefront, `Grid accent pixels differ at ${width}px`);
        assert.deepEqual(markerColors.builder[0].slice(0, 4), [222, 64, 128, 255], 'Fixture brand color is visible');
        for (const [index, title] of titles.entries()) {
          for (const key of Object.keys(measurements.builder[index])) {
            assert.ok(Math.abs(measurements.builder[index][key] - measurements.storefront[index][key]) <= 1,
              `${title} differs in ${key} at ${width}px`);
          }
        }
      }
    }
  } finally { await browser.close(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
