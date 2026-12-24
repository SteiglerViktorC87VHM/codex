const fs = require('fs'),
  { fork, execFileSync } = require('child_process'),
  { once } = require('events'),
  { setTimeout: sleep } = require('timers/promises'),
  assert = require('assert/strict');
const mod = require('module').createRequire(process.cwd() + '/package.json');
const env = process.env,
  dir = env.OUT;
assert.equal(env.PERF_SYNTHETIC, 'yes');
assert.equal(env.DATABASE_HOST, '127.0.0.1');
const stores = Number(env.STORES || 0);
assert([0, 2, 10, 50, 100].includes(stores));
assert.equal(env.DATABASE_NAME, stores ? 'perf26_multi' + stores : 'perf26_p1');
const { multi, validate } = require('./multi.cjs');
assert.equal(env.DATABASE_PORT, '25432');
assert.equal(env.REDIS_HOST, '127.0.0.1');
assert.equal(env.REDIS_PORT, '26379');
assert(!env.DATABASE_URL && !env.REDIS_URL);
const git = (rev) =>
  execFileSync('git', ['rev-parse', rev], { encoding: 'utf8' }).trim();
const commit = git('HEAD'),
  src = git('HEAD:Backend/src'),
  app = 'dff2fd78985fd3778a68e4e2ad11011125c5a008';
