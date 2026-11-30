const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const { setTimeout: delay } = require('node:timers/promises');
const { Client } = require('pg');
const jwt = require('jsonwebtoken');

const actor = 'ca100000-0000-4000-8000-000000000001';
const store = 'ca100000-0000-4000-8000-000000000002';
const category = 'ca100000-0000-4000-8000-000000000003';
const base = 'http://127.0.0.1:3710';

assert.equal(process.env.PERF_SYNTHETIC, 'yes');
assert.match(process.env.DATABASE_NAME ?? '', /^codex_.*perf$/);
assert.equal(process.env.DATABASE_URL, undefined);
assert.equal(process.env.REDIS_URL, undefined);
assert.ok(['127.0.0.1', 'localhost'].includes(process.env.DATABASE_HOST));
assert.ok(['127.0.0.1', 'localhost'].includes(process.env.REDIS_HOST));
assert.ok(process.env.JWT_SECRET);

async function seed() {
  const database = new Client({
    host: process.env.DATABASE_HOST, port: Number(process.env.DATABASE_PORT),
    user: process.env.DATABASE_USER, password: process.env.DATABASE_PASS,
    database: process.env.DATABASE_NAME,
  });
  await database.connect();
  try {
    await database.query('BEGIN');
    await database.query("INSERT INTO users (id,email,password,role) VALUES ($1,'page-runner@example.test','unused','admin')", [actor]);
    await database.query('INSERT INTO stores (id,name,slug,"ownerId") VALUES ($1,\'Synthetic list shop\',\'list-shop\',$2)', [store, actor]);
    await database.query('INSERT INTO category (id,name,slug,"storeId") VALUES ($1,\'Fixture\',\'fixture\',$2)', [category, store]);
    await database.query(`INSERT INTO users (email,password)
      SELECT 'list-fixture-' || i || '@example.test','unused' FROM generate_series(1,6000) AS i`);
    await database.query(`INSERT INTO products (name,price,description,"storeId","categoryId")
      SELECT 'Synthetic product ' || i, 1500, repeat('description ',100), $1, $2 FROM generate_series(1,5000) AS i`, [store, category]);
    await database.query(`INSERT INTO orders (store_id,total,"customerName","customerEmail",address)
      SELECT $1, 1500, 'Fixture ' || i, 'fixture@example.test', repeat('test ',20) FROM generate_series(1,8000) AS i`, [store]);
    await database.query(`INSERT INTO order_items (order_id,product_name,quantity,unit_price)
      SELECT id, 'Synthetic item', 1, 750 FROM orders CROSS JOIN generate_series(1,2) WHERE store_id=$1`, [store]);
    await database.query(`INSERT INTO notifications (user_id,store_id,message)
      SELECT $1, $2, repeat('notification ',10) FROM generate_series(1,12000)`, [actor, store]);
    await database.query('COMMIT');
    await database.query('ANALYZE');
  } catch (error) {
    await database.query('ROLLBACK');
    throw error;
  } finally {
    await database.end();
  }
}

async function measure(path, expectedTotal) {
  const server = spawn(process.execPath, ['dist/main.js'], {
    env: { ...process.env, PORT: '3710', CATALOG_CACHE_ENABLED: 'false', REQUEST_LOG: 'false' },
    stdio: 'ignore',
  });
  const exited = once(server, 'exit');
  const rss = () => Number(readFileSync(`/proc/${server.pid}/status`, 'utf8').match(/^VmRSS:\s+(\d+)/m)?.[1]);
  try {
    let ready = false;
    for (let attempt = 0; attempt < 30 && server.exitCode === null; attempt++) {
      try {
        ready = (await fetch(base + '/health/ready', { signal: AbortSignal.timeout(1500) })).ok;
      } catch {}
      if (ready) break;
      await delay(250);
    }
    assert.ok(ready, 'Isolated API did not start');
    const bearer = jwt.sign({ sub: actor, role: 'admin', pv: 0 }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
    const samples = [];
    const rssBeforeKiB = rss();
    let peakRssKiB = rssBeforeKiB;
    let bytes = 0;
    const monitor = setInterval(() => { peakRssKiB = Math.max(peakRssKiB, rss()); }, 10);
    try {
      for (let i = 0; i < 7; i++) {
        const start = performance.now();
        const response = await fetch(base + path, {
          headers: { Authorization: 'Bearer ' + bearer }, signal: AbortSignal.timeout(30000),
        });
        assert.equal(response.status, 200, path);
        const body = await response.text();
        samples.push(performance.now() - start);
        bytes = Buffer.byteLength(body);
        const result = JSON.parse(body);
        assert.equal(Array.isArray(result) ? result.length : result.total, expectedTotal);
      }
    } finally {
      clearInterval(monitor);
    }
    samples.sort((a, b) => a - b);
    return {
      bytes, medianMs: Math.round(samples[3]), maxMs: Math.round(samples.at(-1)),
      peakRssIncreaseKiB: peakRssKiB - rssBeforeKiB,
    };
  } finally {
    server.kill('SIGTERM');
    await exited;
  }
}

async function run() {
  for (const [legacy, page, total] of [
    [`/order/store/${store}`, `/order/store/${store}?page=1&limit=30`, 8000],
    [`/product/manage/store/${store}`, `/product/manage/store/${store}?page=1&limit=30`, 5000],
    ['/user?search=list-fixture-', '/user?search=list-fixture-&page=1&limit=30', 6000],
    [`/notifications/store/${store}`, `/notifications/store/${store}/page?limit=30`, 12000],
  ]) {
    console.log(JSON.stringify({ path: legacy, legacy: await measure(legacy, total), page: await measure(page, total) }));
  }
}

(process.argv[2] === 'seed' ? seed() : run()).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
