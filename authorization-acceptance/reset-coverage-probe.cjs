const assert = require('node:assert/strict');
const { launchBrowser } = require('../Frontend/modular-ecommerce/test/browser-engine.cjs');

const app = new URL(process.env.SMOKE_WEB_URL);
const api = new URL(process.env.SMOKE_API_URL);
for (const origin of [app, api]) assert.ok(['localhost', '127.0.0.1'].includes(origin.hostname));

async function run() {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    let attempts = 0;
    await page.route(new URL('/auth/password-reset/confirm', api).href, (route) =>
      route.fulfill({
        status: ++attempts === 1 ? 429 : 200,
        headers: { 'access-control-allow-origin': app.origin },
      }),
    );
    await page.goto(new URL('/forgot-password#token=coverage-fixture', app).href);
    const field = page.getByLabel('Új jelszó', { exact: true });
    await field.fill('Coverage-local-input');
    await field.press('Enter');
    await page.getByRole('alert').getByText('Túl sok próbálkozás. Próbáld újra később.').waitFor();
    await field.press('Enter');
    await page.getByRole('status').getByText('A jelszavad megváltozott.').waitFor();
    assert.equal(attempts, 2);
    console.log('Same reset component coverage stimulus completed.');
  } finally {
    await browser.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
