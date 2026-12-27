const assert = require('node:assert/strict');
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');

const output = process.env.BROWSER_V8_DIRECTORY;
const origin = new URL(process.env.SMOKE_WEB_URL);
assert.ok(output, 'BROWSER_V8_DIRECTORY must point to an existing directory.');
assert.ok(['localhost', '127.0.0.1'].includes(origin.hostname), 'Use the local audit build.');

let scriptIndex = 0;
const launch = chromium.launch.bind(chromium);
chromium.launch = async (...options) => {
  const browser = await launch(...options);
  const records = new Map();
  const attach = (page) => {
    if (records.has(page)) return records.get(page);
    const started = page.coverage.startJSCoverage({ resetOnNavigation: false });
    const close = page.close.bind(page);
    const finish = async () => {
      if (!records.delete(page)) return;
      await started;
      const scripts = await page.coverage.stopJSCoverage();
      const application = scripts.filter(({ url }) =>
        url.startsWith(origin.origin + '/_next/static/'),
      );
      writeFileSync(join(output, `${process.pid}-${++scriptIndex}.json`), JSON.stringify(application));
    };
    records.set(page, finish);
    page.close = async (...args) => {
      await finish();
      return close(...args);
    };
    return started;
  };

  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...args) => {
    const context = await newContext(...args);
    const newPage = context.newPage.bind(context);
    const close = context.close.bind(context);
    context.newPage = async (...pageArgs) => {
      const page = await newPage(...pageArgs);
      await attach(page);
      return page;
    };
    context.close = async (...closeArgs) => {
      await Promise.all(context.pages().map((page) => records.get(page)?.()));
      return close(...closeArgs);
    };
    return context;
  };
  const close = browser.close.bind(browser);
  browser.close = async (...args) => {
    await Promise.all([...records.values()].map((finish) => finish()));
    return close(...args);
  };
  return browser;
};
