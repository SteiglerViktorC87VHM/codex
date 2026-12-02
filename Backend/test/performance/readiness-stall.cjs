const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
require('reflect-metadata');

// Exercise the actual Nest provider with a transport that never answers its first query.
async function run() {
  const { HealthModule } = require(resolve(process.env.PERF_READINESS_ENTRY || 'dist/modules/health/health.module.js'));
  const [Readiness] = Reflect.getMetadata('providers', HealthModule);
  const stalled = Promise.withResolvers();
  let requests = 0;
  const readiness = new Readiness({
    query: () => (++requests === 1 ? stalled.promise : Promise.resolve([])),
  });
  readiness.redis = { isReady: true, isOpen: false, ping: async () => 'PONG' };
  const expected = process.argv[2];
  try {
    assert.equal((await readiness.check()).status, 'unavailable');
    const pending = readiness.postgresProbe;
    let settled = false;
    void pending.then(() => { settled = true; });
    let pendingReactions = 0;
    const then = pending.then.bind(pending);
    pending.then = (...args) => {
      if (!settled) pendingReactions++;
      return then(...args);
    };
    await delay(0);
    global.gc();
    const before = process.memoryUsage().heapUsed;
    const start = performance.now();
    const probes = 6000;
    for (let i = 0; i < probes; i += 1000) {
      const results = await Promise.all(Array.from({ length: 1000 }, () => readiness.check()));
      assert.ok(results.every(result => result.checks.postgres === 'down'));
    }
    const durationMs = Math.round(performance.now() - start);
    global.gc();
    const heapDeltaBytes = process.memoryUsage().heapUsed - before;
    assert.equal(requests, 1);
    if (expected !== undefined) assert.equal(pendingReactions, Number(expected));
    stalled.resolve([]);
    await delay(0);
    assert.equal((await readiness.check()).status, 'ready');
    console.log(JSON.stringify({ probes, pendingReactions, durationMs, heapDeltaBytes, requestsAfterRecovery: requests }));
  } finally { readiness.onModuleDestroy(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
