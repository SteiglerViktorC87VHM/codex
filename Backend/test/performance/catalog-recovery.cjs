const assert = require('node:assert/strict');
const { fork } = require('node:child_process');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
const { Client } = require('pg');
const { createClient } = require('@keyv/redis');
const jwt = require('jsonwebtoken');

assert.equal(process.env.PERF_SYNTHETIC, 'yes');
if (process.env.PERF_CATALOG_DIAGNOSTIC === 'yes') assert.equal(process.env.REDIS_PORT, '26429');
assert.match(process.env.DATABASE_NAME || '', /^codex_.*perf$/);
for (const name of ['DATABASE_HOST', 'REDIS_HOST']) {
  assert.ok(['127.0.0.1', 'localhost'].includes(process.env[name]));
}
for (const name of ['DATABASE_URL', 'REDIS_URL', 'DATABASE_MIGRATION_URL']) {
  assert.equal(process.env[name], undefined);
}

const addresses = [3905, 3906].map(port => `http://localhost:${port}`);
const pgOptions = {
  host: process.env.DATABASE_HOST, port: Number(process.env.DATABASE_PORT),
  user: process.env.DATABASE_USER, password: process.env.DATABASE_PASS,
  database: process.env.DATABASE_NAME,
};
const redis = createClient({
  socket: { host: process.env.REDIS_HOST, port: Number(process.env.REDIS_PORT), reconnectStrategy: false },
  disableOfflineQueue: true,
}).on('error', () => {});
const pg = new Client(pgOptions);

async function ready(address) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const response = await fetch(address + '/health/ready').catch(() => undefined);
    if (response?.ok) return;
    await sleep(250);
  }
  throw new Error('Synthetic backend failed to become ready');
}

