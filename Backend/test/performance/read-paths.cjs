const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { Client } = require('pg');
const jwt = require('jsonwebtoken');

const base = new URL(process.env.PERF_API_URL ?? 'http://127.0.0.1:3600');
const account = '10000000-0000-4000-8000-000000000001';
const store = '10000000-0000-4000-8000-000000000002';
const page = '10000000-0000-4000-8000-000000000003';
const category = '10000000-0000-4000-8000-000000000004';
assert.equal(process.env.PERF_SYNTHETIC, 'yes');
assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname));
assert.ok(['127.0.0.1', 'localhost'].includes(process.env.DATABASE_HOST));
assert.match(process.env.DATABASE_NAME ?? '', /^codex_.*perf$/);

async function seed() {
  const db = new Client({
    host: process.env.DATABASE_HOST, port: Number(process.env.DATABASE_PORT),
    user: process.env.DATABASE_USER, password: process.env.DATABASE_PASS,
    database: process.env.DATABASE_NAME,
  });
  await db.connect();
  try {
    await db.query('BEGIN');
    await db.query("INSERT INTO users (id,email,password,role) VALUES ($1,'perf@example.test','unused','admin')", [account]);
    await db.query("INSERT INTO stores (id,name,slug,\"ownerId\") VALUES ($1,'Synthetic performance shop','perf-shop',$2)", [store, account]);
    await db.query("INSERT INTO category (id,name,slug,\"storeId\") VALUES ($1,'Perf','perf',$2)", [category, store]);
    await db.query(`INSERT INTO products (name,price,description,"storeId","categoryId")
      SELECT 'Product ' || i, 1500, repeat('description ',100), $1, $2 FROM generate_series(1,1200) i`, [store, category]);
    await db.query("INSERT INTO pages (id,title,slug,\"storeId\") VALUES ($1,'Perf','perf',$2)", [page, store]);
    await db.query(`INSERT INTO components (type, config, "order", "pageId")
      SELECT 'TEXT', jsonb_build_object('text', repeat('fixture ',20)), i, $1 FROM generate_series(1,200) i`, [page]);
    await db.query(`INSERT INTO notifications (user_id, message, created_at)
      SELECT 'fixture-' || (i % 5000), 'Notification', now() - i * interval '1 second' FROM generate_series(1,300000) i`);
    await db.query(`INSERT INTO notifications (user_id, message, created_at, store_id)
      SELECT $1, 'Own notification', now() - i * interval '1 second', $2 FROM generate_series(1,75) i`, [account, store]);
    await db.query(`INSERT INTO webhook_events (event_type,payload,created_at)
      SELECT 'Synthetic', '{}'::jsonb, now() - i * interval '1 second' FROM generate_series(1,150000) i`);
    await db.query('COMMIT');
    await db.query('ANALYZE');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    await db.end();
  }
}

function resources() {
  if (!process.env.PERF_API_PID) return null;
  const root = `/proc/${Number(process.env.PERF_API_PID)}`;
  const status = readFileSync(`${root}/status`, 'utf8');
  const stat = readFileSync(`${root}/stat`, 'utf8').split(') ')[1].split(' ');
  return { rssKiB: Number(status.match(/^VmRSS:\s+(\d+)/m)[1]), cpuTicks: Number(stat[11]) + Number(stat[12]) };
}

async function run() {
  assert.ok(process.env.JWT_SECRET);
  const token = jwt.sign({ sub: account, role: 'admin', pv: 0 }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '10m' });
  const paths = [
    '/notifications/my-notifications', '/webhook-events?page=1&limit=50',
    '/store/by-slug/perf-shop?includeProducts=false', `/component/page/${page}`,
  ];
  for (const path of paths) {
    async function sample() {
      const start = performance.now();
      const response = await fetch(new URL(path, base), {
        headers: { Authorization: `Bearer ${token}` },
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });
      const body = await response.arrayBuffer();
      return { ms: performance.now() - start, ok: response.ok, bytes: body.byteLength };
    }
    for (let i = 0; i < 8; i++) assert.equal((await sample()).ok, true, path);
    for (const concurrency of [1, 12]) {
      const samples = [];
      const before = resources();
      const start = performance.now();
      await Promise.all(Array.from({ length: concurrency }, async () => {
        for (let i = 0; i < (concurrency === 1 ? 48 : 10); i++) samples.push(await sample());
      }));
      const duration = performance.now() - start;
      const after = resources();
      samples.sort((a, b) => a.ms - b.ms);
      const percentile = p => Number(samples[Math.ceil(samples.length * p) - 1].ms.toFixed(2));
      console.log(JSON.stringify({
        path, concurrency, count: samples.length, bytes: samples[0].bytes,
        p50: percentile(.5), p95: percentile(.95), p99: percentile(.99),
        requestsPerSecond: Number((samples.length * 1000 / duration).toFixed(1)),
        errors: samples.filter(sample => !sample.ok).length, before, after,
      }));
      assert.ok(samples.every(sample => sample.ok), path);
    }
  }
}
(process.argv[2] === 'seed' ? seed() : run()).catch(error => { console.error(error.message); process.exitCode = 1; });
