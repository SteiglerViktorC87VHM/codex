const assert = require('node:assert/strict');
const { execFileSync, fork } = require('node:child_process');
const { once } = require('node:events');
const { createServer, connect } = require('node:net');
const { setTimeout: delay } = require('node:timers/promises');
const { createClient } = require('@keyv/redis');

assert.equal(process.env.PERF_SYNTHETIC, 'yes');
assert.match(process.env.DATABASE_NAME ?? '', /^codex_phase15[a-z0-9_]*perf$/);
for (const key of ['DATABASE_HOST', 'REDIS_HOST', 'SMTP_HOST']) {
  assert.ok(['127.0.0.1', 'localhost'].includes(process.env[key]));
}
for (const key of ['DATABASE_URL', 'REDIS_URL', 'DATABASE_MIGRATION_URL'])
  assert.equal(process.env[key], undefined);
assert.equal(process.env.STRIPE_SECRET_KEY, 'sk_test_local_placeholder');

assert.match(process.env.DATABASE_NAME, /^codex_phase15v26(?:r[0-9]+)?perf$/);
assert.equal(process.env.REDIS_PORT, '26429');
async function run() {
  let mode = 'normal';
  const connections = new Set();
  const proxy = createServer((client) => {
    if (mode === 'drop') {
      client.destroy();
      return;
    }
    const server = connect(Number(process.env.DATABASE_PORT), '127.0.0.1');
    const pair = { client, server };
    connections.add(pair);
    for (const [a, b] of [
      [client, server],
      [server, client],
    ]) {
      a.on('error', () => b.destroy());
      a.on('close', () => {
        connections.delete(pair);
        b.destroy();
      });
    }
    client.pipe(server);
    server.pipe(client);
    if (mode === 'stall') server.pause();
  });
  const switchProxy = (next) => {
    mode = next;
    for (const { client, server } of connections) {
      if (mode === 'stall') server.pause();
      else if (mode === 'drop') {
        server.destroy();
        client.destroy();
      } else server.resume();
    }
  };
  const probePath = '/system-settings';
  const db = new (require('pg').Client)({
    host: '127.0.0.1',
    port: 25432,
    database: process.env.DATABASE_NAME,
    user: process.env.DATABASE_USER,
    password: process.env.DATABASE_PASS,
  });
  await db.connect();
  const id = async (sql, params) => (await db.query(sql, params)).rows[0].id;
  const owner = await id(
    "insert into users(email,password,role) values('fault@example.test','fixture','store_owner') returning id",
  );
  const shop = await id(
    `insert into stores(name,slug,"ownerId") values('fault','fault',$1) returning id`,
    [owner],
  );
  const cat = await id(
    `insert into category(name,slug,"storeId") values('fault','fault',$1) returning id`,
    [shop],
  );
  const item = await id(
    `insert into products(name,price,stock,"categoryId","storeId") values('fault',123,5,$2,$1) returning id`,
    [shop, cat],
  );
  const key = require('crypto').randomUUID();
  const checkout = async (i) =>
    hit(i, '/order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify({
        store_id: shop,
        customerEmail: 'guest@example.test',
        customerName: 'Fixture',
        city: 'Pecs',
        address: 'Minta 1',
        phone: '123456789',
        shippingZip: '1234',
        total: 123,
        paymentMethod: 'cash',
        items: [
          {
            product_id: item,
            product_name: 'fault',
            quantity: 1,
            unit_price: 123,
          },
        ],
      }),
    });
  const redis = createClient({
    socket: {
      host: process.env.REDIS_HOST,
      port: Number(process.env.REDIS_PORT),
      reconnectStrategy: false,
    },
  });
  redis.on('error', () => {});
  const children = new Set();
  const addresses = [4075, 4076].map((port) => `http://127.0.0.1:${port}`);
  const hit = async (index, route, options) => {
    const start = performance.now();
    const response = await fetch(addresses[index] + route, {
      ...options,
      signal: AbortSignal.timeout(7200),
    });
    return {
      status: response.status,
      body: await response.json(),
      ms: Math.round(performance.now() - start),
    };
  };
  const waitReady = async (index) => {
    const start = performance.now();
    while (performance.now() - start < 12_000) {
      const current = await hit(index, '/health/ready').catch(() => undefined);
      if (current?.status === 200) return Math.round(performance.now() - start);
      await delay(50);
    }
    throw new Error('Backend failed to regain readiness');
  };
  const launch = async (index) => {
    const child = fork('dist/main.js', [], {
      env: {
        ...process.env,
        PORT: new URL(addresses[index]).port,
        DATABASE_PORT: String(proxy.address().port),
        CATALOG_CACHE_ENABLED: 'true',
        CATALOG_LOCAL_CACHE_ENABLED: 'true',
        SWAGGER_ENABLED: 'false',
      },
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    });
    children.add(child);
    child.once('exit', () => children.delete(child));
    return { child, readyMs: await waitReady(index) };
  };
  const stop = async (child) => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, 'exit');
    child.kill('SIGTERM');
    await Promise.race([
      exited,
      delay(5000, undefined, { ref: false }).then(() => child.kill('SIGKILL')),
    ]);
  };
  try {
    proxy.listen(0, '127.0.0.1');
    await once(proxy, 'listening');
    await redis.connect();
    const first = await launch(0);
    await launch(1);

    // Keep an ordinary request stream active across each dependency fault.
    const t0 = performance.now();
    let sampling = true;
    let phase = 'baseline';
    const liveStatuses = [];
    const trafficByPhase = {};
    const traffic = Array.from({ length: 6 }, (_, client) =>
      (async () => {
        while (sampling) {
          const atStart = phase;
          const path = client === 0 ? '/health/live' : probePath;
          const replica = client === 0 ? 1 : client % 2;
          const started = performance.now();
          const sample = await hit(replica, path).catch((error) => ({
            status: 0,
            ms: Math.round(performance.now() - started),
            timeout: ['TimeoutError', 'AbortError'].includes(error.name),
          }));
          if (client === 0) liveStatuses.push(sample.status);
          else
            (trafficByPhase[atStart] ??= []).push({
              at: Math.round(started - t0),
              replica,
              status: sample.status,
              ms: sample.ms,
              timeout: sample.timeout,
            });
          await delay(50);
        }
      })(),
    );
    const login = (index) =>
      hit(index, '/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'dependency-only@example.test',
          password: 'unused',
        }),
      });
    const containerResults = {};

    try {
      await delay(300);
      phase = 'delay90';
      for (let i = 0; i < 6; i++) {
        switchProxy('stall');
        await delay(90);
        switchProxy('normal');
        await delay(60);
      }
      phase = 'postgres-stall';
      switchProxy('stall');
      const stalled = await Promise.all(
        Array.from({ length: 24 }, (_, i) => hit(i % 2, '/health/ready')),
      );
      assert.ok(
        stalled.every(
          (result) =>
            result.status === 503 && result.body.checks.postgres === 'down',
        ),
      );
      const repeated = await hit(0, '/health/ready');
      assert.equal(repeated.status, 503);
      switchProxy('normal');
      const afterStall = await Promise.all([waitReady(0), waitReady(1)]);

      phase = 'postgres-disconnect';
      switchProxy('drop');
      const dropped = await Promise.all([
        hit(0, '/health/ready'),
        hit(1, '/health/ready'),
      ]);
      assert.ok(
        dropped.every(
          (result) =>
            result.status === 503 && result.body.checks.postgres === 'down',
        ),
      );
      switchProxy('normal');
      const afterDrop = await Promise.all([waitReady(0), waitReady(1)]);

      phase = 'redis-pause';
      await redis.sendCommand(['CLIENT', 'PAUSE', '2400', 'ALL']);
      let limiter;
      let paused;
      try {
        [paused, limiter] = await Promise.all([
          hit(0, '/health/ready'),
          login(1),
        ]);
        assert.equal(paused.status, 503);
        assert.equal(paused.body.checks.redis, 'down');
        assert.equal(limiter.status, 503);
      } finally {
        await redis.sendCommand(['CLIENT', 'UNPAUSE']);
      }
      const afterRedis = await Promise.all([waitReady(0), waitReady(1)]);

      phase = 'both';
      switchProxy('drop');
      await redis.sendCommand(['CLIENT', 'PAUSE', '2000', 'ALL']);
      const [both, interrupted] = await Promise.all([
        hit(0, '/health/ready'),
        checkout(1).catch(() => ({ status: 0 })),
      ]);
      assert.equal(both.status, 503);
      assert.equal(interrupted.status, 503);
      assert.equal(interrupted.body.code, 'DEPENDENCY_UNAVAILABLE');
      assert.deepEqual(Object.keys(interrupted.body).sort(), ['code', 'message', 'statusCode']);
      switchProxy('normal');
      await redis.sendCommand(['CLIENT', 'UNPAUSE']);
      const afterBoth = await Promise.all([waitReady(0), waitReady(1)]);
      const retry = await checkout(1),
        repeat = await checkout(0);
      assert.equal(retry.status, 201);
      assert.equal(repeat.body.id, retry.body.id);
      const business = (
        await db.query(
          `select (select count(*)::int from orders) orders,(select count(*)::int from checkout_attempts) attempts,(select count(*)::int from order_items) items,(select stock from products) stock,(select count(*)::int from orders where invoice_provider_document_id is not null) invoices`,
        )
      ).rows[0];
      assert.deepEqual(business, {
        orders: 1,
        attempts: 1,
        items: 1,
        stock: 4,
        invoices: 0,
      });
      phase = 'replica-restart';
      await stop(first.child);
      assert.equal((await hit(1, '/health/ready')).status, 200);
      const restartAt = performance.now();
      const restarted = await launch(0);
      const restartTotal = performance.now() - restartAt;
      phase = 'recovered';
      await delay(500);
      assert.ok(liveStatuses.every((status) => status === 200));
      assert.ok(
        trafficByPhase.recovered.every((sample) => sample.status === 200),
      );
      console.log(
        JSON.stringify({
          postgresStallReadyMs: Math.max(...stalled.map((r) => r.ms)),
          repeatedStallMs: repeated.ms,
          afterStall,
          postgresDropReadyMs: dropped.map((r) => r.ms),
          afterDrop,
          redisReadyMs: paused.ms,
          redisLoginMs: limiter.ms,
          afterRedis,
          restartTotal,
          restartMs: restarted.readyMs,
          successfulLivenessRequests: liveStatuses.length,
          sha: execFileSync('git', ['rev-parse', 'HEAD'], {
            encoding: 'utf8',
          }).trim(),
          both,
          afterBoth,
          business,
          interrupted: interrupted.status,
          interruptedCode: interrupted.body.code,
          retry: retry.status,
          repeated: repeat.status,
          liveStatuses,
          trafficByPhase,
        }),
      );
    } finally {
      sampling = false;
      await Promise.all(traffic);
    }
  } finally {
    await db.end();
    await Promise.all([...children].map(stop));
    for (const { client, server } of connections) {
      client.destroy();
      server.destroy();
    }
    proxy.close();
    if (redis.isOpen) await redis.quit();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
