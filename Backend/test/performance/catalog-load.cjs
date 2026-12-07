const assert = require('node:assert/strict');
const { fork } = require('node:child_process');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { createServer, connect } = require('node:net');
const { setTimeout: sleep } = require('node:timers/promises');
const { Client } = require('pg');
const { createClient } = require('@keyv/redis');

assert.equal(process.env.PERF_SYNTHETIC, 'yes');
assert.match(process.env.DATABASE_NAME || '', /^codex_.*perf$/);
assert.ok(['127.0.0.1', 'localhost'].includes(process.env.DATABASE_HOST));
assert.ok(['127.0.0.1', 'localhost'].includes(process.env.REDIS_HOST));
for (const name of ['DATABASE_URL', 'REDIS_URL', 'DATABASE_MIGRATION_URL']) assert.equal(process.env[name], undefined);

function launchApi() {
  const { PostgresQueryRunner } = require('typeorm/driver/postgres/PostgresQueryRunner');
  const query = PostgresQueryRunner.prototype.query;
  let queries = 0;
  PostgresQueryRunner.prototype.query = function (...args) {
    queries++;
    return query.apply(this, args);
  };
  process.on('message', () => {
    global.gc();
    process.send({ memory: process.memoryUsage(), cpu: process.cpuUsage(), queries });
  });
  require('../../dist/main');
}

