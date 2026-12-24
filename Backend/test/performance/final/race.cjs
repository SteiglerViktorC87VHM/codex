require('./pool.cjs');
// Backend working directory, new migrated perf26_race test database only
const mod = require('module').createRequire(process.cwd() + '/package.json'),
  assert = require('node:assert/strict');
const { setTimeout: sleep } = require('node:timers/promises');
assert.match(process.env.DATABASE_NAME, /^perf26_race(_[a-z0-9]+)?$/);
assert.equal(process.env.DATABASE_PORT, '25432');
assert.equal(process.env.DATABASE_HOST, '127.0.0.1');
assert(!process.env.DATABASE_URL);
assert.equal(process.env.PERF_SYNTHETIC, 'yes');
assert.equal(process.env.REDIS_HOST, '127.0.0.1');
assert(!process.env.REDIS_URL);
assert.equal(process.env.SMTP_HOST, '127.0.0.1');
console.log(
  require('child_process')
    .execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' })
    .trim(),
);
async function run() {
  const app = await mod('@nestjs/core').NestFactory.createApplicationContext(
    mod('./dist/app.module').AppModule,
    { logger: false, abortOnError: false },
  );
  const db = app.get(mod('typeorm').DataSource),
    q = (sql, p = []) => db.query(sql, p),
    one = async (...args) => (await q(...args))[0];
  const read = (name, file) => app.get(mod('./dist/modules/' + file)[name]);
  const hook = read(
    'WebhookEventService',
    'webhook-event/webhook-event.service',
  );
  try {
    assert.equal((await one('select count(*) n from users')).n, '0');
    const pw = require('crypto').randomUUID(),
      email = 'sv@example.test';
    const uid = (
      await one(
        "insert into users(email,password,role) values($1,$2,'store_owner') returning id",
        [email, await mod('bcrypt').hash(pw, 6)],
      )
    ).id;
    const shop = (
      await one(
        "insert into stores(name,slug,\"ownerId\") values('sv','sv',$1) returning id",
        [uid],
      )
    ).id;
    const cat = (
      await one(
        `insert into category(name,slug,"storeId") values('sv','sv',$1) returning id`,
        [shop],
      )
    ).id;
    const item = (
      await one(
        'insert into products(name,price,stock,"categoryId","storeId") values(\'sv\',123,11,$2,$1) returning id',
        [shop, cat],
      )
    ).id;
    const orders = read('OrderService', 'order/order.service');
    const actor = {
      role: 'user',
      userId: (
        await one(
          "insert into users(email,password,role) values('client@example.test','fixture','user') returning id",
        )
      ).id,
    };
    orders.mailService = { sendOrderConfirmation: async () => {} };
    orders.notificationService = {
      sendStoreAlert: async () => {},
      sendToUser: async () => {},
    };
    orders.installedPluginService = {
      findAllByStore: async () => [
        {
          enabled: true,
          config: {},
          plugin: { category: 'payment', identifier: 'stripe-payment' },
        },
      ],
    };
    let calls = 0;
    const savedProvider = mod('./dist/modules/payment/payment.factory')
      .PaymentFactory.getProvider;
    mod('./dist/modules/payment/payment.factory').PaymentFactory.getProvider =
      () => ({
        createPaymentIntent: async () => {
          calls++;
          await sleep(600);
          return { paymentIntentId: 'pi_123', clientSecret: 'fixture' };
        },
      });
    const body = {
      store_id: shop,
      customerEmail: email,
      customerName: 'Fixture',
      city: 'Pecs',
      address: 'Minta 1',
      phone: '123456789',
      total: 1,
      items: [
        { product_id: item, product_name: 'sv', quantity: 1, unit_price: 1 },
      ],
    };
    const uuid = require('crypto').randomUUID;
    await q('update products set stock=1');
    await q(
      "create function sv_error() returns trigger language plpgsql as $$ begin raise exception 'SV_TEST %',TG_TABLE_NAME; end $$",
    );
    await q(
      'create trigger sv_fault before insert on checkout_attempts for each row execute function sv_error()',
    );
    await assert.rejects(
      orders.create({ ...body, paymentMethod: 'cash' }, actor, uuid()),
      /SV_TEST checkout_attempts/,
    );
    const count = async (t) => +(await one('select count(*) n from ' + t)).n;
    for (const t of ['orders', 'order_items', 'checkout_attempts'])
      assert.equal(await count(t), 0);
    assert.equal((await one('select stock from products')).stock, 1);
    console.log(
      'K1 after checkout_attempts failure orders=items=attempts=0 stock=1',
    );
    await q('drop trigger sv_fault on checkout_attempts');
    const make = () =>
      orders.create({ ...body, paymentMethod: 'card' }, actor, uuid());
    const ab = await Promise.all(Array.from({ length: 50 }, make));
    assert.equal(await count('product_reservations'), 0);
    await q('update products set price=765');
    assert.deepEqual(
      (await q('select unit_price from order_items')).map((r) => +r.unit_price),
      Array(50).fill(123),
    );
    console.log(
      'K2 50 PENDING orders, no reservations, subsequent price=765, all unit prices=123',
    );
    const pay = (id) =>
      orders.createPaymentIntent(123, id, shop, undefined, undefined, actor);
    const began = performance.now();
    const results = await Promise.allSettled(ab.map((t) => pay(t.id)));
    const timeouts = results.filter(
      (r) => r.status === 'rejected' && r.reason?.message?.includes('timeout'),
    ).length;
    console.log(
      JSON.stringify({
        phase: 'pay',
        ms: performance.now() - began,
        pool: db.driver.master.options.max,
        timeouts,
        success: results.filter((r) => r.status === 'fulfilled').length,
        unexpected: results.filter(
          (r) => r.status === 'rejected' && r.reason?.getStatus?.() !== 400,
        ).length,
      }),
    );
    if (timeouts)
      console.log(
        results
          .find(
            (r) =>
              r.status === 'rejected' && r.reason?.message?.includes('timeout'),
          )
          .reason.stack.split('\n')
          .slice(0, 10),
      );

    console.log(
      results.map((r) => (r.status === 'fulfilled' ? 'ok' : r.reason.message)),
    );
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(calls, 1);
    const win = ab[results.findIndex((r) => r.status === 'fulfilled')].id;
    const held = async () =>
      +(
        await one(
          'select coalesce(sum(quantity),0) n from product_reservations',
        )
      ).n;
    assert.equal(await held(), 1);
    assert.equal((await one('select stock from products')).stock, 1);
    console.log(
      'K3 one reservation for last unit, provider mock calls=1, book stock=1',
    );
    await q(
      "update product_reservations set expires_at=now()-interval '1 minute'",
    );
    await q(
      "update orders set payment_attempt_expires_at=now()-interval '1 minute' where id=$1",
      [win],
    );
    await assert.rejects(
      orders.create({ ...body, paymentMethod: 'cash' }, actor, uuid()),
      (e) => e.getStatus() === 400,
    );
    assert.equal(await held(), 1);
    console.log(
      'K4 expired unresolved card reservation retained, cash order refused',
    );
    mod('./dist/modules/payment/payment.factory').PaymentFactory.getProvider =
      savedProvider;
    await hook.processPaymentWebhook('stripe', {
      id: 'evt_123',
      type: 'payment_intent.canceled',
      data: {
        object: {
          object: 'payment_intent',
          id: 'pi_123',
          amount: 12300,
          currency: 'huf',
          amount_received: 0,
          status: 'canceled',
          metadata: { order_id: win, session_id: win },
        },
      },
    });
    assert.equal(await held(), 0);
    assert.equal(
      (await one('select status from orders where id=$1', [win])).status,
      'CANCELLED',
    );
    console.log(
      'K5 verified business payload, status=CANCELLED reserved=0 (service level, signature not tested)',
    );
    const race = async (label, howMany, work) => {
      const began = performance.now();
      const rows = await Promise.all(
        Array.from({ length: howMany }, async (_, i) => {
          const start = performance.now();
          try {
            const row = await work(i);
            return { id: row.id, status: 201, ms: performance.now() - start };
          } catch (e) {
            return {
              status: e.getStatus?.() || 0,
              ms: performance.now() - start,
            };
          }
        }),
      );
      const ids = new Set(rows.filter((r) => r.id).map((r) => r.id));
      console.log(
        JSON.stringify({
          label,
          ms: performance.now() - began,
          distinct: ids.size,
          rows: rows.map(({ ms, status }) => ({ ms, status })),
        }),
      );
      assert.equal(ids.size, 1);
      assert.ok(rows.every((r) => [201, 400, 409].includes(r.status)));
      return rows.filter((r) => r.status === 201).length;
    };
    const cash = (key, extra = {}) =>
      orders.create({ ...body, paymentMethod: 'cash', ...extra }, actor, key);
    assert.equal(await race('last', 100, () => cash(uuid())), 1);
    assert.equal((await one('select stock from products')).stock, 0);
    await q('update products set stock=101');
    const shared = uuid();
    assert.equal(await race('same', 50, () => cash(shared)), 50);
    assert.equal((await one('select stock from products')).stock, 100);
    await q(
      `insert into coupons("storeId",code,"discountValue","maxUses") values ($1,'RACE',10,1)`,
      [shop],
    );
    assert.equal(
      await race('coupon', 50, () => cash(uuid(), { couponCode: 'RACE' })),
      1,
    );
    const final = await one(
      `select (select count(*)::int from orders) orders,(select count(*)::int from checkout_attempts) attempts, (select count(*)::int from order_items) items,(select count(*)::int from product_reservations) reservations, (select stock from products) stock, (select "usedCount" from coupons) used`,
    );
    console.log(JSON.stringify(final));
    assert.deepEqual(final, {
      orders: 53,
      attempts: 53,
      items: 53,
      reservations: 0,
      stock: 99,
      used: 1,
    });
    const cache = app.get(mod('./dist/modules/catalog-cache').CatalogCache);
    const pg = (
      await one(
        "insert into pages(title,slug,\"storeId\") values('old','first',$1) returning id",
        [shop],
      )
    ).id;
    const scope = '/page/store/' + shop;
    let hits = 0;
    const get = () =>
      cache.read(
        scope,
        () => q('select title from pages where "storeId"=$1', [shop]),
        () => hits++,
      );
    await get();
    assert.equal((await get())[0].title, 'old');
    assert.equal(hits, 1);
    await q("update pages set title='new' where id=$1", [pg]);
    assert.equal((await get())[0].title, 'new');
    console.log(
      'K6 warm page list, after SQL commit new title returned; hits=' + hits,
    );
    const comp = (
      await one(
        'insert into components(type,config,"pageId","order") values(\'TEXT\',\'{}\',$1,1) returning id',
        [pg],
      )
    ).id;
    const direct = () => q('select config from components where id=$1', [comp]);
    const cached = () =>
      cache.read('/component/page/' + pg, direct, () => hits++);
    await cached();
    await cached();
    assert.equal(hits, 2);
    await q(
      "update components set config=jsonb_build_object('text','updated') where id=$1",
      [comp],
    );
    assert.deepEqual(await cached(), await direct());
    assert.equal((await cached())[0].config.text, 'updated');
    console.log(
      'K7 warm component list -> committed SQL update -> refreshed cache matches direct DB read',
    );
    if (
      results.some(
        (r) => r.status === 'rejected' && r.reason?.getStatus?.() !== 400,
      )
    )
      throw new Error('Unexpected payment reservation failure');
  } finally {
    await app.close();
  }
}
run()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e.message, e.stack?.split('\n').slice(1, 5));
    process.exit(1);
  });
