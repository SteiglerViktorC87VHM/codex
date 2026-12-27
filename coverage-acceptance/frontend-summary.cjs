const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const root = resolve(__dirname, '..');
const prefix = 'Frontend/modular-ecommerce/';
const [unitReport, browserReport, serverReport] = process.argv.slice(2);
if (!unitReport || !browserReport || !serverReport) {
  throw new Error('Provide the existing frontend unit module report and both mapped V8 reports.');
}
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const unit = new Map(read(unitReport).frontend.map((module) => [module.name, module]));
const browser = read(browserReport).sources;
const server = read(serverReport).sources;

function moduleName(path) {
  if (path.includes('/checkout/')) return 'checkout';
  if (/builder/i.test(path)) return 'builder';
  if (/external-auth|ExternalAuth|^app\/auth/.test(path)) return 'oauth';
  const base = /^app\/(admin|stores)\/[^/]+\/(\w+)\//.exec(path);
  return base ? base[1] + '/' + base[2] : /^app\/([^/]+)\//.exec(path)?.[1] ?? path.split('/')[0];
}

function combined(a, b) {
  return ['mapped', 'hit'].reduce((counts, metric) => ({
    ...counts,
    [metric]: [...new Set([...(a?.[metric] ?? []), ...(b?.[metric] ?? [])])],
  }), {});
}

const tracked = execFileSync('git', ['ls-files', '-z', prefix + 'src'], { cwd: root, encoding: 'utf8' })
  .split('\0').filter((file) => /\.tsx?$/.test(file) && !/\.(spec|test|d)\.tsx?$/.test(file));
const modules = new Map();
for (const file of tracked) {
  const relative = file.slice(prefix.length);
  const a = browser[relative];
  const b = server[relative];
  const digest = createHash('sha256').update(readFileSync(resolve(root, file))).digest('hex');
  if (a && a.sha256 !== digest || b && b.sha256 !== digest) {
    throw new Error(`The mapped report does not match the tracked source: ${file}`);
  }
  delete browser[relative];
  delete server[relative];

  for (const name of ['Összes', moduleName(relative.slice(4))]) {
    const totals = modules.get(name) ?? {
      tracked: 0,
      unit: unit.get(name),
      chromium: { files: 0, mapped: 0, hit: 0 },
      server: { files: 0, mapped: 0, hit: 0 },
      combined: { files: 0, mapped: 0, hit: 0 },
    };
    totals.tracked++;
    const metrics = { chromium: a, server: b, combined: combined(a, b) };
    for (const [phase, report] of Object.entries(metrics)) {
      if (!report?.mapped.length) continue;
      totals[phase].files++;
      totals[phase].mapped += report.mapped.length;
      totals[phase].hit += report.hit.length;
    }
    modules.set(name, totals);
  }
}
if (Object.keys(browser).length || Object.keys(server).length) {
  throw new Error('A mapped source is absent from the tracked frontend tree.');
}
console.log(JSON.stringify(Object.fromEntries(
  [...modules.entries()].sort(([a], [b]) => a.localeCompare(b, 'hu')),
), null, 2));
