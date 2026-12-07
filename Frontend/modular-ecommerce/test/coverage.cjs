const { registerHooks, stripTypeScriptTypes } = require('node:module');
const { fileURLToPath } = require('node:url');
const { writeFileSync } = require('node:fs');
const { resolve, sep } = require('node:path');
const { createInstrumenter } = require('../../../Backend/node_modules/istanbul-lib-instrument');

const output = process.env.FRONTEND_COVERAGE_DIRECTORY;
if (!output) throw new Error('Set FRONTEND_COVERAGE_DIRECTORY to an existing directory.');
const root = resolve(__dirname, '../src') + sep;
const instrumenter = createInstrumenter({ esModules: true, compact: false });

registerHooks({
  load(url, context, next) {
    const loaded = next(url, context);
    if (!url.startsWith('file:') || !url.endsWith('.ts')) return loaded;
    const filename = fileURLToPath(url);
    if (!filename.startsWith(root)) return loaded;
    const javascript = stripTypeScriptTypes(Buffer.from(loaded.source).toString('utf8'));
    return { ...loaded, format: 'module', source: instrumenter.instrumentSync(javascript, filename) };
  },
});

process.on('exit', () => {
  if (globalThis.__coverage__) {
    writeFileSync(resolve(output, process.pid + '.json'), JSON.stringify(globalThis.__coverage__));
  }
});
