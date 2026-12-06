const assert = require('node:assert/strict');
const playwright = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');

function launchBrowser() {
  const name = process.env.SMOKE_BROWSER || 'chromium';
  const engine = { chromium: playwright.chromium, firefox: playwright.firefox, webkit: playwright.webkit }[name];
  assert.ok(engine, 'SMOKE_BROWSER must be chromium, firefox or webkit');
  return engine.launch({ executablePath: name === 'chromium' ? process.env.CHROMIUM_PATH : undefined });
}

module.exports = { launchBrowser };
