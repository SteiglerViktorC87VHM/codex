const assert = require('node:assert/strict');
const { fork } = require('node:child_process');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { createHistogram, PerformanceObserver } = require('node:perf_hooks');
const { setTimeout: delay } = require('node:timers/promises');
const { Client } = require('pg');
const { createClient } = require('@keyv/redis');
const jwt = require('jsonwebtoken');
const Stripe = require('stripe');

assert.equal(process.env.PERF_SYNTHETIC, 'yes');
assert.match(process.env.DATABASE_NAME ?? '', /^codex_phase15[a-z0-9_]*perf$/);
for (const key of ['DATABASE_HOST', 'REDIS_HOST', 'SMTP_HOST']) {
  assert.ok(['127.0.0.1', 'localhost'].includes(process.env[key]));
}
for (const key of ['DATABASE_URL', 'REDIS_URL', 'DATABASE_MIGRATION_URL', 'LOGISTICS_WEBHOOK_SECRETS']) {
  assert.equal(process.env[key], undefined);
}
assert.equal(process.env.STRIPE_SECRET_KEY, 'sk_test_local_placeholder');

async function serve() {
  const { Test } = require('@nestjs/testing');
  const { ValidationPipe } = require('@nestjs/common');
  const { MailService } = require('../../dist/modules/mail/mail.service');
  const { InvoiceService } = require('../../dist/modules/billing/invoice.service');
  const { AppModule } = require('../../dist/app.module');
  const invoiceCounts = new Map();
  let gcCount = 0;
  let gcMs = 0;
  const observer = new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      gcCount++;
      gcMs += entry.duration;
    }
  });
  observer.observe({ entryTypes: ['gc'] });
  const testing = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailService).useValue({ sendOrderConfirmation: async () => {}, sendPasswordReset: async () => {} })
    .overrideProvider(InvoiceService).useValue({
      processInvoicingForOrder: async (_store, order) => {
        const id = typeof order === 'string' ? order : order.id;
        invoiceCounts.set(id, (invoiceCounts.get(id) ?? 0) + 1);
      },
    }).compile();
  const app = testing.createNestApplication({ rawBody: true, logger: ['error'] });
  app.enableShutdownHooks(['SIGTERM']);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  process.on('message', command => {
    if (command === 'gc') global.gc();
    process.send({ memory: process.memoryUsage(), cpu: process.cpuUsage(), gcCount, gcMs,
      resources: process.getActiveResourcesInfo().reduce((types, name) => {
        types[name] = (types[name] ?? 0) + 1;
        return types;
      }, {}),
      invoices: command === 'finish' ? [...invoiceCounts] : undefined });
  });
  await app.listen(Number(process.env.PORT), '127.0.0.1');
  process.send('listening');
}

async function seed(db, size) {
  const owner = randomUUID();
  const buyer = randomUUID();
  const slug = 'soak-' + randomUUID();
  await db.query("INSERT INTO users (id,email,password,role) VALUES ($1,$2,'fixture','store_owner'),($3,$4,'fixture','user')",
    [owner, owner+'@example.test', buyer, buyer+'@example.test']);
  const shop = (await db.query('INSERT INTO stores (name,slug,"ownerId") VALUES ($1,$1,$2) RETURNING id', [slug, owner])).rows[0].id;
  const page = (await db.query('INSERT INTO pages (title,slug,"storeId") VALUES ($1,$1,$2) RETURNING id', [slug, shop])).rows[0].id;
  const category = (await db.query('INSERT INTO category(name,slug,"storeId") VALUES ($1,$1,$2) RETURNING id', [slug, shop])).rows[0].id;
  const products = (await db.query(`INSERT INTO products(name,price,stock,"storeId","categoryId")
    SELECT 'Fixture '||n, 1500, 100000, $1, $2 FROM generate_series(1,$3) n RETURNING id`, [shop, category, size])).rows;
  await db.query(`INSERT INTO components(type,config,"pageId","order")
    SELECT 'TEXT',jsonb_build_object('content',jsonb_build_object('text',$1::text)), $2,n FROM generate_series(1,$3) n`, [slug,page,size]);
  await db.query(`INSERT INTO orders(store_id,user_id,total,status)
    SELECT $1,$2,1500,'PROCESSING' FROM generate_series(1,$3)`, [shop,buyer,size*2]);
  const token = (id, role) => jwt.sign({ sub: id, role, pv: 0 }, process.env.JWT_SECRET, { expiresIn: '4h' });
  return { shop, slug, page, products, size, owner: token(owner, 'store_owner'), buyer: token(buyer, 'user') };
}

