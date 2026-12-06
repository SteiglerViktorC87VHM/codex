const assert = require('node:assert/strict');
const { launchBrowser } = require('./browser-engine.cjs');

const origins = [process.env.SMOKE_ORIGINAL_WEB_URL, process.env.SMOKE_WEB_URL].map(value => new URL(value));
for (const url of origins) {
  assert.equal(url.protocol, 'http:');
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
}
assert.notEqual(origins[0].origin, origins[1].origin);

async function run() {
  const browser = await launchBrowser();
  try {
    for (const [index, web] of origins.entries()) {
      const page = await browser.newPage();
      await page.route('**/*', route => new URL(route.request().url()).origin === web.origin
        ? route.continue() : route.abort());
      await page.goto(web.href);
      await page.getByRole('link', { name: 'Bejelentkezés', exact: true }).click();
      await page.waitForURL(new URL('/login', web).href);
      await page.locator('form input[type="email"][required]').waitFor();
      await page.locator('form input[type="password"][required]').waitFor();
      await page.getByRole('button', { name: 'Bejelentkezés', exact: true }).waitFor();
      await page.getByRole('link', { name: 'Elfelejtette?' }).click();
      await page.waitForURL(new URL('/forgot-password', web).href);
      await page.locator('form input[type="email"][required]').waitFor();
      await page.getByRole('button', { name: index ? 'Hivatkozás kérése' : 'Link küldése' }).waitFor();
      await page.goto(new URL('/login', web).href);
      await page.getByRole('button', { name: /Nincs még fiókod/ }).click();
      await page.getByRole('button', { name: /Vásárló/ }).waitFor();
      await page.getByRole('button', { name: /Eladó/ }).click();
      await page.getByRole('button', { name: 'Fiók létrehozása' }).waitFor();
      await page.close();
      console.log(JSON.stringify({ revision: index ? 'current' : 'original', authEntry: 'PASS' }));
    }
  } finally {
    await browser.close();
  }
}
run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
