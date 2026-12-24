const assert = require('node:assert/strict');
const { AsyncLocalStorage } = require('node:async_hooks');
const { once } = require('node:events');
const { execFileSync, fork } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { createHistogram, PerformanceObserver } = require('node:perf_hooks');
const { setTimeout: delay } = require('node:timers/promises');
const { Client } = require('pg');
const { createClient } = require('@keyv/redis');
const jwt = require('jsonwebtoken');
const Stripe = require('stripe');

assert.equal(process.env.PERF_SYNTHETIC, 'yes');
assert.match(process.env.DATABASE_NAME ?? '', /^codex_phase(?:15|27)[a-z0-9_]*perf$/);
for (const key of ['DATABASE_HOST', 'REDIS_HOST', 'SMTP_HOST']) {
  assert.ok(['127.0.0.1', 'localhost'].includes(process.env[key]));
}
for (const key of ['DATABASE_URL', 'REDIS_URL', 'DATABASE_MIGRATION_URL', 'LOGISTICS_WEBHOOK_SECRETS']) {
  assert.equal(process.env[key], undefined);
}
assert.equal(process.env.STRIPE_SECRET_KEY, 'sk_test_local_placeholder');

async function serve() {
  const { PostgresQueryRunner }=require('typeorm/driver/postgres/PostgresQueryRunner');
  const loop=require('node:perf_hooks').monitorEventLoopDelay({resolution:10});
  loop.enable();
  let sqlCalls=0,sqlMs=0,slow=0,longest=0,queue=0;
  const old=PostgresQueryRunner.prototype.query;
  PostgresQueryRunner.prototype.query=async function(...args){
    sqlCalls++;
    const a=performance.now();
    try{const p=old.apply(this,args);queue=Math.max(queue,this.driver.master.waitingCount);return await p}
    finally{const ms=performance.now()-a;sqlMs+=ms;longest=Math.max(longest,ms);if(ms>100)slow++}
  };
  const { Test } = require('@nestjs/testing');
  const { ValidationPipe } = require('@nestjs/common');
  const { MailService } = require('../../../dist/modules/mail/mail.service');
  const { InvoiceService } = require('../../../dist/modules/billing/invoice.service');
  const { AppModule } = require('../../../dist/app.module');
  const { CatalogCache } = require('../../../dist/modules/catalog-cache');
  const { DataSource } = require('typeorm');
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
        process.send({ invoice: id });
      },
    }).compile();
  const app = testing.createNestApplication({ rawBody: true, logger: ['error'] });
  app.enableShutdownHooks(['SIGTERM']);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  const cache = app.get(CatalogCache);
  const pool = app.get(DataSource).driver.master;
  process.on('message', command => {
    if (command === 'gc') global.gc();
    process.send({ sqlCalls,sqlMs,slow,longest,queue,loopP99:loop.percentile(99)/1e6,memory: process.memoryUsage(), cpu: process.cpuUsage(), gcCount, gcMs,
      resources: process.getActiveResourcesInfo().reduce((types, name) => {
        types[name] = (types[name] ?? 0) + 1;
        return types;
      }, {}),
      cache: { entries: cache.localEntries.size, bytes: cache.localBytes, counters: cache.diagnostics },
      pgPool: { total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount, max: pool.options.max },
    });
    loop.reset();queue=longest=0;
  });
  await app.listen(Number(process.env.PORT), '127.0.0.1');
  process.send('listening');
}

