require('./pool.cjs');
// Loaded only inside a dedicated benchmark process. No parameter or SQL logging.
const {
  monitorEventLoopDelay,
  PerformanceObserver,
} = require('node:perf_hooks');
const {
  PostgresQueryRunner,
} = require('typeorm/driver/postgres/PostgresQueryRunner');
const { CatalogCache } = require('../../../dist/modules/catalog-cache');
const loop = monitorEventLoopDelay({ resolution: 10 });
loop.enable();
let sql = 0,
  sqlMs = 0,
  slow = 0,
  longest = 0,
  pool,
  cache,
  gc = 0,
  gcMs = 0,
  evicted = 0,
  expired = 0,
  peakWait = 0,
  peakBusy = 0;
new PerformanceObserver((l) => {
  for (const r of l.getEntries()) {
    gc++;
    gcMs += r.duration;
  }
}).observe({ entryTypes: ['gc'] });
const orig = PostgresQueryRunner.prototype.query;
PostgresQueryRunner.prototype.query = async function (...args) {
  const a = performance.now();
  pool = this.driver.master;
  sql++;
  try {
    const p = orig.apply(this, args);
    peakWait = Math.max(peakWait, pool.waitingCount);
    peakBusy = Math.max(peakBusy, pool.totalCount - pool.idleCount);
    return await p;
  } finally {
    const ms = performance.now() - a;
    sqlMs += ms;
    longest = Math.max(ms, longest);
    if (ms >= 100) slow++;
  }
};
const read = CatalogCache.prototype.read,
  forget = CatalogCache.prototype.forget;
CatalogCache.prototype.read = function (...args) {
  cache = this;
  return read.apply(this, args);
};
CatalogCache.prototype.forget = function (k, v) {
  if (v.expiresAt <= Date.now()) expired++;
  else if (this.localEntries.size > 128 || this.localBytes > 8388608) evicted++;
  return forget.call(this, k, v);
};
process.on('message', (msg) => {
  if (msg !== 'metrics') return;
  process.send({
    sql,
    sqlMs,
    slow,
    longest,
    gc,
    gcMs,
    cpu: process.cpuUsage(),
    mem: process.memoryUsage(),
    loopP99: loop.percentile(99) / 1e6,
    loopMax: loop.max / 1e6,
    pool: pool && {
      max: pool.options.max,
      connected: pool.totalCount,
      idle: pool.idleCount,
      waiting: pool.waitingCount,
      peakWait,
      peakBusy,
    },
    cache: cache && {
      ...cache.diagnostics,
      entries: cache.localEntries.size,
      payload: cache.localBytes,
      evicted,
      expired,
    },
  });
  loop.reset();
  peakWait = peakBusy = longest = 0;
});
require('../../../dist/main');
