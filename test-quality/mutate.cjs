const { mkdtempSync, renameSync, writeFileSync, symlinkSync, copyFileSync, readFileSync, existsSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const { resolve, join } = require('node:path');

const root = resolve(__dirname, '..');
const [scope, ref, destination] = process.argv.slice(2);
const executable = process.env.STRYKER_BIN;
const workspace = process.env.MUTATION_TEMP_DIRECTORY;
const settings = {
  'frontend-coupon': {
    project: 'Frontend/modular-ecommerce',
    mutate: ['src/app/shop/fixture-shop/checkout/coupon-preview.ts:20-33'],
    before: "node --disable-warning=ExperimentalWarning --test src/app/shop/fixture-shop/checkout/coupon-preview.test.mjs",
    after: ' test/business-invariants.test.mjs',
  },
  'frontend-history': {
    project: 'Frontend/modular-ecommerce',
    mutate: ['src/lib/builder-history.ts:37-105'],
    before: 'node --disable-warning=ExperimentalWarning --test test/builder-history.test.mjs',
    after: ' test/business-invariants.test.mjs',
  },
  'frontend-budget': {
    project: 'Frontend/modular-ecommerce',
    mutate: ['src/lib/builder-history.ts:95-103'],
    before: 'node --disable-warning=ExperimentalWarning --test test/builder-history.test.mjs',
    after: '',
  },
  'frontend-count': {
    project: 'Frontend/modular-ecommerce',
    mutate: ['src/lib/builder-history.ts:96-97'],
    before: 'node --disable-warning=ExperimentalWarning --test test/builder-history.test.mjs',
    after: '',
  },
  'backend-audit-bootstrap': {
    project: 'Backend',
    mutate: ['src/modules/audit-log/audit-log.service.ts:125-130'],
    before: `node ${JSON.stringify(join(root, 'Backend/node_modules/jest/bin/jest.js'))} --runInBand src/modules/audit-log/audit-log.service.spec.ts`,
    after: '',
  },
  'backend-catalog-recovery': {
    project: 'Backend',
    mutate: ['src/modules/catalog-cache.ts:278-285'],
    before: `node ${JSON.stringify(join(root, 'Backend/node_modules/jest/bin/jest.js'))} --runInBand src/modules/catalog-cache.spec.ts`,
    after: '',
  },
  'backend-settings': {
    project: 'Backend',
    mutate: ['src/modules/system-settings/system-settings.service.ts:66-90'],
    before: `node ${JSON.stringify(join(root, 'Backend/node_modules/jest/bin/jest.js'))} --runInBand src/modules/system-settings/system-settings.service.spec.ts`,
    after: '',
  },
  'backend-coupon': {
    project: 'Backend',
    mutate: ['src/modules/coupon/coupon.service.ts:713-743'],
    before: `node ${JSON.stringify(join(root, 'Backend/node_modules/jest/bin/jest.js'))} --runInBand src/modules/coupon/coupon-validation.spec.ts src/modules/coupon/coupon-lifecycle.spec.ts`,
    after: ' src/modules/coupon/coupon-invariants.spec.ts',
  },
};

function shell(command, args, options) {
  const result = spawnSync(command, args, options);
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with ${result.status ?? result.signal}`);
  return result.stdout;
}

async function run() {
  const selection = Object.hasOwn(settings, scope) ? settings[scope] : undefined;
  if (!selection || !ref || !destination || !workspace || !executable) {
    throw new Error('Provide a scope, Git ref and JSON output. Set STRYKER_BIN and MUTATION_TEMP_DIRECTORY.');
  }
  const work = mkdtempSync(join(resolve(workspace), 'business-mutation-'));
  const sha = shell('git', ['rev-parse', '--verify', ref + '^{commit}'], { cwd: root, encoding: 'utf8' }).trim();
  const projectFiles = ['src', 'package.json', selection.project === 'Backend' ? 'tsconfig.json' : 'test'];
  const archive = join(work, 'snapshot.tar');
  shell('git', ['archive', '--output', archive, sha, ...projectFiles.map(file => selection.project + '/' + file)], { cwd: root });
  shell('tar', ['-xf', archive], { cwd: work });
  const dir = join(work, selection.project);
  symlinkSync(join(root, selection.project, 'node_modules'), join(dir, 'node_modules'), 'junction');
  const frontend = selection.project !== 'Backend';
  if (frontend) renameSync(join(dir, 'src/app/shop/[storeId]'), join(dir, 'src/app/shop/fixture-shop'));
  const extraTest = selection.after.trim();
  const testPath = join(dir, extraTest);
  const include = Boolean(extraTest) && existsSync(testPath);
  if (frontend && include) {
    writeFileSync(testPath, readFileSync(testPath, 'utf8').replace('[storeId]', 'fixture-shop'));
  }
  const config = {
    testRunner: 'command',
    commandRunner: { command: selection.before + (include ? selection.after : '') },
    mutate: selection.mutate,
    coverageAnalysis: 'off',
    concurrency: 2,
    reporters: ['clear-text', 'json'],
    jsonReporter: { fileName: 'reports/mutation.json' },
  };
  writeFileSync(join(dir, 'stryker.config.json'), JSON.stringify(config, null, 2));
  console.log(`Testing ${sha} in ${dir}`);
  shell(resolve(executable), ['run'], { cwd: dir, stdio: 'inherit' });
  copyFileSync(join(dir, 'reports/mutation.json'), resolve(destination));
}

run().catch(error => { console.error(error.message); process.exitCode = 1; });
