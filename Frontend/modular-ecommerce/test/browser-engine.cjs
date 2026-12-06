const assert = require('node:assert/strict');
const playwright = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');

function launchBrowser() {
  const name = process.env.SMOKE_BROWSER || 'chromium';
  const engine = { chromium: playwright.chromium, firefox: playwright.firefox, webkit: playwright.webkit }[name];
  assert.ok(engine, 'SMOKE_BROWSER must be chromium, firefox or webkit');
  return engine.launch({ executablePath: name === 'chromium' ? process.env.CHROMIUM_PATH : undefined });
}

function reportBrowserFailure(suite, error) {
  if (process.env.GITHUB_ACTIONS !== 'true') return;
  const message = error.message || '';
  const operation = /^(?:page|locator|browserContext|response)\.[a-zA-Z]+(?=:)/.exec(message)?.[0];
  const location = /test\/(browser-[a-z-]+\.cjs:\d+:\d+)/.exec(error.stack || '')?.[1];
  const check = [
    'Nested block did not move right',
    'The resize grip receives input',
    'The resize grip started tracking the pointer',
    'Native resize did not increase the width',
    'Unexpected browser page errors',
  ].find(label => message.startsWith(label));
  const detail = [error.name, operation, location, check].filter(Boolean).join(' · ');
  console.error(`::error title=Browser test ${suite}::${process.env.SMOKE_BROWSER || 'chromium'} ${detail}`);
}

module.exports = { launchBrowser, reportBrowserFailure };
