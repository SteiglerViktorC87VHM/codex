const assert = require('node:assert/strict');
const { launchBrowser, reportBrowserFailure } = require('./browser-engine.cjs');

const app = new URL(process.env.SMOKE_WEB_URL);
const api = new URL(process.env.SMOKE_API_URL);
assert.equal(process.env.SMOKE_SYNTHETIC_DB, 'yes');

async function run() {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    const confirms = [];
    const headers = { 'access-control-allow-origin': app.origin };
    const delayed = Promise.withResolvers();
    const received = Promise.withResolvers();
    let rateLimited = true;
    const endpoint = new URL('/auth/password-reset/confirm', api).href;
    await page.route(endpoint, async (route) => {
      const body = route.request().postDataJSON();
      confirms.push(body);
      if (body.token === 'first-local-fixture') {
        received.resolve();
        await delayed.promise;
      }
      const status = body.token === 'second-local-fixture' && rateLimited ? 429 : 201;
      try {
        await route.fulfill({ status, headers });
      } catch (error) {
        if (!route.request().failure()) throw error;
      }
    });
    try {
      await page.goto(new URL('/forgot-password#token=first-local-fixture', app).href);
      const password = page.getByLabel('Új jelszó', { exact: true });
      const submit = page.getByRole('button', { name: 'Új jelszó mentése', exact: true });
      await password.fill('First-local-password');
      await password.press('Enter');
      await received.promise;
      const loading = page.getByRole('button', { name: 'Küldés…', exact: true });
      await loading.waitFor();
      assert.equal(await loading.isDisabled(), true);
      await password.press('Enter');

      const firstSettled = page.waitForEvent('requestfinished', {
        predicate: (request) => request.url() === endpoint,
      }).catch(() => undefined);
      const firstAborted = page.waitForEvent('requestfailed', {
        predicate: (request) => request.url() === endpoint,
      }).catch(() => undefined);
      await page.evaluate(() => new Promise((resolve) => {
        window.addEventListener('hashchange', () => resolve(), { once: true });
        window.location.hash = 'token=second-local-fixture';
      }));
      await page.evaluate(() => new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ));
      await password.fill('Second-local-password');
      delayed.resolve();
      await Promise.race([firstSettled, firstAborted]);
      await page.evaluate(() => new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ));
      assert.equal(new URL(page.url()).hash, '#token=second-local-fixture');
      assert.equal(await password.inputValue(), 'Second-local-password');
      assert.equal(await submit.isEnabled(), true);
      assert.equal(confirms.length, 1);

      await password.press('Enter');
      await page.getByRole('alert').getByText('Túl sok próbálkozás. Próbáld újra később.').waitFor();
      assert.equal(await password.inputValue(), 'Second-local-password');
      assert.equal(new URL(page.url()).hash, '#token=second-local-fixture');
      rateLimited = false;
      await submit.click();
      await page.getByRole('status').getByText('A jelszavad megváltozott.').waitFor();
      assert.equal(new URL(page.url()).hash, '');
      assert.deepEqual(confirms.map(({ token }) => token), [
        'first-local-fixture', 'second-local-fixture', 'second-local-fixture',
      ]);
    } finally {
      delayed.resolve();
    }
    console.log('Password reset preserves the current form after navigation and handles rate limiting.');
  } finally {
    await browser.close();
  }
}

run().catch((error) => {
  reportBrowserFailure('browser-password-reset-state', error);
  console.error(error);
  process.exitCode = 1;
});