async function run() {
  await pg.connect();
  await redis.connect();
  const replicas = [];
  try {
    const owner = randomUUID();
    const admin = randomUUID();
    const [first, second] = [randomUUID(), randomUUID()];
    const [page, otherPage] = [randomUUID(), randomUUID()];
    const suffix = randomUUID();
    await pg.query("INSERT INTO users (id,email,password,role) VALUES ($1,$2,'unused','store_owner')", [owner, suffix + '@example.test']);
    await pg.query("INSERT INTO users (id,email,password,role) VALUES ($1,$2,'unused','admin')", [admin, admin + '@example.test']);
    await pg.query('INSERT INTO stores (id,name,slug,"ownerId") VALUES ($1::uuid,$1::uuid::text,$1::uuid::text,$3),($2::uuid,$2::uuid::text,$2::uuid::text,$3)', [first, second, owner]);
    await pg.query('INSERT INTO pages (id,title,slug,"storeId") VALUES ($1,\'One\',\'one\',$3),($2,\'Two\',\'two\',$4)', [page, otherPage, first, second]);
    await pg.query(`INSERT INTO components (type,config,"pageId","order")
      SELECT 'TEXT', jsonb_build_object('content',jsonb_build_object('text','first-'||n)), $1::uuid,n FROM generate_series(1,60) n
      UNION ALL SELECT 'TEXT','{"content":{"text":"other"}}'::jsonb,$2::uuid,1`, [page, otherPage]);

    for (const address of addresses) {
      const child = fork('dist/main.js', [], {
        env: { ...process.env, PORT: new URL(address).port, CATALOG_CACHE_ENABLED: 'true' },
        stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      });
      replicas.push([child, once(child, 'exit')]);
      await ready(address);
    }

    const scope = `/component/page/${page}`;
    const read = async (index, path = scope) => {
      const response = await fetch(addresses[index] + path, { signal: AbortSignal.timeout(4000) });
      assert.equal(response.status, 200);
      return { cache: response.headers.get('x-cache'), items: await response.json() };
    };
    const cold = await Promise.all(Array.from({length: 12}, (_, i) => read(i % 2)));
    assert.ok(cold.every(r => r.items[0].config.content.text === 'first-1'));
    const misses = cold.filter(r => r.cache === 'MISS').length;
    console.log(JSON.stringify({ coldReaders: cold.length, misses, hits: cold.filter(r => r.cache === 'HIT').length }));
    // In diagnostic mode keep the original criterion, but collect the other outcomes before asserting.
    const diagnostic = process.env.PERF_CATALOG_DIAGNOSTIC === 'yes';
    if (!diagnostic) assert.equal(misses, 1);
    assert.equal((await read(1, `/component/page/${otherPage}`)).items[0].config.content.text, 'other');

    const oldKeys = await redis.keys(`catalog:v2:*:${scope}:*`);
    assert.equal(oldKeys.length, 1);
    assert.equal((await read(1)).cache, 'HIT');
    await pg.query('BEGIN');
    await pg.query('UPDATE components SET config = $2 WHERE "pageId" = $1', [page, { content: { text: 'rolled-back' } }]);
    await pg.query('ROLLBACK');
    assert.deepEqual(await read(0), await read(1));
    assert.equal((await read(0)).items[0].config.content.text, 'first-1');
    const bearer = jwt.sign({ sub: owner, role: 'store_owner', pv: 0 }, process.env.JWT_SECRET, { expiresIn: '10m' });
    const admission = await fetch(addresses[0] + `/component/store/${first}/builder-revision`, {
      headers: { Authorization: 'Bearer ' + bearer },
    });
    assert.equal(admission.status, 200);
    const { revision } = await admission.json();
    await redis.sendCommand(['CLIENT', 'PAUSE', '2200', 'ALL']);
    try {
      const saved = await fetch(addresses[0] + `/component/store/${first}/builder`, {
        method: 'PUT', signal: AbortSignal.timeout(1200),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + bearer, 'X-Builder-Revision': revision },
        body: JSON.stringify({ config: {}, pages: [{
          id: page, title: 'One', slug: 'one',
          components: [{ type: 'TEXT', config: { content: { text: 'saved-in-outage' } } }],
        }] }),
      });
      assert.equal(saved.status, 200);
      const during = await read(1);
      assert.equal(during.cache, 'MISS');
      assert.equal(during.items[0].config.content.text, 'saved-in-outage');
      const denied = await fetch(addresses[0] + '/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'local-redis-fixture@example.test', password: 'unused' }),
      });
      assert.equal(denied.status, 503);
    } finally {
      await redis.sendCommand(['CLIENT', 'UNPAUSE']);
    }
    await sleep(800);
    assert.equal((await redis.mGet(oldKeys)).every(Boolean), true);
    for (const index of [0, 1]) {
      assert.equal((await read(index)).items[0].config.content.text, 'saved-in-outage');
    }
    assert.equal((await read(1)).cache, 'HIT');

    // A loader holds the old payload while another writer commits a new revision.
    await pg.query('UPDATE components SET config = $2 WHERE "pageId" = $1', [page, { content: { text: 'snapshot' } }]);
    const { CatalogCache } = require('../../dist/modules/catalog-cache');
    const held = new CatalogCache({ query: (sql, params) => pg.query(sql, params).then(result => result.rows) });
    try {
      const pending = Promise.withResolvers();
      const release = Promise.withResolvers();
      const overlapping = held.read(scope, async () => {
        const snapshot = await pg.query('SELECT config FROM components WHERE "pageId" = $1', [page]);
        pending.resolve();
        await release.promise;
        return snapshot.rows;
      }, () => {});
      await pending.promise;
      await pg.query('UPDATE components SET config = $2 WHERE "pageId" = $1', [page, { content: { text: 'new-revision' } }]);
      release.resolve();
      assert.equal((await overlapping)[0].config.content.text, 'snapshot');
      assert.equal((await read(0)).items[0].config.content.text, 'new-revision');
      assert.equal((await read(1)).items[0].config.content.text, 'new-revision');
    } finally { held.onModuleDestroy(); }

    const category = (await pg.query(
      'INSERT INTO category (name,slug,"storeId") VALUES ($1,$1,$2) RETURNING id', [suffix, first],
    )).rows[0].id;
    const products = (await pg.query(
      `INSERT INTO products (name,price,"storeId","categoryId") VALUES ('A',10,$1,$2),('B',10,$1,$2) RETURNING id`,
      [first, category],
    )).rows;
    const readCard = async (index, store) => {
      const response = await fetch(addresses[index] + `/store/${store}/catalog-cards`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [products[0].id] }),
      });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      return response.json();
    };
    assert.equal((await readCard(0, first))[0].price, '10.00');
    assert.deepEqual(await readCard(1, second), []);
    await pg.query('UPDATE products SET price = 12 WHERE id = $1', [products[0].id]);
    for (const index of [0, 1]) assert.equal((await readCard(index, first))[0].price, '12.00');
    const path = `/product/store/${first}`;
    const productRead = async index => {
      const response = await fetch(addresses[index] + path, { headers: { Authorization: 'Bearer ' + bearer } });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('x-cache'), null);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      return response.json();
    };
    assert.ok((await productRead(0)).every(product => product.category.name === suffix));
    await pg.query("UPDATE category SET name = 'renamed' WHERE id = $1", [category]);
    assert.ok((await productRead(1)).every(product => product.category.name === 'renamed'));

    const writers = [new Client(pgOptions), new Client(pgOptions)];
    try {
      await Promise.all(writers.map(async (writer, index) => {
        await writer.connect();
        await writer.query('BEGIN');
        await writer.query("SET LOCAL lock_timeout = '750ms'");
        await writer.query('UPDATE products SET stock = 2 WHERE id = $1', [products[index].id]);
      }));
      // Both independent writes must reach this point before either transaction commits.
      await Promise.all(writers.map(writer => writer.query('COMMIT')));
    } finally { await Promise.all(writers.map(writer => writer.end())); }
    assert.ok((await productRead(0)).every(product => product.stock === 2));
    assert.ok((await productRead(1)).every(product => product.stock === 2));
    assert.equal((await pg.query('SELECT count(*)::int AS count FROM catalog_cache_pending')).rows[0].count, 0);

    assert.equal((await fetch(addresses[1] + path)).status, 401);
    const clearCache = (index, token) => fetch(addresses[index] + '/system-settings/cache/clear', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token },
    });
    assert.equal((await clearCache(1, bearer)).status, 403);
    const adminToken = jwt.sign({ sub: admin, role: 'admin', pv: 0 }, process.env.JWT_SECRET, { expiresIn: '10m' });
    assert.equal((await clearCache(0, adminToken)).status, 201);
    assert.equal((await read(1)).cache, 'MISS');
    assert.equal((await read(0)).cache, 'HIT');
    const readSettings = async index => {
      const response = await fetch(addresses[index] + '/system-settings');
      assert.equal(response.status, 200);
      return response.json();
    };
    const updateSettings = async (index, message) => {
      const response = await fetch(addresses[index] + '/system-settings', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminToken },
        body: JSON.stringify({ maintenance_message: message }),
      });
      assert.equal(response.status, 200);
      return response.json();
    };
    const settings = await readSettings(0);
    assert.deepEqual(await readSettings(1), settings);
    try {
      await updateSettings(0, suffix);
      assert.equal((await readSettings(1)).maintenance_message, suffix);
    } finally { await updateSettings(1, settings.maintenance_message); }

    const logout = (index, token) => fetch(addresses[index] + '/auth/logout', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token },
    });
    assert.equal((await logout(0, bearer)).status, 204);
    for (const address of addresses) {
      const denied = await fetch(address + path, { headers: { Authorization: 'Bearer ' + bearer } });
      assert.equal(denied.status, 401);
    }
    assert.equal((await logout(0, adminToken)).status, 204);
    assert.equal((await clearCache(1, adminToken)).status, 401);

    if (diagnostic) {
      assert.equal(process.env.REDIS_PORT, '26429');
      await read(0);
      assert.equal((await read(0)).cache, 'HIT');
      await sleep(3200);
      const localExpiry = (await read(0)).cache;
      assert.equal(localExpiry, 'HIT');
      const started = Date.now();
      await sleep(61000);
      const expired = await read(1);
      const repeat = await read(0);
      console.log(JSON.stringify({localExpiry, elapsed: Date.now()-started, expired:expired.cache, repeat:repeat.cache, content:expired.items.length}));
      assert.equal(expired.cache, 'MISS');
      assert.equal(repeat.cache, 'HIT');
      assert.deepEqual(expired.items, repeat.items);
      assert.equal(misses, 1);
    }
    console.log('Two replicas: one cold fill, tenant isolation, rollback, outage write with retained keys, overlapping fill, uncached cards, stock and settings, protected invalidation, and token revocation.');
  } finally {
    for (const [replica] of replicas) replica.kill('SIGTERM');
    await Promise.all(replicas.map(([, done]) => done));
    if (redis.isOpen) await redis.quit();
    await pg.end();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
