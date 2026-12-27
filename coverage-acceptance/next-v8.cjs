const { createHash } = require('node:crypto');
const { existsSync, readFileSync, readdirSync } = require('node:fs');
const { dirname, join, relative, resolve, sep } = require('node:path');
const { fileURLToPath, pathToFileURL } = require('node:url');
const { AnyMap, decodedMappings } = require('../Backend/node_modules/@jridgewell/trace-mapping');

function files(directory, suffix) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(suffix))
    .map((entry) => join(entry.parentPath, entry.name));
}

function scriptReports(build, directory, scope) {
  const reports = new Map();
  for (const filename of files(directory, '.json')) {
    const report = JSON.parse(readFileSync(filename, 'utf8'));
    for (const entry of scope === 'static' ? report : report.result) {
      const browserPath = scope === 'static' && /\/_next\/(static\/[^?#]+)$/.exec(entry.url);
      const serverPath = scope === 'server' && entry.url.startsWith('file:') &&
        /\/\.next\/(server\/.+)$/.exec(fileURLToPath(entry.url).split(sep).join('/'));
      const match = browserPath || serverPath;
      const path = match ? resolve(build, match[1]) : null;
      if (!path?.startsWith(join(build, scope) + sep) || !path.endsWith('.js')) continue;
      const script = reports.get(path) ?? [];
      script.push(entry);
      reports.set(path, script);
    }
  }
  if (!reports.size) throw new Error(`No captured ${scope} scripts under ${build}`);
  return reports;
}

function sourcePath(root, url) {
  const project = 'turbopack:///[project]/src/';
  const path = url.startsWith(project) ? 'src/' + url.slice(project.length) :
    url.startsWith('file:') ? relative(root, fileURLToPath(url)).split(sep).join('/') : '';
  return /^src\/.+\.(ts|tsx)$/.test(path) && !/\.(spec|test|d)\.tsx?$/.test(path) ? path : null;
}

function cursor(script) {
  const ranges = script.functions.flatMap(({ ranges }) => ranges)
    .sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
  let index = 0;
  const stack = [];
  return (offset) => {
    while (ranges[index]?.startOffset <= offset) {
      const range = ranges[index++];
      while (stack.at(-1)?.endOffset <= range.startOffset) stack.pop();
      stack.push(range);
    }
    while (stack.at(-1)?.endOffset <= offset) stack.pop();
    return (stack.at(-1)?.count ?? 0) > 0;
  };
}

function measure(root, scope, directory) {
  const build = join(root, '.next');
  const reports = scriptReports(build, directory, scope);
  const sources = new Map();
  let capturedMappedChunks = 0;
  for (const file of files(join(build, scope), '.js')) {
    const code = readFileSync(file, 'utf8');
    const mapName = /\/\/[#@]\s*sourceMappingURL=(\S+)\s*$/.exec(code)?.[1];
    if (!mapName || !existsSync(join(dirname(file), mapName))) continue;
    const mapPath = join(dirname(file), mapName);
    const map = new AnyMap(readFileSync(mapPath, 'utf8'), pathToFileURL(mapPath).href);
    const paths = map.resolvedSources.map((url, index) => {
      const path = sourcePath(root, url);
      if (!path || !existsSync(join(root, path))) return null;
      const source = readFileSync(join(root, path), 'utf8');
      if (map.sourcesContent?.[index] !== source) {
        throw new Error(`Source map content differs from audited source: ${path}`);
      }
      return path;
    });
    if (!paths.some(Boolean)) continue;
    const captured = reports.get(file) ?? [];
    if (captured.length) capturedMappedChunks++;
    const hit = captured.map((script) => {
      if (script.source !== undefined && script.source !== code) {
        throw new Error(`Captured script content differs from audited build: ${file}`);
      }
      return cursor(script);
    });
    const mappings = decodedMappings(map);
    let offset = 0;
    for (let line = 0; line < mappings.length; line++) {
      for (const [column, source, originalLine] of mappings[line]) {
        const path = paths[source];
        if (!path) continue;
        if (!sources.has(path)) sources.set(path, new Map());
        const lines = sources.get(path);
        const hits = hit.map((test) => test(offset + column));
        lines.set(originalLine + 1, lines.get(originalLine + 1) || hits.some(Boolean));
      }
      const next = code.indexOf('\n', offset);
      if (next === -1) break;
      offset = next + 1;
    }
  }

  if (!capturedMappedChunks) throw new Error(`No captured ${scope} scripts mapped to application TypeScript`);
  return {
    capturedScripts: reports.size,
    capturedMappedChunks,
    sources: Object.fromEntries([...sources.entries()].sort().map(([path, lines]) => [
      path, {
        sha256: createHash('sha256').update(readFileSync(join(root, path))).digest('hex'),
        mapped: [...lines.keys()].sort((a, b) => a - b),
        hit: [...lines].filter(([, hit]) => hit).map(([line]) => line).sort((a, b) => a - b),
      },
    ])),
  };
}

if (require.main === module) {
  const [project, scope, directory] = process.argv.slice(2);
  if (!project || !['static', 'server'].includes(scope) || !directory) {
    throw new Error('Provide the audit Next.js project root, static or server, and the raw V8 directory.');
  }
  console.log(JSON.stringify(measure(resolve(project), scope, directory), null, 2));
}
