const { createCoverageMap } = require('../Backend/node_modules/istanbul-lib-coverage');
const { createInstrumenter } = require('../Backend/node_modules/istanbul-lib-instrument');
const { readFileSync, readdirSync } = require('node:fs');
const { basename, join, relative, resolve } = require('node:path');
const { execFileSync } = require('node:child_process');

const root = resolve(__dirname, '..');
const frontend = 'Frontend/modular-ecommerce/';
const [backendJson, frontendDir] = process.argv.slice(2);
if (!backendJson || !frontendDir) throw new Error('Provide Jest coverage-final.json and frontend coverage directory.');

function addSourceFiles(map, directory) {
  const sources = execFileSync('git', ['ls-files', '-z', directory], { cwd: root, encoding: 'utf8' }).split('\0');
  const instrumenter = createInstrumenter({ esModules: true, parserPlugins: ['typescript', 'jsx'] });
  for (const source of sources) {
    if (!/\.(?:ts|tsx)$/.test(source) || /\.(?:d|spec|test)\.[^.]+$/.test(source)) continue;
    const filename = resolve(root, source);
    if (map.files().includes(filename)) continue;
    instrumenter.instrumentSync(readFileSync(filename, 'utf8'), filename);
    map.addFileCoverage(instrumenter.lastFileCoverage());
  }
}
function aggregate(map, group) {
  const summaries = new Map();
  for (const filename of map.files()) {
    const source = relative(root, filename).replaceAll('\\', '/');
    const row = group(source);
    if (!row) continue;
    for (const name of ['Összes', row]) {
      const current = map.fileCoverageFor(filename).toSummary();
      const summary = summaries.get(name);
      if (summary) summary.merge(current);
      else summaries.set(name, current);
    }
  }
  return [...summaries].sort(([a], [b]) => a.localeCompare(b, 'hu')).map(([name, summary]) => ({ name, ...summary.toJSON() }));
}
const backend = createCoverageMap(JSON.parse(readFileSync(backendJson, 'utf8')));
const browser = createCoverageMap();
for (const file of readdirSync(frontendDir).filter(name => /^\d+\.json$/.test(name))) {
  browser.merge(JSON.parse(readFileSync(join(frontendDir, file), 'utf8')));
}
if (!browser.files().length) throw new Error('No frontend unit coverage samples.');
addSourceFiles(browser, frontend + 'src');

const backGroup = source => {
  if (!source.startsWith('Backend/src/')) return;
  if (source.includes('/modules/auth/external/')) return 'auth/external';
  if (/\/modules\/catalog-cache[^/]*\.ts$/.test(source)) return 'catalog-cache';
  return /^Backend\/src\/modules\/([^/]+)\//.exec(source)?.[1] ??
    (/^Backend\/src\/([^/]+)\//.exec(source)?.[1] || basename(source));
};
const frontGroup = source => {
  if (!source.startsWith(frontend + 'src/')) return;
  const path = source.slice(frontend.length + 4);
  if (/\/checkout\//.test(path)) return 'checkout';
  if (/builder/i.test(path)) return 'builder';
  if (/external-auth|ExternalAuth|^app\/auth/.test(path)) return 'oauth';
  const base = /^app\/(admin|stores)\/[^/]+\/(\w+)\//.exec(path);
  return base ? base[1] + '/' + base[2] : /^app\/([^/]+)\//.exec(path)?.[1] ?? path.split('/')[0];
};
console.log(JSON.stringify({ backend: aggregate(backend, backGroup), frontend: aggregate(browser, frontGroup) }, null, 2));