const weights = [
  ['storefront', 25], ['product', 18], ['category', 8], ['search', 12], ['builder', 12],
  ['checkout', 5], ['order', 5], ['analytics', 5], ['inbox', 5], ['marketing', 2], ['save', 3],
];
let iteration = 0;
function choose() {
  const selection = iteration++ * 67 % 100;
  let ceiling = 0;
  return weights.find(([, weight]) => selection < (ceiling += weight))[0];
}

async function run() {
  const mode = process.env.PERF_MODE ?? 'off';
  assert.ok(['off', 'redis', 'local'].includes(mode));
  const steady = Number(process.env.PERF_STEADY_SECONDS ?? 180);
  assert.ok(Number.isInteger(steady) && steady >= 5 && steady <= 3600);
  const basePort = Number(process.env.PERF_BASE_PORT ?? 4055);
  assert.ok(Number.isInteger(basePort) && basePort >= 4055 && basePort <= 4090);
  const db = new Client({ host: process.env.DATABASE_HOST, port: Number(process.env.DATABASE_PORT),
    user: process.env.DATABASE_USER, password: process.env.DATABASE_PASS, database: process.env.DATABASE_NAME });
  const redis = createClient({ socket: { host: process.env.REDIS_HOST, port: Number(process.env.REDIS_PORT), reconnectStrategy: false } });
  redis.on('error', () => {});
  const replicas = [];
  const secret = randomUUID();
  let calls = 0;
  let hits = 0;
  let misses = 0;
  let failure;
  const checkouts = new Map();
  const webhookOrders = [];
  const shippedOrders = [];
  let replays = 0;
  const failures = new Map();
  const report = (event, data) => console.log(JSON.stringify({ at: new Date().toISOString(), mode, event, ...data }));

  async function http(port, path, { method = 'GET', token, data, raw, expected = 200, headers = {} } = {}) {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, { method, signal: AbortSignal.timeout(8000),
      headers: { ...(data || raw ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: 'Bearer '+token } : {}), ...headers },
      body: raw ?? (data ? JSON.stringify(data) : undefined) });
    calls++;
    if (response.headers.get('x-cache') === 'HIT') hits++;
    if (response.headers.get('x-cache') === 'MISS') misses++;
    const text = await response.text();
    if (![expected].flat().includes(response.status)) throw new Error(`${method} ${path.split('/').slice(0,2).join('/')} returned ${response.status}`);
    return text ? JSON.parse(text) : null;
  }

  function probe(child) {
    return Promise.race([once(child, 'message').then(([value]) => value),
      delay(5000, undefined, { ref: false }).then(() => { throw new Error('Backend metrics timeout'); })])
      .then(value => value);
  }

  async function metrics(command) {
    const node = await Promise.all(replicas.map(child => {
      const current = probe(child);
      child.send(command);
      return current;
    }));
    const pg = (await db.query(`SELECT count(*)::int connections,
      count(*) FILTER (WHERE state='active')::int active,
      count(*) FILTER (WHERE state='idle in transaction')::int idle_transaction,
      count(*) FILTER (WHERE wait_event_type='Lock')::int lock_waits,
      count(*) FILTER (WHERE xact_start < now()-interval '10 seconds')::int long_transactions
      FROM pg_stat_activity WHERE datname=current_database()`)).rows[0];
    const stats = await redis.info();
    const get = key => Number(new RegExp(`^${key}:(\\d+)`, 'm').exec(stats)?.[1]);
    const pgdb = (await db.query(`SELECT deadlocks::int, temp_bytes::float,
      pg_database_size(current_database())::float AS bytes FROM pg_stat_database WHERE datname=current_database()`)).rows[0];
    const revisions = (await db.query('SELECT count(*)::int AS count FROM catalog_cache_revisions')).rows[0].count;
    report('sample', { command, node, pg, pgdb, revisions, redisBytes: get('used_memory'),
      redisClients: get('connected_clients'), redisExpired: get('expired_keys'),
      redisKeys: Number(/^db0:keys=(\d+)/m.exec(stats)?.[1] ?? 0), calls, hits, misses });
    if (node.some(item => item.memory.rss > 700 * 1024 ** 2) ||
        pgdb.bytes > 900 * 1024 ** 2 || get('used_memory') > 96 * 1024 ** 2) failure = Error('Soak resource limit');
    return node;
  }

  try {
    await db.connect();
    await redis.connect();
    const tenants = [await seed(db, 50), await seed(db, 500)];
    for (const port of [basePort, basePort + 1]) {
      const child = fork(__filename, ['serve'], { execArgv: ['--expose-gc'], env: { ...process.env, PORT: String(port),
        STRIPE_WEBHOOK_SECRET: secret, CATALOG_CACHE_ENABLED: String(mode !== 'off'), CATALOG_LOCAL_CACHE_ENABLED: String(mode === 'local'),
        CATALOG_CACHE_METRICS: 'true' }, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
      replicas.push(child);
      await Promise.race([once(child, 'message'), delay(15_000, undefined, { ref: false }).then(() => { throw new Error('API startup timeout'); })]);
      await http(port, '/health/ready');
    }
    const n = tenants[0];
    for (const tenant of tenants) {
      await http(basePort, `/notifications/store/${tenant.shop}/marketing`, {
        method: 'POST', token: tenant.owner, data: { message: 'Soak campaign' }, expected: 201,
      });
    }
    await http(basePort, `/notifications/store/${n.shop}/marketing`, { method: 'POST', token: tenants[1].owner, data: { message: 'Foreign' }, expected: 403 });

    const orderInput = (tenant, card = false) => ({
      store_id: tenant.shop, customerName: 'Fixture', customerEmail: 'fixture@example.test', city: 'Budapest',
      address: 'Fixture street', phone: '01000000', shippingZip: '1234', total: 1500, paymentMethod: card ? 'card' : 'cash',
      items: [{ product_id: tenant.products[0].id, product_name: 'Fixture 1', unit_price: 1500, quantity: 1 }],
    });
    const couponCode = ('SOAK-' + randomUUID()).toUpperCase();
    const coupon = (await db.query(`INSERT INTO coupons ("storeId",code,"discountValue","maxUses")
      VALUES ($1,$2,10,1) RETURNING id`, [n.shop,couponCode])).rows[0].id;
    const couponRace = await Promise.all([basePort,basePort+1].map(port => http(port,'/order',{
      method:'POST',data:{...orderInput(n),couponCode},headers:{'Idempotency-Key':randomUUID()},expected:[201,400],
    })));
    const [discounted] = couponRace.filter(body => typeof body?.id === 'string');
    assert.equal(couponRace.filter(body => typeof body?.id === 'string').length,1);
    checkouts.set(discounted.id,n.shop);

    const work = {
      storefront: (p,t) => http(p,`/store/by-slug/${t.slug}?includeProducts=false`),
      product: (p,t) => http(p,`/store/by-slug/${t.slug}?productId=${t.products[0].id}`),
      category: (p,t) => http(p,`/categories/store/${t.shop}`),
      search: (p,t) => http(p,`/product/manage/store/${t.shop}?page=1&limit=20&search=Fixture`, { token:t.owner }),
      builder: async (p,t) => {
        const rows = await http(p,`/component/page/${t.page}`);
        assert.equal(rows.length, t.size);
        assert.equal(rows[0].config.content.text, t.slug);
      },
      analytics: (p,t) => http(p,`/analytics/store/${t.shop}`, { token:t.owner }),
      inbox: (p,t) => http(p,'/notifications/my-notifications/page?limit=20', { token:t.buyer }),
      marketing: (p,t) => http(p,`/notifications/store/${t.shop}/marketing-status`, { token:t.owner }),
      order: (p,t) => http(p,`/order/store/${t.shop}?page=1&limit=20`, { token:t.owner }),
      save: (p,t) => http(p,`/component/store/${t.shop}/builder`, { method:'PUT', token:t.owner, data:{ config:{},
        pages:[{ id:t.page,title:t.slug,slug:t.slug,components:Array.from({length:t.size}, () => ({
          type:'TEXT',config:{content:{text:t.slug}},
        })) }] } }),
      checkout: async (port,t) => {
        const key = randomUUID();
        const card = iteration % 9 === 0;
        const auth = iteration % 2 === 0 ? t.buyer : undefined;
        const replay = iteration % 5 === 0;
        const ship = iteration % 5 === 1;
        const input = orderInput(t, card);
        const checkout = p => http(p,'/order',{ method:'POST',token:auth,data:input,headers:{ 'Idempotency-Key':key },expected:201 });
        const order = await checkout(port);
        assert.equal(order.store_id,t.shop);
        assert.ok(!checkouts.has(order.id), 'Distinct checkout keys produced the same order');
        checkouts.set(order.id,t.shop);
        if (replay) {
          assert.equal((await checkout(basePort+Number(port===basePort))).id,order.id);
          replays++;
        }
        if (card) {
          const intent = 'pi_' + randomUUID();
          // Emulate the successful local payment initiation before the signed callback.
          await db.query(`WITH bound AS (
            UPDATE orders SET stripe_payment_intent_id=$2 WHERE id=$1 RETURNING id
          )
          INSERT INTO product_reservations(session_id,product_id,quantity,expires_at)
          SELECT id::text,$3,1,now()+interval '10 minutes' FROM bound`, [order.id,intent,t.products[0].id]);
          const payload = JSON.stringify({ id:'evt_'+randomUUID(),type:'payment_intent.succeeded',data:{object:{
            id:intent,object:'payment_intent',amount:150000,amount_received:150000,currency:'huf',status:'succeeded',
            metadata:{order_id:order.id,session_id:order.id},
          }} });
          const signature = Stripe.webhooks.generateTestHeaderString({payload,secret});
          const send = p => http(p,'/webhook-events/payment/stripe',{method:'POST',raw:payload,headers:{'Stripe-Signature':signature},expected:201});
          await Promise.all([send(basePort),send(basePort+1)]);
          webhookOrders.push(order.id);
        } else if (ship) {
          const updated = await http(port,`/order/${order.id}?storeId=${t.shop}`, {
            method:'PATCH', token:t.owner, data:{status:'SHIPPED'},
          });
          assert.equal(updated.status,'SHIPPED');
          shippedOrders.push(order.id);
        }
      },
    };

    for (const [label, clients, duration] of [['baseline',10,10],['ramp',25,10],['ramp-high',50,10],
      ['peak',100,8],['steady',25,steady],['recovery',0,12]]) {
      const seconds = process.env.PERF_QUICK === 'yes' ? Math.min(duration, 2) : duration;
      const started = Date.now();
      const elapsed = createHistogram();
      const operations = {};
      let errors = 0;
      const before = { calls,hits,misses };
      const workers = Array.from({length:clients}, (_,worker) => (async () => {
        await delay(worker % 25 * 5);
        while (Date.now() - started < seconds*1000 && !failure) {
          const action = choose();
          const tenant = tenants[(iteration % 10) < 6 ? 0 : 1];
          const tick = process.hrtime.bigint();
          try { await work[action](basePort+(worker%2),tenant); }
          catch (error) {
            errors++;
            const key = `${action}: ${error.message}`;
            failures.set(key,(failures.get(key)??0)+1);
            if (errors >= 25) failure = Error('Soak error limit');
          }
          elapsed.record(process.hrtime.bigint()-tick);
          operations[action] = (operations[action] ?? 0)+1;
          await delay(110+(worker%7)*7);
        }
      })());
      const monitoring = (async () => {
        do {
          await metrics('sample');
          await delay(Math.min(5000, seconds*1000));
        } while (Date.now() - started < seconds*1000 && !failure);
      })();
      await Promise.all([...workers, monitoring, ...(clients ? [] : [delay(seconds*1000)])]);
      await metrics('gc');
      const ms = Date.now()-started;
      report('stage', { label,clients,seconds:ms/1000,operations,errors, calls:calls-before.calls,hits:hits-before.hits,misses:misses-before.misses,
        rps:elapsed.count*1000/ms,p50:elapsed.count?elapsed.percentile(50)/1e6:null,
        p95:elapsed.count?elapsed.percentile(95)/1e6:null,p99:elapsed.count?elapsed.percentile(99)/1e6:null,
        failures:[...failures] });
      if (failure) throw failure;
    }
    const end = await metrics('finish');
    const invoices = end.flatMap(item => item.invoices ?? []);
    const orderIds = [...checkouts.keys()];
    const shops = tenants.map(t => t.shop);
    const pg = (await db.query(`SELECT
      (SELECT count(*)::int FROM products WHERE "storeId"=ANY($1::uuid[]) AND stock<0) negative_stock,
      (SELECT count(*)::int FROM orders WHERE id=ANY($2::uuid[])) matching_orders,
      (SELECT count(*)::int FROM checkout_attempts WHERE order_id=ANY($2::uuid[])) checkout_keys,
      (SELECT sum(100000-stock)::int FROM products WHERE "storeId"=ANY($1::uuid[])) debited_stock,
      (SELECT count(*)::int FROM orders WHERE id=ANY($3::uuid[]) AND status='PROCESSING') settled,
      (SELECT count(*)::int FROM product_reservations WHERE session_id::text=ANY($3::uuid[]::text[])) remaining_reservations,
      (SELECT count(*)::int FROM catalog_cache_pending) pending_versions,
      (SELECT count(*)::int FROM orders WHERE id=ANY($4::uuid[]) AND status='SHIPPED') shipped,
      (SELECT "usedCount" FROM coupons WHERE id=$5) coupon_used,
      (SELECT count(*)::int FROM notifications WHERE store_id=ANY($1::uuid[]::text[]) AND message LIKE '%] Soak campaign') campaign_notices`,
      [shops,orderIds,webhookOrders,shippedOrders,coupon])).rows[0];
    assert.equal(pg.negative_stock,0);
    assert.equal(pg.matching_orders,orderIds.length);
    assert.equal(pg.checkout_keys,orderIds.length);
    assert.equal(pg.debited_stock,orderIds.length);
    assert.equal(pg.shipped,shippedOrders.length);
    assert.equal(pg.coupon_used,1);
    assert.equal(pg.campaign_notices,2);
    assert.equal(pg.settled,webhookOrders.length);
    assert.equal(pg.remaining_reservations,0);
    assert.equal(pg.pending_versions,0);
    assert.equal(invoices.length,webhookOrders.length);
    assert.deepEqual(invoices.flatMap(([id,count]) => count===1?[id]:[]).sort(),[...webhookOrders].sort());
    assert.equal(failures.size,0);
    report('invariants',{...pg,replays,webhooks:webhookOrders.length,invoiceCalls:invoices.length});
  } finally {
    await Promise.all(replicas.map(async child => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const stopped = once(child,'exit');
      child.kill('SIGTERM');
      await Promise.race([stopped,delay(5000,undefined,{ref:false}).then(() => child.kill('SIGKILL'))]);
    }));
    if (redis.isOpen) await redis.quit();
    await db.end();
  }
}

(process.argv[2] === 'serve' ? serve() : run()).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
