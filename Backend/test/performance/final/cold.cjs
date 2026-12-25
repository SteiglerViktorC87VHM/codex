const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
const { createRequire } = require('node:module');
const mod = createRequire(process.cwd() + '/package.json');
assert.equal(process.env.PERF_SYNTHETIC, 'yes');
assert.equal(process.env.REDIS_HOST, '127.0.0.1');
assert.equal(process.env.REDIS_PORT, '26429');
assert(!process.env.REDIS_URL);
const { CatalogCache } = mod('./dist/modules/catalog-cache.js');
async function trial(local, lag) {
  process.env.CATALOG_LOCAL_CACHE_ENABLED = String(local);
  const scope = '/component/page/' + randomUUID();
  const stamp = { epoch: randomUUID(), revision: randomUUID() };
  const version = { query: async () => [stamp] };
  const pair = [new CatalogCache(version), new CatalogCache(version)];
  let loads = 0,
    hits = 0;
  try {
    await Promise.all(
      pair.map((c) =>
        c.read(
          scope + '/warm',
          async () => [],
          () => {},
        ),
      ),
    );
    const start = performance.now();
    const rows = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        pair[i % 2].read(
          scope,
          async () => {
            loads++;
            await sleep(lag);
            return [{ value: 'current' }];
          },
          () => hits++,
        ),
      ),
    );
    assert(rows.every((x) => x[0].value === 'current'));
    console.log(
      JSON.stringify({
        local,
        lag,
        loads,
        hits,
        elapsed: performance.now() - start,
      }),
    );
    if (lag < 140) {
      assert.equal(loads, 1);
      assert.equal(hits, 11);
    } else {
      assert(loads > 1);
      assert.equal(hits, 0);
    }
  } finally {
    for (const c of pair) c.onModuleDestroy();
  }
}
(async () => {
  for (const local of [false, true])
    for (const lag of [0, 110, 240]) await trial(local, lag);
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
