const assert = require('node:assert/strict');
const { fork } = require('node:child_process');
const { once } = require('node:events');
const { createServer, connect } = require('node:net');
const { setTimeout: delay } = require('node:timers/promises');
const { createClient } = require('@keyv/redis');

assert.equal(process.env.PERF_SYNTHETIC, 'yes');
assert.match(process.env.DATABASE_NAME ?? '', /^codex_phase15[a-z0-9_]*perf$/);
for (const key of ['DATABASE_HOST', 'REDIS_HOST', 'SMTP_HOST']) {
  assert.ok(['127.0.0.1', 'localhost'].includes(process.env[key]));
}
for (const key of ['DATABASE_URL', 'REDIS_URL', 'DATABASE_MIGRATION_URL']) assert.equal(process.env[key], undefined);
assert.equal(process.env.STRIPE_SECRET_KEY, 'sk_test_local_placeholder');

async function run() {
  let mode = 'normal';
  const connections = new Set();
  const proxy = createServer(client => {
    if (mode === 'drop') { client.destroy(); return; }
    const server = connect(Number(process.env.DATABASE_PORT), '127.0.0.1');
    const pair = { client, server };
    connections.add(pair);
    for (const [a,b] of [[client,server],[server,client]]) {
      a.on('error', () => b.destroy());
      a.on('close', () => { connections.delete(pair); b.destroy(); });
    }
    client.pipe(server);
    server.pipe(client);
    if (mode === 'stall') server.pause();
  });
  const switchProxy = next => {
    mode = next;
    for (const { client, server } of connections) {
      if (mode === 'stall') server.pause();
      else if (mode === 'drop') { server.destroy(); client.destroy(); }
      else server.resume();
    }
  };
  const redis = createClient({ socket: { host: process.env.REDIS_HOST, port: Number(process.env.REDIS_PORT), reconnectStrategy: false } });
  redis.on('error', () => {});
  const children = new Set();
  const addresses = [4075,4076].map(port => `http://127.0.0.1:${port}`);
  const hit = async (index, route, options) => {
    const start = performance.now();
    const response = await fetch(addresses[index]+route,{ ...options, signal: AbortSignal.timeout(7200) });
    return { status:response.status, body:await response.json(), ms:Math.round(performance.now()-start) };
  };
  const waitReady = async index => {
    const start = performance.now();
    while (performance.now()-start < 12_000) {
      const current = await hit(index,'/health/ready').catch(() => undefined);
      if (current?.status === 200) return Math.round(performance.now()-start);
      await delay(50);
    }
    throw new Error('Backend failed to regain readiness');
  };
  const launch = async index => {
    const child = fork('dist/main.js', [], {
      env:{ ...process.env,PORT:new URL(addresses[index]).port,DATABASE_PORT:String(proxy.address().port),
        CATALOG_CACHE_ENABLED:'true',CATALOG_LOCAL_CACHE_ENABLED:'true',SWAGGER_ENABLED:'false' },
      stdio:['ignore','ignore','inherit','ipc'],
    });
    children.add(child);
    child.once('exit', () => children.delete(child));
    return { child, readyMs: await waitReady(index) };
  };
  const stop = async child => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child,'exit');
    child.kill('SIGTERM');
    await Promise.race([exited,delay(5000,undefined,{ref:false}).then(() => child.kill('SIGKILL'))]);
  };
  try {
    proxy.listen(0,'127.0.0.1');
    await once(proxy,'listening');
    await redis.connect();
    const first = await launch(0);
    await launch(1);

    // Keep an ordinary request stream active across each dependency fault.
    let sampling = true;
    const liveStatuses=[];
    const traffic=(async () => {
      while (sampling) {
        const sample=await hit(1,'/health/live').catch(() => ({status:0}));
        liveStatuses.push(sample.status);
        await delay(40);
      }
    })();
    try {
      switchProxy('stall');
      const stalled = await Promise.all(Array.from({length:24},(_,i) => hit(i%2,'/health/ready')));
      assert.ok(stalled.every(result => result.status===503 && result.body.checks.postgres==='down'));
      const repeated = await hit(0,'/health/ready');
      assert.equal(repeated.status,503);
      switchProxy('normal');
      const afterStall = await Promise.all([waitReady(0),waitReady(1)]);

      switchProxy('drop');
      const dropped = await Promise.all([hit(0,'/health/ready'),hit(1,'/health/ready')]);
      assert.ok(dropped.every(result => result.status===503 && result.body.checks.postgres==='down'));
      switchProxy('normal');
      const afterDrop = await Promise.all([waitReady(0),waitReady(1)]);

      await redis.sendCommand(['CLIENT','PAUSE','2400','ALL']);
      let limiter;
      let paused;
      try {
        [paused, limiter] = await Promise.all([
          hit(0,'/health/ready'),
          hit(1,'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({email:'dependency-only@example.test',password:'unused'})}),
        ]);
        assert.equal(paused.status,503);
        assert.equal(paused.body.checks.redis,'down');
        assert.equal(limiter.status,503);
      } finally { await redis.sendCommand(['CLIENT','UNPAUSE']); }
      const afterRedis = await Promise.all([waitReady(0),waitReady(1)]);

      await stop(first.child);
      assert.equal((await hit(1,'/health/ready')).status,200);
      const restarted = await launch(0);
      assert.ok(liveStatuses.every(status=>status===200));
      console.log(JSON.stringify({ postgresStallReadyMs: Math.max(...stalled.map(r=>r.ms)), repeatedStallMs:repeated.ms,
        afterStall,postgresDropReadyMs:dropped.map(r=>r.ms),afterDrop,redisReadyMs:paused.ms,
        redisLoginMs:limiter.ms,afterRedis,restartMs:restarted.readyMs,successfulLivenessRequests:liveStatuses.length }));
    } finally { sampling=false; await traffic; }
  } finally {
    await Promise.all([...children].map(stop));
    for (const {client,server} of connections) { client.destroy(); server.destroy(); }
    proxy.close();
    if (redis.isOpen) await redis.quit();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
