// Test-only pool selection. The server source, 5 s timeout and PostgreSQL limits stay unchanged.
const assert = require('node:assert/strict');
const { PostgresDriver } = require('typeorm/driver/postgres/PostgresDriver');
function selectPool(env) {
  assert.equal(env.PERF_SYNTHETIC, 'yes');
  assert.equal(env.DATABASE_HOST, '127.0.0.1');
  assert.equal(env.DATABASE_PORT, '25432');
  assert(!env.DATABASE_URL);
  assert.match(env.DATABASE_NAME, /^perf26_(p1|race_[a-z0-9]+)$/);
  const size = Number(env.BENCH_POOL);
  assert([6, 10, 16].includes(size));
  return size;
}
if (process.env.BENCH_POOL) {
  const max = selectPool(process.env);
  const old = PostgresDriver.prototype.createPool;
  PostgresDriver.prototype.createPool = function (options, credentials) {
    assert.equal(options.connectTimeoutMS, 5000);
    return old.call(this, { ...options, poolSize: max }, credentials);
  };
}
module.exports = { selectPool };
