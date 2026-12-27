const { readFileSync } = require('node:fs');
const { createFileCoverage, createCoverageSummary } = require('../Backend/node_modules/istanbul-lib-coverage');

const counterMaps = [['s', 'statementMap'], ['f', 'fnMap'], ['b', 'branchMap']];

function readReport(filename) {
  const sources = new Map();
  for (const file of Object.values(JSON.parse(readFileSync(filename, 'utf8')))) {
    const path = file.path.replaceAll('\\', '/').replace(/^.*\/Backend\/src\//, 'src/');
    if (!path.startsWith('src/') || sources.has(path)) {
      throw new Error(`Unexpected or duplicate backend source ${file.path} in ${filename}`);
    }
    sources.set(path, { ...file, path });
  }
  if (!sources.size) throw new Error(`Empty backend coverage report ${filename}`);
  return sources;
}

function countersByPosition(file, counters, positions) {
  const entries = new Map();
  for (const [id, location] of Object.entries(file[positions])) {
    const position = JSON.stringify(location, (key, value) => key === 'name' ? undefined : value);
    const group = entries.get(position) ?? [];
    group.push(id);
    entries.set(position, group);
  }
  if (Object.keys(file[counters]).length !== Object.keys(file[positions]).length) {
    throw new Error(`Missing counters in ${file.path} (${positions})`);
  }
  return entries;
}

function mergeFile(unit, http) {
  const merged = { ...unit };
  for (const [counters, positions] of counterMaps) {
    const unitPositions = countersByPosition(unit, counters, positions);
    const httpPositions = countersByPosition(http, counters, positions);
    const hits = {};
    if (unitPositions.size !== httpPositions.size) throw new Error(`Coverage positions differ in ${unit.path} (${positions})`);
    for (const [position, unitIds] of unitPositions) {
      const httpIds = httpPositions.get(position);
      if (httpIds?.length !== unitIds.length) throw new Error(`Coverage positions differ in ${unit.path} (${positions})`);
      unitIds.forEach((unitId, index) => {
        const a = unit[counters][unitId];
        const b = http[counters][httpIds[index]];
        if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
          hits[unitId] = a.map((count, branch) => count + b[branch]);
        } else if (Number.isFinite(a) && Number.isFinite(b)) {
          hits[unitId] = a + b;
        } else {
          throw new Error(`Coverage counter shape differs in ${unit.path} (${positions})`);
        }
      });
    }
    merged[counters] = hits;
  }
  return merged;
}

function moduleName(path) {
  if (path.startsWith('src/modules/auth/external/')) return 'auth/external';
  if (/^src\/modules\/catalog-cache[^/]*\.ts$/.test(path)) return 'catalog-cache';
  const [, area, name] = path.split('/');
  return area === 'modules' ? name : area;
}

function summarize(unit, http) {
  if (unit.size !== http.size) throw new Error(`Source sets differ (unit ${unit.size}, HTTP ${http.size})`);

  const modules = new Map();
  for (const [path, file] of unit) {
    const integration = http.get(path);
    if (!integration) throw new Error(`Source is absent from HTTP coverage: ${path}`);

    const merged = mergeFile(file, integration);
    for (const name of ['Összes', moduleName(path)]) {
      if (!modules.has(name)) {
        modules.set(name, {
          unit: createCoverageSummary(),
          http: createCoverageSummary(),
          combined: createCoverageSummary(),
        });
      }
      const totals = modules.get(name);
      totals.unit.merge(createFileCoverage(file).toSummary());
      totals.http.merge(createFileCoverage(integration).toSummary());
      totals.combined.merge(createFileCoverage(merged).toSummary());
    }
  }

  return Object.fromEntries([...modules].sort(([a], [b]) => a.localeCompare(b, 'hu')));
}

if (require.main === module) {
  const [unit, http] = process.argv.slice(2);
  if (!unit || !http) throw new Error('Provide the unit and HTTP Istanbul coverage-final.json files.');
  console.log(JSON.stringify(summarize(readReport(unit), readReport(http)), null, 2));
}

module.exports = { mergeFile, readReport, summarize };
