// One authorized, read-only staging step. Node >=22, no npm dependencies.
const fs = require('node:fs'),
  assert = require('node:assert/strict');
const { setTimeout: sleep } = require('node:timers/promises');
const steps = [10, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 20000];
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function validate(c) {
  const url = new URL(c.base);
  assert(
    url.protocol === 'https:' &&
      url.origin === c.base &&
      url.hostname === c.authorizedHost &&
      !url.port,
  );
  assert(
    c.ownerApproved === true &&
      c.syntheticOnly === true &&
      c.providerApproved === true &&
      c.budgetChecked === true,
  );
  assert(/^[a-f0-9]{40}$/.test(c.commit) && ['A', 'B', 'C'].includes(c.mode));
  assert(Number.isInteger(c.repeat) && c.repeat > 0);
  for (const k of ['maxRequests', 'maxBytes', 'maxVU', 'vu'])
    assert(Number.isSafeInteger(c[k]) && c[k] > 0);
  assert(steps.includes(c.vu) && c.vu <= c.maxVU);
  assert(
    c.vu < 10000 ||
      c.highLoadApproval === c.authorizedHost + '/' + c.vu + '/' + c.commit,
  );
  assert(c.stores.length === 2 && c.stores[0].id !== c.stores[1].id);
  c.stores.forEach((s) =>
    assert(
      uuid.test(s.id) && uuid.test(s.page) && /^[\w.-]{60,8192}$/.test(s.token),
    ),
  );
  assert(c.region && c.plan && c.costCap && c.generator);
  const prev = steps.indexOf(c.vu) - 1;
  if (prev >= 0) {
    const p = JSON.parse(fs.readFileSync(c.previous, 'utf8'));
    assert(
      p.pass &&
        p.vu === steps[prev] &&
        p.mode === c.mode &&
        p.base === c.base &&
        p.commit === c.commit &&
        p.repeat === c.repeat &&
        c.headroomReviewed === true,
    );
  }
}
async function run(c, path) {
  validate(c);
  const csv = fs.createWriteStream(path + '.csv', { flags: 'wx' });
  await require('node:events').once(csv, 'open');
  const meta = Object.fromEntries(
    [
      'base',
      'commit',
      'mode',
      'repeat',
      'vu',
      'region',
      'plan',
      'generator',
      'costCap',
      'maxRequests',
      'maxBytes',
    ].map((k) => [k, c[k]]),
  );
  const stores = c.stores;
  const targets = stores.map((s) => [
    '/product/store/' + s.id,
    '/page/store/' + s.id,
    '/component/page/' + s.page,
  ]);
  let active = 0,
    peak = 0,
    calls = 0,
    bad = 0,
    bytes = 0,
    stop = '',
    start = 0,
    stableBad = 0,
    stable = 0;
  const warm = c.vu === 100 ? 60 : 15,
    seconds = c.vu === 100 ? 300 : 60;
  const latency = [[], [], []],
    utc = new Date(),
    cpu = process.cpuUsage();
  csv.write(
    'phase,ms,vu,endpoint,latency,status,bytes,cache,bad,timeout,active\n',
  );
  async function get(v, k, phase) {
    if (stop) return;
    if (calls >= c.maxRequests || bytes >= c.maxBytes) {
      stop = 'budget';
      return;
    }
    const a = performance.now(),
      i = v % 2;
    active++;
    calls++;
    peak = Math.max(peak, active);
    let status = 0,
      size = 0,
      fail = 1,
      timeout = 0,
      cache = '-',
      dt;
    try {
      const r = await fetch(c.base + targets[i][k], {
        redirect: 'error',
        headers: k ? {} : { Authorization: 'Bearer ' + stores[i].token },
        signal: AbortSignal.timeout(10000),
      });
      status = r.status;
      const raw = await r.arrayBuffer();
      dt = performance.now() - a;
      size = raw.byteLength;
      bytes += size;
      const value = JSON.parse(Buffer.from(raw));
      fail = Number(
        status !== 200 ||
          !Array.isArray(value) ||
          value.length !== [100, 3, 10][k],
      );
      cache = ['HIT', 'MISS'].includes(r.headers.get('x-cache'))
        ? r.headers.get('x-cache')
        : '-';
    } catch (e) {
      timeout = Number(e.name === 'TimeoutError');
    }
    dt ??= performance.now() - a;
    if (phase === 'stable') {
      latency[k].push(dt);
      stableBad += fail;
      stable++;
    }
    bad += fail;
    csv.write(
      [
        phase,
        (a - start).toFixed(3),
        v,
        k,
        dt.toFixed(3),
        status,
        size,
        cache,
        fail,
        timeout,
        active,
      ].join(',') + '\n',
    );
    active--;
    if (bytes >= c.maxBytes) stop = 'bytes';
    if (
      status === 429 ||
      status === 401 ||
      status === 403 ||
      timeout ||
      dt > 5000 ||
      (fail && phase === 'probe') ||
      (calls - active >= 100 && bad / (calls - active) > 0.01)
    )
      stop = 'errors or slow';
  }
  start = performance.now();
  for (let p = 0; p < 2; p++)
    for (let v = 0; v < 2; v++)
      for (let k = 0; k < 3; k++) await get(v, k, 'probe');
  start = performance.now();
  const samples = [];
  const timer = setInterval(() => {
    const elapsed = performance.now() - start;
    const rss = process.memoryUsage.rss();
    samples.push({
      elapsed,
      cpu: process.cpuUsage(cpu),
      rss,
      bytes,
      calls,
      bad,
      active,
    });
    if (rss > 2e9 || csv.writableLength > 4e6) stop = 'generator';
  }, 5000);
  await Promise.all(
    Array.from({ length: c.vu }, async (_, v) => {
      while (!stop && performance.now() - start < (warm + seconds) * 1000) {
        for (
          let k = 0;
          k < 3 && !stop && performance.now() - start < (warm + seconds) * 1000;
          k++
        )
          await get(
            v,
            k,
            performance.now() - start < warm * 1000 ? 'warm' : 'stable',
          );
        await sleep(1000);
      }
    }),
  );
  clearInterval(timer);
  csv.end();
  await require('node:events').once(csv, 'finish');
  const p95 = latency.map(
    (a) => a.sort((x, y) => x - y)[Math.ceil(0.95 * a.length) - 1],
  );
  const pass =
    !stop && p95.every((x) => x < 1000) && stableBad / stable <= 0.01;
  fs.writeFileSync(
    path + '.json',
    JSON.stringify(
      {
        ...meta,
        utc,
        warm,
        seconds,
        peak,
        calls,
        stable,
        bad,
        stableBad,
        bytes,
        stop,
        p95,
        pass,
        samples,
      },
      null,
      2,
    ),
    { flag: 'wx' },
  );
  if (!pass) process.exitCode = 2;
}
if (require.main === module) {
  const [file, out] = process.argv.slice(2);
  assert(out && !fs.existsSync(out + '.json') && !fs.existsSync(out + '.csv'));
  assert((fs.statSync(file).mode & 0o077) === 0);
  run(JSON.parse(fs.readFileSync(file, 'utf8')), out).catch(() => {
    console.error('Validation or I/O failed. No successful result.');
    process.exitCode = 1;
  });
}
module.exports = { validate };
