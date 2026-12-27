const assert = require('node:assert/strict');
const { launchBrowser, reportBrowserFailure } = require('./browser-engine.cjs');

const app = new URL(process.env.SMOKE_WEB_URL);
const api = new URL(process.env.SMOKE_API_URL);
assert.equal(process.env.SMOKE_SYNTHETIC_DB, 'yes');

async function run() {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    let attempts = 0;
    let releaseLogin;
    const pending = new Promise((resolve) => { releaseLogin = resolve; });
    await page.route(new URL('/auth/login', api).href, async (route) => {
      attempts++;
      await pending;
      await route.abort('failed');
    });
    try {
      await page.goto(new URL('/login', app).href);
      const email = page.getByLabel('Email', { exact: true });
      const password = page.getByLabel('Jelszó', { exact: true });
      await email.fill('invalid');
      await password.fill('Local-fixture-password');
      await page.getByRole('button', { name: 'Bejelentkezés', exact: true }).click();
      assert.equal(await email.evaluate((input) => input.validity.typeMismatch), true);
      assert.equal(attempts, 0);

      await email.fill('local-login@example.test');
      await page.getByRole('button', { name: 'Bejelentkezés', exact: true }).click();
      const loading = page.getByRole('button', { name: 'Folyamatban...' });
      await loading.waitFor();
      assert.equal(await loading.isDisabled(), true);
      await password.press('Enter');
      releaseLogin();
      await page.getByText('Nem sikerült csatlakozni a szerverhez.', { exact: true }).waitFor();
      assert.equal(attempts, 1);
      assert.equal(await email.inputValue(), 'local-login@example.test');
      assert.equal(await password.inputValue(), 'Local-fixture-password');
      assert.equal(await page.evaluate(() => localStorage.getItem('token')), null);
    } finally {
      releaseLogin();
    }

    let releaseProvider;
    const providerPending = new Promise((resolve) => { releaseProvider = resolve; });
    const headers = { 'access-control-allow-origin': app.origin };
    await page.route(new URL('/auth/external/providers', api).href, (route) =>
      route.fulfill({ json: { providers: ['google', 'microsoft', 'unsupported'] }, headers }),
    );
    await page.route(new URL('/auth/external/google/start', api).href, async (route) => {
      await providerPending;
      await route.fulfill({ status: 503, json: { message: 'A külső hitelesítés átmenetileg nem érhető el.' }, headers });
    });
    try {
      await page.goto(new URL('/login?mode=register', app).href);
      await page.getByRole('heading', { name: 'Regisztráció', exact: true }).waitFor();
      await page.getByText('A külső regisztráció vásárlói fiókot hoz létre.', { exact: true }).waitFor();
      await page.getByRole('button', { name: /Folytatás Google/ }).click();
      const starting = page.getByRole('button', { name: 'Átirányítás…' });
      await starting.waitFor();
      assert.equal(await starting.isDisabled(), true);
      assert.equal(await page.getByRole('button', { name: /Folytatás Microsoft/ }).isDisabled(), true);
      releaseProvider();
      await page.getByRole('alert').getByText('A külső hitelesítés átmenetileg nem érhető el.').waitFor();
      assert.equal(await page.getByRole('button', { name: /Folytatás Google/ }).isEnabled(), true);
      assert.equal(await page.getByRole('button', { name: 'Fiók létrehozása' }).isEnabled(), true);
      assert.equal(await page.getByRole('button', { name: /unsupported/ }).count(), 0);
      assert.equal(await page.evaluate(() => localStorage.getItem('token')), null);
    } finally {
      releaseProvider();
    }
    console.log('Login transport failure and OAuth start failure preserve usable local account entry points.');
  } finally {
    await browser.close();
  }
}

run().catch((error) => {
  reportBrowserFailure('browser-auth-resilience', error);
  console.error(error);
  process.exitCode = 1;
});
