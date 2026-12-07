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
for (const key of ['DATABASE_URL', 'REDIS_URL', 'DATABASE_MIGRATION_URL']) assert.equal(process.env[key], undefined);
assert.equal(process.env.STRIPE_SECRET_KEY, 'sk_test_local_placeholder');

const physical = process.env.PERF_DOCKER_OUTAGES === 'yes';
const containers = { postgres:'codex-p27-outage-pg', redis:'codex-p27-outage-redis' };
function docker(...args) {
  return execFileSync('docker', args, { timeout:20_000, encoding:'utf8' }).trim();
}
if (physical) {
  assert.equal(process.env.DATABASE_NAME,'codex_phase15p27physicalperf');
  assert.equal(docker('port',containers.postgres,'5432'),`127.0.0.1:${process.env.DATABASE_PORT}`);
  assert.equal(docker('port',containers.redis,'6379'),`127.0.0.1:${process.env.REDIS_PORT}`);
}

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
  const probePath = '/system-settings';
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
    let phase = 'baseline';
    const liveStatuses = [];
    const trafficByPhase = {};
    const traffic = Array.from({length:6}, (_,client) => (async () => {
      while (sampling) {
        const atStart = phase;
        const path = client === 0 ? '/health/live' : probePath;
        const replica = client === 0 ? 1 : client % 2;
        const started = performance.now();
        const sample = await hit(replica,path).catch(error => ({
          status:0,ms:Math.round(performance.now()-started),
          timeout:['TimeoutError','AbortError'].includes(error.name),
        }));
        if (client === 0) liveStatuses.push(sample.status);
        else (trafficByPhase[atStart] ??= []).push({ replica,status:sample.status,ms:sample.ms,timeout:sample.timeout });
        await delay(50);
      }
    })());
    const login = index => hit(index,'/auth/login',{method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email:'dependency-only@example.test',password:'unused'}),
    });
    let containerResults;
    try {
      await delay(300);
      phase = 'postgres-stall';
      switchProxy('stall');
      const stalled = await Promise.all(Array.from({length:24},(_,i) => hit(i%2,'/health/ready')));
      assert.ok(stalled.every(result => result.status===503 && result.body.checks.postgres==='down'));
      const repeated = await hit(0,'/health/ready');
      assert.equal(repeated.status,503);
      switchProxy('normal');
      const afterStall = await Promise.all([waitReady(0),waitReady(1)]);

      phase = 'postgres-disconnect';
      switchProxy('drop');
      const dropped = await Promise.all([hit(0,'/health/ready'),hit(1,'/health/ready')]);
      assert.ok(dropped.every(result => result.status===503 && result.body.checks.postgres==='down'));
      switchProxy('normal');
      const afterDrop = await Promise.all([waitReady(0),waitReady(1)]);

      phase = 'redis-pause';
      await redis.sendCommand(['CLIENT','PAUSE','2400','ALL']);
      let limiter;
      let paused;
      try {
        [paused, limiter] = await Promise.all([
          hit(0,'/health/ready'),
          login(1),
        ]);
        assert.equal(paused.status,503);
        assert.equal(paused.body.checks.redis,'down');
        assert.equal(limiter.status,503);
      } finally { await redis.sendCommand(['CLIENT','UNPAUSE']); }
      const afterRedis = await Promise.all([waitReady(0),waitReady(1)]);

      phase = 'replica-restart';
      await stop(first.child);
      assert.equal((await hit(1,'/health/ready')).status,200);
      const restarted = await launch(0);
      if (physical) {
        // The script's inspection client has no role during the actual Redis restart.
        await redis.quit();
        containerResults = {};
        for (const [service,name] of Object.entries(containers)) {
          phase = `${service}-stopped`;
          docker('stop','--timeout','3',name);
          let unavailable;
          let refused;
          try {
            unavailable = await Promise.all([0,1].map(replica => hit(replica,'/health/ready')));
            assert.ok(unavailable.every(sample => sample.status === 503 && sample.body.checks[service] === 'down'));
            if (service === 'redis') {
              refused = await login(1);
              assert.equal(refused.status,503);
            }
            await delay(350);
          } finally {
            phase = `${service}-recovery`;
            const started = performance.now();
            docker('start',name);
            const ready = await Promise.all([waitReady(0),waitReady(1)]);
            containerResults[service] = { restartAndReadyMs: Math.round(performance.now()-started),
              unavailableMs:unavailable?.map(result => result.ms), authClosedMs:refused?.ms, ready,
              after:await Promise.all([0,1].map(replica => hit(replica,probePath).then(({status,ms}) => ({status,ms})))) };
            assert.ok(containerResults[service].after.every(result => result.status===200));
          }
        }
      }
      phase = 'recovered';
      await delay(500);
      assert.ok(liveStatuses.every(status=>status===200));
      assert.ok(trafficByPhase.recovered.every(sample=>sample.status===200));
      console.log(JSON.stringify({ postgresStallReadyMs: Math.max(...stalled.map(r=>r.ms)), repeatedStallMs:repeated.ms,
        afterStall,postgresDropReadyMs:dropped.map(r=>r.ms),afterDrop,redisReadyMs:paused.ms,
        redisLoginMs:limiter.ms,afterRedis,restartMs:restarted.readyMs,successfulLivenessRequests:liveStatuses.length,
        containerResults,trafficByPhase }));
    } finally { sampling=false; await Promise.all(traffic); }
  } finally {
    await Promise.all([...children].map(stop));
    for (const {client,server} of connections) { client.destroy(); server.destroy(); }
    proxy.close();
    if (redis.isOpen) await redis.quit();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
