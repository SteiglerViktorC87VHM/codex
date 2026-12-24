const assert = require('node:assert/strict');
const {
  PostgresQueryRunner,
} = require('typeorm/driver/postgres/PostgresQueryRunner');
const { Client } = require('pg');
const jwt = require('jsonwebtoken');
const { setTimeout: delay } = require('node:timers/promises');
const env = process.env;
assert.equal(env.PERF_SYNTHETIC, 'yes');
assert.equal(env.DATABASE_NAME, 'perf26_multi100');
assert.equal(env.DATABASE_HOST, '127.0.0.1');
assert.equal(env.DATABASE_PORT, '25432');
assert(!env.DATABASE_URL && !env.REDIS_URL && env.REDIS_HOST === '127.0.0.1');
assert.equal(env.PORT, '3908');
let trace;
const base = 'http://127.0.0.1:3908';
const old = PostgresQueryRunner.prototype.query;
PostgresQueryRunner.prototype.query = function (sql, args, ...rest) {
  if (trace && /^\s*SELECT/i.test(sql)) trace.push([sql, args]);
  return old.call(this, sql, args, ...rest);
};
require('../../../dist/main');
async function run() {
  const db = new Client({
    user: env.DATABASE_USER,
    password: env.DATABASE_PASS,
    host: env.DATABASE_HOST,
    port: 25432,
    database: env.DATABASE_NAME,
  });
  await db.connect();
  for (let n = 0; ; n++) {
    assert(n < 80);
    try {
      await fetch(base + '/');
      break;
    } catch {
      await delay(200);
    }
  }
  const trials = [];
  for (const slug of ['multi-shop-000', 'multi-shop-001', 'multi-shop-002']) {
    const shop = (await db.query('select * from stores where slug=$1', [slug]))
      .rows[0];
    const bearer = jwt.sign(
      { sub: shop.ownerId, pv: 0, role: 'store_owner' },
      env.JWT_SECRET,
      { expiresIn: '5m' },
    );
    for (const [name, path] of [
      ['list', '/product/store/' + shop.id],
      [
        'search',
        '/product/manage/store/' + shop.id + '?page=2&limit=20&search=item',
      ],
      ['page', '/page/store/' + shop.id],
    ]) {
      const headers = { Authorization: 'Bearer ' + bearer };
      const resp = await fetch(base + path, { headers });
      assert.equal(resp.status, 200);
      await resp.arrayBuffer();
      trace = [];
      const start = performance.now(),
        reply = await fetch(base + path, { headers });
      const raw = await reply.text(),
        dt = performance.now() - start;
      const queries = trace;
      trace = null;
      assert.equal(reply.status, 200);
      const value = JSON.parse(raw);
      let costs = [];
      for (let i = 0; i < 30; i++) {
        const a = performance.now();
        JSON.stringify(value);
        costs.push(performance.now() - a);
      }
      const plans = [];
      await db.query('BEGIN READ ONLY');
      for (const [sql, args] of queries) {
        const pp = await db.query(
          'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + sql,
          args,
        );
        plans.push({ sql, plan: pp.rows[0]['QUERY PLAN'][0] });
      }
      await db.query('ROLLBACK');
      trials.push({
        slug,
        name,
        cache: reply.headers.get('x-cache'),
        ms: dt,
        rows: value.length,
        bytes: Buffer.byteLength(raw),
        stringify: costs,
        plans,
      });
    }
  }
  await db.end();
  require('fs').writeFileSync(
    env.OUT,
    JSON.stringify(
      {
        commit: require('child_process')
          .execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' })
          .trim(),
        trials,
      },
      null,
      2,
    ),
    { flag: 'wx' },
  );
}
run().then(
  () => process.exit(0),
  (err) => {
    console.error(err.message);
    process.exit(1);
  },
);