assert.equal(src, git(app + ':Backend/src'));
const db = new (mod('pg').Client)({
  user: env.DATABASE_USER,
  password: env.DATABASE_PASS,
  host: env.DATABASE_HOST,
  port: 25432,
  database: env.DATABASE_NAME,
});
const redis = mod('@keyv/redis').createClient({
  socket: { host: '127.0.0.1', port: 26379 },
});
const targets = [];
async function seed() {
  for (const name of ['alfa', 'beta']) {
    let shop = (await db.query('select * from stores where slug=$1', [name]))
      .rows[0];
    if (!shop) {
      const owner = (
        await db.query(
          "insert into users(email,password,role) values($1,'fixture','store_owner') returning id",
          [name + '@example.test'],
        )
      ).rows[0].id;
      shop = (
        await db.query(
          'insert into stores(name,slug,"ownerId") values($1,$1,$2) returning *',
          [name, owner],
        )
      ).rows[0];
      const cat = (
        await db.query(
          'insert into category(name,slug,"storeId") values($1,$1,$2) returning id',
          [name, shop.id],
        )
      ).rows[0].id;
      await db.query(
        'insert into products(name,price,stock,"storeId","categoryId") select $1||n,1500,10,$2,$3 from generate_series(1,100) n',
        [name, shop.id, cat],
      );
      for (let i = 1; i <= 3; i++) {
        const page = (
          await db.query(
            'insert into pages(title,slug,"storeId") values($1,$1,$2) returning id',
            [name + i, shop.id],
          )
        ).rows[0].id;
        await db.query(
          `insert into components(type,config,"pageId","order") select 'TEXT',jsonb_build_object('content',jsonb_build_object('text',$2||n)),$1,n from generate_series(1,10)n`,
          [page, name + i],
        );
      }
    }
    const page = (
      await db.query('select id from pages where "storeId"=$1 order by slug', [
        shop.id,
      ])
    ).rows[0].id;
    targets.push({
      paths: [
        '/product/store/' + shop.id,
        '/page/store/' + shop.id,
        '/component/page/' + page,
      ],
      token: mod('jsonwebtoken').sign(
        { sub: shop.ownerId, role: 'store_owner', pv: 0 },
        env.JWT_SECRET,
        { expiresIn: '2h' },
      ),
    });
  }
}
const now = () => performance.now();
async function run(label, m, vu, warm, seconds, nodes = 1) {
  const file = dir + '/' + label;
  const save = (x) =>
    fs.writeFileSync(file + '.json', JSON.stringify(x, null, 2));
  const meta = {
    label,
    m,
    vu,
    warm,
    seconds,
    nodes,
    commit,
    src,
    app,
    utc: new Date(),
    paths: targets.map((t) => t.paths),
    stores,
    distribution: label.includes('hot') ? 'hot' : 'even',
    thinkMs: 1000,
  };
  assert(!fs.existsSync(file + '.json'));
  save(meta);
  const children = [],
    data = fs.createWriteStream(file + '.csv', { flags: 'wx' });
  data.write(
    'start_ms,vu,endpoint,ms,status,cache,bytes,count,node,inflight,bad,timeout,cycle,shop\n',
  );
  let start = 0,
    active = 0,
    peak = 0,
    bad = 0,
    total = 0,
    stopped = '',
    completed = 0,
    launched = 0,
    bytesIn = 0;
  const latency = Array.from({ length: stores ? 12 : 3 }, () => []);
  console.log(new Date(), label);
  try {
    await db.query(
      "UPDATE catalog_cache_revisions SET revision=gen_random_uuid() WHERE scope='epoch'",
    );
    for (let i = 0; i < nodes; i++) {
      const api = fork(require.resolve('./monitor.cjs'), [], {
        env: {
          ...env,
          PORT: String(3908 + i),
          CATALOG_CACHE_ENABLED: String(m !== 'A'),
          CATALOG_LOCAL_CACHE_ENABLED: String(m === 'C'),
          CATALOG_CACHE_METRICS: 'true',
        },
        silent: true,
      });
      children.push(api);
      if (label.includes('pin'))
        execFileSync('taskset', ['-apc', '0', String(api.pid)]);
      api.stdout.resume();
      api.stderr.resume();
      for (let retry = 0; ; retry++) {
        assert(retry < 100 && api.exitCode === null, 'boot');
        try {
          await fetch('http://127.0.0.1:' + (3908 + i) + '/');
          break;
        } catch {
          await sleep(200);
        }
      }
    }
    let rr = 0;
    async function get(v, k, cycle, kind) {
      const seq = v + Math.max(0, cycle) * vu;
      const shop = stores
        ? label.includes('hot') && seq % 10 < 8
          ? Math.floor(seq / 10) % Math.max(1, Math.floor(stores / 10))
          : label.includes('hot')
            ? (Math.floor(seq / 10) * 2 + (seq % 2)) % stores
            : seq % stores
        : v % 2;
      const target = targets[shop],
        idx = rr++ % nodes,
        a = now();
      let code = 0,
        bytes = 0,
        cache = '-',
        num = -1,
        dt,
        timeout = 0,
        valid = false;
      active++;
      peak = Math.max(peak, active);
      try {
        let resp = await fetch(
          'http://127.0.0.1:' + (3908 + idx) + target.paths[k],
          {
            headers: (stores ? [7, 8, 11].includes(k) : k === 0)
              ? {
                  Authorization:
                    'Bearer ' +
                    (k === 11 ? targets[(shop + 1) % stores] : target).token,
                }
              : {},
            signal: AbortSignal.timeout(10000),
          },
        );
        let body = await resp.arrayBuffer();
        dt = now() - a;
        code = resp.status;
        bytes = body.byteLength;
        cache = resp.headers.get('x-cache') || '-';
        const raw = Buffer.from(body).toString();
        num = JSON.parse(raw).length ?? -1;
        valid = stores ? validate(raw, k, target) : num === [100, 3, 10][k];
      } catch (err) {
        timeout = Number(err.name === 'TimeoutError');
      }
      const failure = Number(code !== (k === 11 ? 403 : 200) || !valid);
      dt ??= now() - a;
      data.write(
        [
          kind || +(a - start).toFixed(3),
          v,
          k,
          dt.toFixed(3),
          code,
          cache,
          bytes,
          num,
          idx,
          active,
          failure,
          timeout,
          cycle,
          shop,
        ].join(',') + '\n',
      );
      active--;
      bytesIn += bytes;
      total++;
      bad += failure;
      if (stores && failure && code === 200)
        stopped = 'tenant or content invariant';
      if (kind) assert(!failure, 'cold check ' + [v, k, code, num]);
      else if (a - start >= warm * 1000) latency[k].push(dt);
      if (total >= 100 && bad / total > 0.02) stopped = 'errors';
    }
    const snap = async () => {
      const api = await Promise.all(
        children.map(async (c) => {
          c.send('metrics');
          return (
            await once(c, 'message', { signal: AbortSignal.timeout(6000) })
          )[0];
        }),
      );
      const info = await redis.info();
      const r = Object.fromEntries(
        info
          .split('\r\n')
          .map((s) => s.split(':'))
          .filter(([k]) =>
            [
              'total_net_input_bytes',
              'total_net_output_bytes',
              'used_memory',
              'expired_keys',
              'evicted_keys',
              'total_commands_processed',
              'keyspace_hits',
              'keyspace_misses',
              'connected_clients',
              'db0',
              'rejected_connections',
            ].includes(k),
          ),
      );
      const pg = (
        await db.query(
          "SELECT xact_commit,xact_rollback,blks_read,blks_hit,deadlocks,numbackends,(select count(*) from pg_stat_activity where datname=current_database() and state='active' and pid<>pg_backend_pid()) as active,(select count(*) from pg_stat_activity where datname=current_database() and wait_event_type='Lock') as locks FROM pg_stat_database WHERE datname=current_database()",
        )
      ).rows[0];
      const cpu = +fs
          .readFileSync('/sys/fs/cgroup/cpu.stat', 'utf8')
          .split(/\s+/)[1],
        mem = +fs.readFileSync('/sys/fs/cgroup/memory.current', 'utf8');
      const row = {
        ms: now() - start,
        api,
        r,
        pg,
        cpu,
        mem,
        client: process.cpuUsage(),
        rss: process.memoryUsage.rss(),
        active,
        peak,
        total,
        bad,
        completed,
        launched,
        bytesIn,
      };
      fs.appendFileSync(file + '.jsonl', JSON.stringify(row) + '\n');
      if (
        mem > 7.5e9 ||
        pg.numbackends > 85 ||
        api.some(
          (a) => a.loopP99 > 2000 || a.mem.rss > 2e9 || a.pool?.waiting > 750,
        )
      )
        stopped = 'resource';
    };
    for (const kind of ['first', 'repeat'])
      for (let v = 0; v < 2; v++)
        for (let k = 0; k < (stores ? 12 : 3); k++) await get(v, k, -1, kind);
    start = now();
    const end = (warm + seconds) * 1000;
    await Promise.all([
      ...Array.from({ length: vu }, async (_, v) => {
        let c = 0;
        while (!stopped && now() - start < end) {
          launched++;
          let k = 0;
          for (; k < 3 && !stopped && now() - start < end; k++)
            await get(v, stores ? 3 * ((v + c) % 4) + k : k, c);
          if (k === 3) completed++;
          c++;
          await sleep(1000);
        }
      }),
      (async () => {
        for (let i = 0; i <= warm + seconds && !stopped; i += 5) {
          await sleep(Math.max(0, start + i * 1000 - now()));
          await snap();
        }
      })(),
    ]);
    await snap();
    const p95 = latency.map(
      (a) => a.sort((x, y) => x - y)[Math.ceil(0.95 * a.length) - 1],
    );
    save({
      ...meta,
      p95,
      peak,
      total,
      bad,
      stopped,
      completed,
      launched,
      finished: new Date(),
    });
    console.log({ p95, total, bad, stopped });
    assert(
      !stopped && bad / total <= 0.01 && p95.every((x) => x < 1000),
      'progression blocked',
    );
  } finally {
    data.end();
    await Promise.all(
      children.map(async (c) => {
        if (c.exitCode === null && c.signalCode === null) {
          c.kill();
          await once(c, 'exit');
        }
      }),
    );
  }
}
async function main() {
  await db.connect();
  await redis.connect();
  if (stores) await multi(db, targets, stores);
  else await seed();
  if(env.SERIES==='sustain'&&!stores){
    const v=Number(env.LEVEL);
    assert([10,50,100].includes(v)&&['A','B','C'].includes(env.MODE)&&!env.BENCH_POOL);
    const label='cal'+v+env.MODE;
    const gate=fs.readFileSync(env.GATE_LOG,'utf8').trim().split('\n').filter(l=>l.startsWith('{"label":')).map(l=>JSON.parse(l)).find(g=>g.label===label);
    const prior=JSON.parse(fs.readFileSync(dir+'/'+label+'.json'));
    assert(gate?.passed && prior.finished && !prior.stopped && prior.src===src && prior.vu===v,'unverified calibration');
    await run('sustain'+v+env.MODE,env.MODE,v,30,300);
  }else if (env.SERIES === 'calibration' && !stores) {
    const v = Number(env.LEVEL);
    assert(
      [10, 50, 100, 250].includes(v) && ['A', 'B', 'C'].includes(env.MODE),
    );
    assert(!env.BENCH_POOL);
    await run('cal' + v + env.MODE, env.MODE, v, 5, 15);
  } else if (env.SERIES === 'tune' && !stores) {
    const v = Number(env.LEVEL),
      size = Number(env.BENCH_POOL);
    assert(
      [10, 50, 100].includes(v) &&
        [6, 10, 16].includes(size) &&
        [1, 2, 3].includes(+env.REP),
    );
    await run('tune' + v + '-' + env.REP + '-p' + size + 'A', 'A', v, 5, 15);
  } else if (env.SERIES === 'p2' && stores === 10) {
    for (const [i, modes] of ['ABC', 'BCA', 'CAB'].entries())
      for (const m of modes) await run('P2-' + (i + 1) + m, m, 50, 5, 15);
  } else if (env.SERIES === 'p4' && stores) {
    for (const shape of ['even', 'hot'])
      await run('P4-' + stores + '-' + shape + 'C', 'C', 50, 5, 15, 2);
  } else if (env.SERIES === 'scale' && !stores) {
    for (const [i, config] of [
      ['pin', '1', '2', '4'],
      ['2', '4', 'pin', '1'],
      ['4', '1', '2', 'pin'],
    ].entries())
      for (const n of config)
        await run(
          'scale-' + (i + 1) + '-' + n + 'C',
          'C',
          100,
          5,
          15,
          n === 'pin' ? 1 : +n,
        );
  } else if (env.SERIES === 'confirm' && !stores) {
    const n = Number(env.LEVEL);
    assert([250, 500].includes(n) && ['A', 'B', 'C'].includes(env.MODE));
    const label = 'stress' + n + env.MODE;
    const rows = fs
      .readFileSync(env.GATE_LOG, 'utf8')
      .trim()
      .split('\n')
      .filter((line) => line.startsWith('{"label":'))
      .map((line) => JSON.parse(line));
    const gate = rows.find((r) => r.label === label);
    assert(
      gate?.gates.normal && Object.values(gate.gates).every(Boolean),
      'missing or failed short run',
    );
    const prior = JSON.parse(fs.readFileSync(dir + '/' + label + '.json'));
    assert(
      prior.src === src && !prior.stopped && prior.finished && prior.vu === n,
    );
    await run('confirm' + n + env.MODE, env.MODE, n, 30, 300);
  } else if (env.SERIES === 'stress' && !stores) {
    const v = Number(env.LEVEL);
    assert([250, 500, 1000, 2500, 5000, 10000].includes(v));
    assert(['A', 'B', 'C'].includes(env.MODE) && env.HEADROOM === 'verified');
    await run('stress' + v + env.MODE, env.MODE, v, 10, 30);
  } else if (env.SERIES === 'pilot' && stores) {
    await run('pilot' + stores, 'C', 10, 5, 5, 2);
  } else if (env.SERIES === 'check' && !stores) {
    await run('check', 'C', 10, 5, 5);
  } else if (env.SERIES === 'p1' && !stores) {
    for (const v of [10, 50])
      for (const m of v === 10 ? 'ABC' : 'BCA')
        await run('ramp' + v + m, m, v, 5, 15);
    for (const [i, modes] of ['ABC', 'BCA', 'CAB'].entries())
      for (const m of modes) await run('P1-' + (i + 1) + m, m, 100, 60, 300);
  } else throw new Error('unknown series');
  await db.end();
  await redis.quit();
}
main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
