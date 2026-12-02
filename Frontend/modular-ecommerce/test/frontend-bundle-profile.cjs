const { readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { gzipSync } = require('node:zlib');
const { runInNewContext } = require('node:vm');

const build = process.argv[2] || '.next';
const app = join(build, 'server/app');
const files = readdirSync(app, { recursive: true }).filter(file => file.endsWith('page_client-reference-manifest.js'));
const sizes = new Map();

for (const file of files.sort()) {
  const script = readFileSync(join(app, file), 'utf8');
  const scope = {};
  runInNewContext(script, scope);
  for (const [route, manifest] of Object.entries(scope.__RSC_MANIFEST)) {
    const { rootMainFiles } = JSON.parse(readFileSync(join(app, route, 'build-manifest.json'), 'utf8'));
    const chunks = [...new Set([...rootMainFiles, ...Object.values(manifest.entryJSFiles).flat()])]
      .filter(chunk => chunk.endsWith('.js'));
    let bytes = 0;
    let gzipBytes = 0;
    for (const chunk of chunks) {
      if (!sizes.has(chunk)) {
        const contents = readFileSync(join(build, chunk));
        sizes.set(chunk, { bytes: contents.length, gzipBytes: gzipSync(contents).length });
      }
      bytes += sizes.get(chunk).bytes;
      gzipBytes += sizes.get(chunk).gzipBytes;
    }
    console.log(JSON.stringify({ route: route.replace(/\/page$/, '') || '/', chunks: chunks.length, bytes, gzipBytes }));
  }
}