async function seed(db, { name, products: productCount, blocks, orders }) {
  const owner = randomUUID();
  const buyer = randomUUID();
  const slug = 'soak-' + name;
  await db.query("INSERT INTO users (id,email,password,role) VALUES ($1,$2,'fixture','store_owner'),($3,$4,'fixture','user')",
    [owner, owner+'@example.test', buyer, buyer+'@example.test']);
  const shop = (await db.query('INSERT INTO stores (name,slug,"ownerId") VALUES ($1,$1,$2) RETURNING id', [slug, owner])).rows[0].id;
  const page = (await db.query('INSERT INTO pages (title,slug,"storeId") VALUES ($1,$1,$2) RETURNING id', [slug, shop])).rows[0].id;
  const category = (await db.query('INSERT INTO category(name,slug,"storeId") VALUES ($1,$1,$2) RETURNING id', [slug, shop])).rows[0].id;
  const products = (await db.query(`INSERT INTO products(name,price,stock,"storeId","categoryId")
    SELECT 'Fixture '||n, 1500, 100000, $1, $2 FROM generate_series(1,$3) n RETURNING id`, [shop, category, productCount])).rows;
  const components = Array.from({length:blocks}, (_, index) => {
    const content = { text:slug };
    if (index === 1) return { type:'EMPTY_BOX',config:{content,styles:{height:80},children:[
      { id:randomUUID(),type:'TEXT',content:{text:slug},styles:{left:'10px',top:'10px'} },
    ]} };
    if (index === 2) return { type:'IMAGE',config:{content:{...content,src:
      'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'}} };
    return { type:'TEXT',config:{content} };
  });
  await db.query(`INSERT INTO components(type,config,"pageId","order")
    SELECT row.value->>'type',row.value->'config',$1,row.ordinality-1
    FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY row`, [page,JSON.stringify(components)]);
  await db.query(`INSERT INTO orders(store_id,user_id,total,status,created_at)
    SELECT $1,$2,1500,'PROCESSING',now()-n*interval '3 hours' FROM generate_series(1,$3) n`, [shop,buyer,orders]);
  await db.query(`INSERT INTO notifications(store_id,user_id,message)
    SELECT $1,$2,'Phase 27 notice '||n FROM generate_series(1,$3) n`, [shop,buyer,Math.min(orders,2000)]);
  await db.query(`INSERT INTO audit_logs("storeId","actorUserId",action,"entityType")
    SELECT $1,$2,'FIXTURE_EVENT','product' FROM generate_series(1,$3)`, [shop,owner,Math.min(orders,2000)]);
  await db.query(`INSERT INTO reviews("productId","storeId","userId",rating)
    SELECT id,$1,$2,5 FROM products WHERE "storeId"=$1 ORDER BY id LIMIT 20`, [shop,buyer]);
  await db.query('INSERT INTO pages (title,slug,"storeId") VALUES ($1,$1,$2)', [slug+'-extra',shop]);
  const token = (id, role) => jwt.sign({ sub: id, role, pv: 0 }, process.env.JWT_SECRET, { expiresIn: '4h' });
  const password=randomUUID();
  await db.query('UPDATE users SET password=$1 WHERE id=$2',[await require('bcrypt').hash(password,10),buyer]);
  await db.query(`INSERT INTO coupons ("storeId",code,"discountValue") VALUES ($1,'BASKET',10)`,[shop]);
  return { login:{email:buyer+'@example.test',password},shop, slug, page, products, blocks, orders, components, owner: token(owner, 'store_owner'), buyer: token(buyer, 'user') };
}

const weights = [
  ['storefront', 17], ['cart',3], ['product', 13], ['category', 5], ['search', 8], ['options', 5],
  ['builder', 12], ['checkout', 5], ['order', 5], ['analytics', 5], ['inbox', 5],
  ['marketing', 2], ['save', 4], ['catalog', 5], ['price', 2], ['stock', 2], ['audit', 2],
];
const fixture = [
  { name: 'small', products: 50, blocks: 50, orders: 100 },
  { name: 'medium', products: 500, blocks: 200, orders: 1000 },
  { name: 'large', products: 15000, blocks: 500, orders: 10000 },
];
function choose(iteration) {
  const selection = iteration * 67 % 100;
  let ceiling = 0;
  return weights.find(([, weight]) => selection < (ceiling += weight))[0];
}

function newMetric() {
  return { histogram: createHistogram(), errors: 0, timeouts: 0, bytes: 0 };
}

function summarize({ histogram, errors, timeouts, bytes }) {
  const percentile = rank => histogram.count ? histogram.percentile(rank)/1e6 : null;
  return { count: histogram.count, errors, timeouts, bytes, p50: percentile(50),
    p95: percentile(95), p99: percentile(99), max: histogram.count ? histogram.max/1e6 : null };
}

