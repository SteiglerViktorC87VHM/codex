const assert = require('node:assert/strict');
const { selectPool } = require('./pool.cjs');
const fixture = {
  PERF_SYNTHETIC: 'yes',
  DATABASE_HOST: '127.0.0.1',
  DATABASE_PORT: '25432',
  DATABASE_NAME: 'perf26_p1',
  BENCH_POOL: '16',
};
assert.equal(selectPool(fixture), 16);
for (const patch of [
  { DATABASE_HOST: 'remote' },
  { DATABASE_NAME: 'main' },
  { DATABASE_URL: 'remote' },
  { PERF_SYNTHETIC: 'no' },
  { BENCH_POOL: 32 },
])
  assert.throws(() => selectPool({ ...fixture, ...patch }));
