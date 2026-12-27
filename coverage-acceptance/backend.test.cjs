const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const { createInstrumenter } = require('../Backend/node_modules/istanbul-lib-instrument');
const { summarize } = require('./backend.cjs');

const filename = 'src/modules/example/choice.js';
const instrumentation = createInstrumenter().instrumentSync(
  'function choose(flag) { if (flag) { return 1; } return 0; }',
  filename,
);
function report(flag) {
  const run = vm.createContext({});
  vm.runInContext(instrumentation + `\nchoose(${flag});`, run);
  return new Map([[filename, JSON.parse(JSON.stringify(run.__coverage__[filename]))]]);
}

test('merges complementary branch and statement hits by position without expanding denominators', () => {
  const unit = report(true);
  const http = report(false);
  const file = http.get(filename);
  const id = Object.keys(file.branchMap)[0];
  file.branchMap = { newId: file.branchMap[id] };
  file.b = { newId: file.b[id] };
  const totals = summarize(unit, http).example;
  assert.equal(totals.unit.branches.covered, 1);
  assert.equal(totals.http.branches.covered, 1);
  assert.equal(totals.combined.branches.covered, 2);
  assert.equal(totals.combined.branches.total, 2);
  assert.equal(totals.combined.statements.pct, 100);
});

test('rejects missing sources and incompatible branch coordinates', () => {
  assert.throws(() => summarize(report(true), new Map()), /Source sets differ/);
  const http = report(false);
  Object.values(http.get(filename).branchMap)[0].locations[0].start.column++;
  assert.throws(() => summarize(report(true), http), /Coverage positions differ/);
});
