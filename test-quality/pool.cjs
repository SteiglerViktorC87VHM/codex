const assert = require('node:assert/strict');
const { PostgresDriver } = require('../Backend/node_modules/typeorm/driver/postgres/PostgresDriver');

assert.equal(process.env.TEST_QUALITY_POOL, 'one');
assert.ok(!process.env.DATABASE_URL);
assert.ok(['localhost', '127.0.0.1'].includes(process.env.DATABASE_HOST));
assert.match(process.env.DATABASE_NAME ?? '', /^codex_test_quality(?:_[a-z0-9_]+)?_test$/);

const createPool = PostgresDriver.prototype.createPool;
PostgresDriver.prototype.createPool = function (options, credentials) {
  console.info('Test quality fixture: one PostgreSQL connection per pool');
  return createPool.call(this, { ...options, poolSize: 1 }, credentials);
};