async function run() {
  const out=require('fs').createWriteStream(process.env.RAW,{flags:'wx'});
  out.write('stage,seq,action,worker,port,ms,status,expected,timeout,bytes,inflight,cache,start_ms\n');
  let active=0, peak=0, stage='setup';
  let origin=performance.now();const clockOffset=Number(process.hrtime.bigint())/1e6-performance.now();
  const mode = process.env.PERF_MODE ?? 'off';
  assert.ok(['off', 'redis', 'local'].includes(mode));
  const steady = Number(process.env.PERF_STEADY_SECONDS ?? 180);
  assert.ok(Number.isInteger(steady) && steady >= 5 && steady <= 3600);
  const clientsSteady = Number(process.env.PERF_STEADY_CLIENTS ?? 25);
  assert.ok([10, 25, 50, 100].includes(clientsSteady));
  const basePort = Number(process.env.PERF_BASE_PORT ?? 4055);
  assert.ok(Number.isInteger(basePort) && basePort >= 4055 && basePort <= 4090);
  const db = new Client({ host: process.env.DATABASE_HOST, port: Number(process.env.DATABASE_PORT),
    user: process.env.DATABASE_USER, password: process.env.DATABASE_PASS, database: process.env.DATABASE_NAME });
  const redis = createClient({ socket: { host: process.env.REDIS_HOST, port: Number(process.env.REDIS_PORT), reconnectStrategy: false } });
  redis.on('error', () => {});
  const replicas = [];
  const secret = randomUUID();
  const requestMetrics = new AsyncLocalStorage();
  const invoices = new Map();
  let iteration = 0;
  let calls = 0;
  let hits = 0;
  let misses = 0;
  let failure;
  const checkouts = new Map();
  const webhookOrders = [];
  const shippedOrders = [];
  let replays = 0;
  let stockConflicts = 0;
  const failures = new Map();
  const report = (event, data) => console.log(JSON.stringify({ at: new Date().toISOString(), mode, event, ...data }));

  async function http(port, path, { method = 'GET', token, data, raw, expected = 200, headers = {} } = {}) {
    const {metrics=[],seq=-1,action='fixture',worker=-1}=requestMetrics.getStore()??{};
    let status=0,timeout=0,cache='-',ok=0;
    const at=performance.now()-origin;
    active++;peak=Math.max(active,peak);
    const started = process.hrtime.bigint();
    const body = raw ?? (data ? JSON.stringify(data) : undefined);
    let bytes = Buffer.byteLength(body ?? '');
    calls++;
    try {
      const response = await fetch(`http://127.0.0.1:${port}${path}`, { method, signal: AbortSignal.timeout(8000),
        headers: { ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(token ? { Authorization: 'Bearer '+token } : {}), ...headers }, body });
      status=response.status;cache=response.headers.get('x-cache')||'-';
      if (response.headers.get('x-cache') === 'HIT') hits++;
      if (response.headers.get('x-cache') === 'MISS') misses++;
      const text = await response.text();
      bytes += Buffer.byteLength(text);
      if (![expected].flat().includes(response.status)) {
        throw new Error(`${method} ${path.split('/').slice(0,2).join('/')} returned ${response.status}`);
      }
      const reply=text ? JSON.parse(text) : null;
      ok=1;
      return reply;
    } catch (error) {
      timeout=Number(['TimeoutError','AbortError'].includes(error.name));
      for (const metric of metrics) {
        metric.errors++;
        if (error.name === 'TimeoutError' || error.name === 'AbortError') metric.timeouts++;
      }
      throw error;
    } finally {
      const duration = process.hrtime.bigint() - started;
      out.write([stage,seq,action,worker,port,(Number(duration)/1e6).toFixed(3),status,ok,timeout,bytes,active,cache,at.toFixed(3)].join(',')+'\n');
      active--;
      for (const metric of metrics) {
        metric.histogram.record(duration);
        metric.bytes += bytes;
      }
    }
  }

  function probe(child) {
    return Promise.race([new Promise(resolve => {
      function receive(value) {
        if (value.invoice) return;
        child.off('message', receive);
        resolve(value);
      }
      child.on('message', receive);
    }),
      delay(5000, undefined, { ref: false }).then(() => { throw new Error('Backend metrics timeout'); })])
      .then(value => value);
  }

  const pgStatements = process.env.PERF_PG_STATEMENTS === 'yes';
  async function redisExpiry(stage) {
    const ttls = [];
    let leases = 0;
    for await (const keys of redis.scanIterator({ MATCH:'catalog:v2:*', COUNT:128 })) {
      for (const key of keys) {
        if (key.endsWith(':lease')) leases++;
        ttls.push(redis.pTTL(key));
      }
      if (ttls.length >= 512) break;
    }
    const observed = await Promise.all(ttls);
    const live = observed.filter(ttl => ttl >= 0);
    report('expiry', { stage, sampled:observed.length, leases, vanished:observed.filter(ttl => ttl === -2).length,
      persistent:observed.filter(ttl => ttl === -1).length,
      minMs:live.length ? Math.min(...live) : null, maxMs:live.length ? Math.max(...live) : null });
  }

  async function metrics(command, stage) {
    const node = await Promise.all(replicas.map(child => {
      const current = probe(child);
      child.send(command);
      return current;
    }));
    const pg = (await db.query(`SELECT count(*)::int connections,
      count(*) FILTER (WHERE state='active' AND pid<>pg_backend_pid())::int active,
      count(*) FILTER (WHERE state='idle')::int idle,
      count(*) FILTER (WHERE wait_event_type IS NOT NULL AND wait_event_type<>'Client')::int waiting,
      count(*) FILTER (WHERE state='idle in transaction')::int idle_transaction,
      count(*) FILTER (WHERE wait_event_type='Lock')::int lock_waits,
      count(*) FILTER (WHERE xact_start < now()-interval '10 seconds')::int long_transactions
      FROM pg_stat_activity WHERE datname=current_database()`)).rows[0];
    const stats = await redis.info();
    const get = key => Number(/^([0-9]+)$/.exec(stats.split(/\r?\n/).find(line => line.startsWith(key+':'))?.slice(key.length+1))?.[1] ?? 0);
    const pgdb = (await db.query(`SELECT xact_commit,xact_rollback,deadlocks::int, temp_bytes::float,
      pg_database_size(current_database())::float AS bytes FROM pg_stat_database WHERE datname=current_database()`)).rows[0];
    const revisions = (await db.query('SELECT count(*)::int AS count FROM catalog_cache_revisions')).rows[0].count;
    const sql = pgStatements ? (await db.query(`SELECT coalesce(sum(calls),0)::float calls,
      coalesce(sum(total_exec_time),0)::float execution_ms,
      coalesce(max(max_exec_time),0)::float longest_ms
      FROM pg_stat_statements(false) WHERE dbid=(SELECT oid FROM pg_database WHERE datname=current_database())`)).rows[0] : null;
    if (node.some(item => item.cache.entries > 128 || item.cache.bytes > 8388608)) failure = Error('LRU resource limit');
    report('sample', { client:process.cpuUsage(),rss:process.memoryUsage.rss(),active,peak,command, stage, node, pg, pgdb, sql, revisions, redisBytes: get('used_memory'),
      redisCommands: get('total_commands_processed'), redisInput: get('total_net_input_bytes'),
      redisOutput: get('total_net_output_bytes'), redisEvicted: get('evicted_keys'),
      redisClients: get('connected_clients'), redisExpired: get('expired_keys'),
      redisKeys: Number(/^db0:keys=(\d+)/m.exec(stats)?.[1] ?? 0), calls, hits, misses });
    if (node.some(item => item.memory.rss > 700 * 1024 ** 2) ||
        pgdb.bytes > 900 * 1024 ** 2 || get('used_memory') > 96 * 1024 ** 2) failure = Error('Soak resource limit');
    return node;
  }

  try {
    await db.connect();
    await redis.connect();
    assert.equal((await db.query('SELECT count(*)::int AS count FROM stores')).rows[0].count, 0,
      'Start each measurement in an empty migrated database');
    if (process.env.PERF_REQUIRE_COLD === 'yes') assert.equal(await redis.dbSize(), 0, 'Use an empty dedicated Redis');
    const tenants = [];
    for (const size of fixture) tenants.push(await seed(db, size));
    report('profile', { commit: execFileSync('git',['rev-parse','HEAD'],{ encoding:'utf8' }).trim(),
      fixture, weights, tenantWeights: [50,30,20], clientsSteady, steady,
      harnessBlob: execFileSync('git',['hash-object',__filename],{ encoding:'utf8' }).trim(),
      node: process.version, postgres: db.serverVersion ?? (await db.query('SHOW server_version')).rows[0].server_version,
      redis: /^redis_version:([^\r\n]+)/m.exec(await redis.info('server'))?.[1] });
    for (const port of [basePort, basePort + 1]) {
      const child = fork(__filename, ['serve'], { execArgv: ['--expose-gc'], env: { ...process.env, PORT: String(port),
        STRIPE_WEBHOOK_SECRET: secret, CATALOG_CACHE_ENABLED: String(mode !== 'off'), CATALOG_LOCAL_CACHE_ENABLED: String(mode === 'local'),
        CATALOG_CACHE_METRICS: 'true' }, stdio: ['ignore', 2, 2, 'ipc'] });
      replicas.push(child);
      child.on('message', message => {
        if (message.invoice) invoices.set(message.invoice, (invoices.get(message.invoice) ?? 0)+1);
      });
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
    await http(basePort + 1, `/product/store/${n.shop}/options?page=1&limit=20`, { token: tenants[1].owner, expected: 403 });
    await http(basePort + 1, `/product/${n.products[1].id}?storeId=${n.shop}`, {
      method: 'PATCH', token: tenants[1].owner, data: { price: 9999 }, expected: 403,
    });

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
      cart:async(p,t,seq)=>{
        const items=[{productId:t.products[0].id,quantity:1}];
        items[0].quantity++;
        items.push({productId:t.products[3].id,quantity:1});
        if(seq%2===0)items.pop();
        const reply=await http(p,'/coupon/validate',{method:'POST',data:{storeId:t.shop,code:'BASKET',items},expected:201});
        assert.equal(reply.subtotal,1500*(seq%2===0?2:3));
        assert.ok(reply.valid&&reply.finalTotal<reply.subtotal);
      },
      storefront: async (p,t,seq) => {
        if(seq%1000===0) {
          const result=await http(p,'/auth/login',{method:'POST',expected:201,data:t.login});
          assert.ok(result.access_token);
        }
        return http(p,`/store/by-slug/${t.slug}?includeProducts=false`);
      },
      product: (p,t) => http(p,`/store/by-slug/${t.slug}?productId=${t.products[0].id}`),
      category: (p,t) => http(p,`/categories/store/${t.shop}`),
      search: (p,t) => http(p,`/product/manage/store/${t.shop}?page=1&limit=20&search=Fixture`, { token:t.owner }),
      options: (p,t) => http(p,`/product/store/${t.shop}/options?page=2&limit=20&search=Fixture`, { token:t.owner }),
      catalog: (p,t,seq) => {
        const offset = (seq % Math.floor(t.products.length/20))*20;
        return http(p,`/store/${t.shop}/catalog-cards`, {
          method:'POST', data:{ids:t.products.slice(offset,offset+20).map(row => row.id)},
        });
      },
      audit: (p,t) => http(p,`/audit-logs/store/${t.shop}?page=1&limit=20`, { token:t.owner }),
      price: (p,t,seq) => http(p,`/product/${t.products[1].id}?storeId=${t.shop}`, {
        method:'PATCH', token:t.owner, data:{price:1501+seq%25},
      }),
      stock: async (p,t,seq) => {
        const id = t.products[2].id;
        const current = await http(p,`/product/manage/store/${t.shop}/${id}`, { token:t.owner });
        const updated = await http(p,`/product/${id}?storeId=${t.shop}`, {
          method:'PATCH', token:t.owner, data:{stock:99000+seq%25,expectedStock:current.stock}, expected:[200,409],
        });
        if (updated.statusCode === 409) stockConflicts++;
        else assert.equal(updated.stock,99000+seq%25);
      },
      builder: async (p,t) => {
        const rows = await http(p,`/component/page/${t.page}`);
        assert.equal(rows.length, t.blocks);
        assert.equal(rows[0].config.content.text, t.slug);
      },
      analytics: (p,t) => http(p,`/analytics/store/${t.shop}?calendar=iso`, { token:t.owner }),
      inbox: (p,t) => http(p,'/notifications/my-notifications/page?limit=20', { token:t.buyer }),
      marketing: (p,t) => http(p,`/notifications/store/${t.shop}/marketing-status`, { token:t.owner }),
      order: (p,t) => http(p,`/order/store/${t.shop}?page=1&limit=20`, { token:t.owner }),
      save: (p,t) => http(p,`/component/store/${t.shop}/builder`, { method:'PUT', token:t.owner, data:{ config:{},
        pages:[{ id:t.page,title:t.slug,slug:t.slug,components:t.components }] } }),
      checkout: async (port,t,seq) => {
        const key = randomUUID();
        const card = seq % 9 === 0;
        const auth = seq % 2 === 0 ? t.buyer : undefined;
        const replay = seq % 5 === 0;
        const ship = seq % 5 === 1;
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

    const stages=[['warmup',10,10],['steady',clientsSteady,steady]];
    if(process.env.SPIKE==='yes')stages.push(['ramp',25,10],['ramp-high',50,10],['base',10,15],['peak',50,10],['return',10,20],['recovery',0,65]);
    for (const [label, clients, seconds] of stages) {
      stage=label;
      origin=performance.now();
      const started = performance.now();
      const elapsed = newMetric();
      const totalHttp = newMetric();
      const operationMetrics = Object.fromEntries(weights.map(([name]) => [name,newMetric()]));
      const httpMetrics = Object.fromEntries(weights.map(([name]) => [name,newMetric()]));
      const tenantOperations = Object.fromEntries(fixture.map(({ name }) => [name, 0]));
      const before = { calls,hits,misses };
      const workers = Array.from({length:clients}, (_,worker) => (async () => {
        await delay(worker % 25 * 5);
        while (performance.now() - started < seconds*1000 && !failure) {
          const seq = iteration++;
          const action = choose(seq);
          const share = (Math.floor(seq/100) + seq*13) % 10;
          const tenantIndex = share < 5 ? 0 : share < 8 ? 1 : 2;
          const tenant = tenants[tenantIndex];
          const tick = process.hrtime.bigint();
          const operation = operationMetrics[action];let succeeded=1;
          try {
            await requestMetrics.run({metrics:[totalHttp,httpMetrics[action]],seq,worker,action}, () => work[action](basePort+(worker%2),tenant,seq));
          } catch (error) {
            succeeded=0;operation.errors++;
            elapsed.errors++;
            if (error.name === 'TimeoutError' || error.name === 'AbortError') {
              operation.timeouts++;
              elapsed.timeouts++;
            }
            const key = `${action}: ${error.message}`;
            failures.set(key,(failures.get(key)??0)+1);
            if (error instanceof assert.AssertionError || elapsed.errors >= 25) failure = Error('Soak invariant or error limit');
          }
          const duration = process.hrtime.bigint()-tick;
          out.write([stage,seq,action,worker,0,(Number(duration)/1e6).toFixed(3),0,succeeded,0,0,0,'-',(Number(tick)/1e6-clockOffset-origin).toFixed(3)].join(',')+'\n');
          elapsed.histogram.record(duration);
          operation.histogram.record(duration);
          tenantOperations[fixture[tenantIndex].name]++;
          await delay(110+(worker%7)*7);
        }
      })());
      const monitoring = (async () => {
        do {
          await metrics('sample',label);
          await delay(Math.min(5000, Math.max(0, seconds*1000 - (performance.now()-started))));
        } while (performance.now() - started < seconds*1000 && !failure);
      })();
      await Promise.all([...workers, monitoring, ...(clients ? [] : [delay(seconds*1000)])]);
      const ms = performance.now()-started;
      await metrics(label === 'recovery' ? 'gc' : 'sample',label);
      report('stage', { label,clients,seconds:ms/1000,errors:elapsed.errors, calls:calls-before.calls,
        hits:hits-before.hits,misses:misses-before.misses, operations: summarize(elapsed), http: summarize(totalHttp),
        byOperation: Object.fromEntries(Object.entries(operationMetrics).map(([name,value]) => [
          name, { operations: summarize(value), http: summarize(httpMetrics[name]) },
        ])), tenantOperations,
        rps:totalHttp.histogram.count*1000/ms, opsPerSecond:elapsed.histogram.count*1000/ms, failures:[...failures] });
      if (failure) throw failure;
      if(clients && (totalHttp.errors/totalHttp.histogram.count>.01 || summarize(totalHttp).p95>1000))throw Error('Stage limit');
      await redisExpiry(label);
    }
    stage='verify';await metrics('finish');
    if (pgStatements) {
      const statements = (await db.query(`SELECT queryid::text, calls::float, mean_exec_time AS mean_ms,
        max_exec_time AS max_ms, total_exec_time AS total_ms FROM pg_stat_statements(false)
        WHERE dbid=(SELECT oid FROM pg_database WHERE datname=current_database())
        ORDER BY total_exec_time DESC LIMIT 10`)).rows;
      report('sql', { statements });
    }
    const orderIds = [...checkouts.keys()];
    const shops = tenants.map(t => t.shop);
    const pg = (await db.query(`SELECT
      (SELECT count(*)::int FROM products WHERE "storeId"=ANY($1::uuid[]) AND stock<0) negative_stock,
      (SELECT count(*)::int FROM orders WHERE id=ANY($2::uuid[])) matching_orders,
      (SELECT count(*)::int FROM checkout_attempts WHERE order_id=ANY($2::uuid[])) checkout_keys,
      (SELECT sum(100000-stock)::int FROM products WHERE id=ANY($6::uuid[])) debited_stock,
      (SELECT count(*)::int FROM orders WHERE store_id=ANY($1::uuid[])) total_orders,
      (SELECT count(*)::int FROM orders WHERE id=ANY($3::uuid[]) AND status='PROCESSING') settled,
      (SELECT count(*)::int FROM product_reservations WHERE session_id::text=ANY($3::uuid[]::text[])) remaining_reservations,
      (SELECT count(*)::int FROM catalog_cache_pending) pending_versions,
      (SELECT count(*)::int FROM orders WHERE id=ANY($4::uuid[]) AND status='SHIPPED') shipped,
      (SELECT "usedCount" FROM coupons WHERE id=$5) coupon_used,
      (SELECT count(*)::int FROM notifications WHERE store_id=ANY($1::uuid[]::text[]) AND message LIKE '%] Soak campaign') campaign_notices`,
      [shops,orderIds,webhookOrders,shippedOrders,coupon,tenants.map(t => t.products[0].id)])).rows[0];
    assert.equal(pg.negative_stock,0);
    assert.equal(pg.matching_orders,orderIds.length);
    assert.equal(pg.checkout_keys,orderIds.length);
    assert.equal(pg.total_orders, orderIds.length + tenants.reduce((sum,t) => sum+t.orders,0));
    for (const tenant of tenants) {
      const built = await http(basePort+1,`/component/page/${tenant.page}`);
      assert.equal(built.length, tenant.blocks);
      assert.ok(built.every(row => row.config.content.text === tenant.slug), 'Published data crossed tenants');
    }
    assert.equal(pg.debited_stock,orderIds.length);
    assert.equal(pg.shipped,shippedOrders.length);
    assert.equal(pg.coupon_used,1);
    assert.equal(pg.campaign_notices,tenants.length);
    assert.equal(pg.settled,webhookOrders.length);
    assert.equal(pg.remaining_reservations,0);
    assert.equal(pg.pending_versions,0);
    assert.equal(invoices.size,webhookOrders.length);
    assert.deepEqual([...invoices].flatMap(([id,count]) => count===1?[id]:[]).sort(),[...webhookOrders].sort());
    assert.equal(failures.size,0);
    report('invariants',{...pg,replays,stockConflicts,webhooks:webhookOrders.length,invoiceCalls:invoices.size});
  } finally {
    await Promise.all(replicas.map(async child => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const stopped = once(child,'exit');
      child.kill('SIGTERM');
      await Promise.race([stopped,delay(5000,undefined,{ref:false}).then(() => child.kill('SIGKILL'))]);
    }));
    out.end();await once(out,'finish');if (redis.isOpen) await redis.quit();
    await db.end();
  }
}

(process.argv[2] === 'serve' ? serve() : run()).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