async function proxy(port, delayMs) {
  if (!delayMs) return { port, close() {} };
  const sockets = new Set();
  const server = createServer(client => {
    const upstream = connect(port, '127.0.0.1');
    sockets.add(client).add(upstream);
    for (const [from, to] of [[client, upstream], [upstream, client]]) {
      from.on('data', chunk => { setTimeout(() => { if (!to.destroyed) to.write(chunk); }, delayMs); });
      from.on('error', () => to.destroy());
      from.on('close', () => { sockets.delete(from); to.destroy(); });
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { port: server.address().port, close() {
    for (const socket of sockets) socket.destroy();
    server.close();
  } };
}

async function run() {
  const databasePort = Number(process.env.DATABASE_PORT);
  const redisPort = Number(process.env.REDIS_PORT);
  const db = new Client({
    host: process.env.DATABASE_HOST, port: databasePort, database: process.env.DATABASE_NAME,
    user: process.env.DATABASE_USER, password: process.env.DATABASE_PASS,
  });
  const redis = createClient({ socket: { host: process.env.REDIS_HOST, port: redisPort, reconnectStrategy: false } });
  const base = 'http://localhost:3907';
  const products = process.env.PERF_PRODUCT_DETAILS === 'yes';
  const mixed = process.env.PERF_MIXED === 'yes';
  const sweep = process.env.PERF_WRITE_SWEEP === 'yes';
  assert.ok(!sweep || (!mixed && !products), 'Select the write sweep separately');
  const repeats = mixed || sweep || process.env.PERF_COMPARE_LOCAL === 'yes';
  await db.connect();
  await redis.connect();
  try {
    const targets = [];
    for (const [label, size] of [['alpha', repeats ? 50 : 500], ['beta', 500]]) {
      const id = randomUUID();
      await db.query("INSERT INTO users (id,email,password,role) VALUES ($1,$2,'fixture','store_owner')", [id, id + '@example.test']);
      const shop = (await db.query('INSERT INTO stores (name,slug,"ownerId") VALUES ($1,$1,$2) RETURNING id', [id, id])).rows[0].id;
      if (products) {
        const category = (await db.query('INSERT INTO category(name, slug, "storeId") VALUES ($1,$1,$2) RETURNING id', [id, shop])).rows[0].id;
        const { rows } = await db.query(`INSERT INTO products(name, price, stock, description, "storeId", "categoryId")
          SELECT 'Item '||n, 1500, 3, repeat(' product description ',40), $1, $2
          FROM generate_series(1,1000) n RETURNING id`, [shop, category]);
        targets.push({ scope: `/store/by-slug/${id}`, item: rows[0].id });
        continue;
      }
      const page = (await db.query('INSERT INTO pages (title,slug,"storeId") VALUES ($1,$1,$2) RETURNING id', [label, shop])).rows[0].id;
      const { rows } = await db.query(`INSERT INTO components (type,config,"pageId","order")
        SELECT 'TEXT', jsonb_build_object('content',jsonb_build_object('text',$2 || repeat(' fixture ',30))),
        $1::uuid,n FROM generate_series(1,$3) n RETURNING id`, [page, label, size]);
      targets.push({ scope: `/component/page/${page}`, label, size, item: rows[0].id });
    }
    const request = async (index, samples, mode) => {
      const target = targets[index % targets.length];
      const start = performance.now();
      const signal = AbortSignal.timeout(10_000);
      try {
        const suffix = mode === 'filtered' ? '?productId=' + target.item : '';
        const response = await fetch(base + target.scope + suffix, { signal });
        const payload = await response.text();
        const body = JSON.parse(payload);
        let bytes = Buffer.byteLength(payload);
        let ok;
        if (products) {
          if (mode === 'legacy') {
            const direct = await fetch(`${base}/product/${target.item}`, { signal });
            bytes += Buffer.byteLength(await direct.text());
            assert.equal(direct.status, 401);
          }
          ok = body.products.length === (mode === 'legacy' ? 1000 : 1)
            && body.products.some(product => product.id === target.item && product.stock === 3);
        } else {
          ok = body.length === target.size && body[0].config.content.text.startsWith(target.label);
        }
        const elapsed = performance.now() - start;
        samples.push({ elapsed, ok: response.ok && ok, hit: response.headers.get('x-cache') === 'HIT', bytes, size: target.size });
      } catch {
        samples.push({ elapsed: performance.now() - start, ok: false, hit: false, size: target.size });
      }
    };

    const matrix = products ? [[0, 0, [10, 25]]]
      : mixed || sweep ? [[0, 0, [25]]]
      : repeats ? [[0, 0, [25, 100]], [4, 0, [25]], [1, 5, [25]]]
      : process.env.PERF_STEADY === 'yes'
      ? [[0, 0, [...Array(16).fill(25)]]]
      : [[0, 0, [10, 25, 50, 100]], [4, 0, [25]], [1, 5, [25]]];
    const trials = products ? ['legacy','filtered','filtered','legacy','filtered','legacy','legacy','filtered']
      : sweep ? ['off','redis','local','local','redis','off']
      : repeats ? ['off','redis','local','local','redis','off','redis','off','local','local','off','redis']
      : ['off', 'redis'];
    for (const [pgDelay, redisDelay, levels] of matrix) {
      const dbProxy = await proxy(databasePort, pgDelay);
      const redisProxy = await proxy(redisPort, redisDelay);
      try {
        for (const [trial, mode] of trials.entries()) {
          const enabled = mode === 'redis' || mode === 'local';
          // Give each variant a cold revision for the same component fixtures.
          if (repeats) await db.query('UPDATE components SET config = config WHERE "pageId" = ANY($1::uuid[])',
            [targets.map(target => target.scope.split('/').at(-1))]);
          const child = fork(__filename, ['api'], {
            execArgv: ['--expose-gc'],
            env: { ...process.env, PORT: '3907', DATABASE_PORT: String(dbProxy.port), REDIS_PORT: String(redisProxy.port),
              CATALOG_CACHE_ENABLED: String(enabled), CATALOG_LOCAL_CACHE_ENABLED: String(mode === 'local') },
            stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
          });
          const stopped = once(child, 'exit');
          const metrics = () => {
            const output = once(child, 'message').then(([data]) => data);
            child.send('metrics');
            return output;
          };
          try {
            let ready = false;
            for (let i = 0; i < 50; i++) {
              const result = await fetch(base + '/health/ready').catch(() => undefined);
              if (result?.ok) { ready = true; break; }
              await sleep(200);
            }
            assert.ok(ready, 'Local benchmark API timed out during startup');
            const warmups = [];
            for (let i = 0; i < 10; i++) await request(i, warmups, mode);
            assert.ok(warmups.every(measure => measure.ok));
            const levelsWithShares = levels.flatMap(clients => (sweep ? [0,10,30,60] : [null])
              .map(share => ({ clients, share })));
            for (const { clients, share } of levelsWithShares) {
              const groupWarmups = sweep ? [] : warmups;
              if (sweep) {
                await db.query('UPDATE components SET config = config WHERE id = ANY($1::uuid[])',
                  [targets.map(target => target.item)]);
                for (let i = 0; i < 10; i++) await request(i, groupWarmups, mode);
                assert.ok(groupWarmups.every(measure => measure.ok));
              }
              const before = await metrics();
              const startRedis = await redisStats(redis);
              const measurements = [];
              const writes = [];
              let pool = 0;
              let locks = 0;
              const timer = setInterval(async () => {
                const r = await db.query(`SELECT count(*) AS total, count(*) FILTER (WHERE wait_event_type='Lock') AS locks
                  FROM pg_stat_activity WHERE datname=current_database()`).catch(() => undefined);
                if (r) {
                  pool = Math.max(pool, Number(r.rows[0].total));
                  locks = Math.max(locks, Number(r.rows[0].locks));
                }
              }, 70);
              const start = performance.now();
              try {
                await Promise.all(Array.from({length:clients}, (_, i) => (async () => {
                  for (let n = 0; n < (sweep ? 12 : 3); n++) {
                    const seq = n*clients+i;
                    const sweepWrite = sweep && seq*37%100 < share;
                    if (sweepWrite || (mixed && (i === 0 || (i === 1 && n === 0)))) {
                      const writeStart = performance.now();
                      const target = targets[sweep ? seq%targets.length : i];
                      const revision = sweep ? trial*300+seq : trial*3+n;
                      await db.query(`UPDATE components SET config = jsonb_set(config, '{revision}', to_jsonb($2::int))
                        WHERE id = $1`, [target.item, revision]);
                      writes.push(performance.now() - writeStart);
                    }
                    if (!sweepWrite) await request(i + n, measurements, mode);
                  }
                })()));
              } finally { clearInterval(timer); }
              const duration = performance.now() - start;
              const endRedis = await redisStats(redis);
              const after = await metrics();
              const times = measurements.map(item => item.elapsed).sort((a,b) => a-b);
              const quantile = p => +times[Math.ceil(times.length*p)-1].toFixed(1);
              const cpuMs = (after.cpu.user + after.cpu.system - before.cpu.user - before.cpu.system) / 1000;
              const mib = bytes => +(bytes / 1_048_576).toFixed(1);
              const bySize = sweep ? targets.map(({ size }) => {
                const group = measurements.filter(item => item.size === size);
                const values = group.map(item => item.elapsed).sort((a,b) => a-b);
                return { size, requests: group.length, hits: group.filter(item => item.hit).length,
                  errors: group.filter(item => !item.ok).length, p95: values[Math.ceil(values.length*.95)-1] };
              }) : undefined;
              console.log(JSON.stringify({
                enabled, mode, trial, pgDelay, redisDelay, clients, requests: times.length,
                p50: quantile(.50), p95: quantile(.95), p99: quantile(.99), rps: +(times.length * 1000/duration).toFixed(1),
                errors: measurements.filter(item => !item.ok).length, hits: measurements.filter(item => item.hit).length,
                cpuMs: +cpuMs.toFixed(1), rssMiB: mib(after.memory.rss), heapMiB: mib(after.memory.heapUsed),
                pool, locks, pgQueries: after.queries - before.queries,
                responseBytes: measurements.reduce((total, item) => total + (item.bytes ?? 0), 0),
                redisCommands: endRedis.commands - startRedis.commands - 1,
                redisTrafficBytes: endRedis.traffic - startRedis.traffic,
                redisMemoryBytes: endRedis.memory, coldMs: +groupWarmups[0].elapsed.toFixed(1),
                ...(sweep ? { share, writes:writes.length, writeMaxMs:writes.length ? Math.max(...writes) : null, bySize } : {}),
                ...(mixed ? { writes: writes.length, writeMaxMs: +Math.max(...writes).toFixed(1) } : {}),
              }));
            }
          } finally { child.kill('SIGTERM'); await stopped; }
        }
      } finally { dbProxy.close(); redisProxy.close(); }
    }
  } finally { await redis.quit(); await db.end(); }
}

async function redisStats(redis) {
  const info = await redis.info();
  const value = key => Number(new RegExp(`^${key}:(\\d+)`, 'm').exec(info)[1]);
  return {
    commands: value('total_commands_processed'),
    traffic: value('total_net_input_bytes') + value('total_net_output_bytes'),
    memory: value('used_memory'),
  };
}

if (process.argv[2] === 'api') launchApi();
else run().catch(error => { console.error(error); process.exitCode = 1; });
