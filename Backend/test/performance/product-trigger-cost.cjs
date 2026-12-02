const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createHistogram } = require('node:perf_hooks');
const { Client } = require('pg');

assert.equal(process.env.PERF_SYNTHETIC, 'yes');
// This experiment toggles one trigger and requires its own disposable database.
assert.equal(process.env.DATABASE_NAME, 'codex_phase15triggerperf');
assert.ok(['127.0.0.1', 'localhost'].includes(process.env.DATABASE_HOST));
assert.equal(process.env.DATABASE_URL, undefined);

const options = { host:process.env.DATABASE_HOST,port:Number(process.env.DATABASE_PORT),
  user:process.env.DATABASE_USER,password:process.env.DATABASE_PASS,database:process.env.DATABASE_NAME };

async function run() {
  const admin = new Client(options);
  const clients = Array.from({length:4},()=>new Client(options));
  await admin.connect();
  try {
    await Promise.all(clients.map(client=>client.connect()));
    const marker = randomUUID();
    const user = (await admin.query("INSERT INTO users(email,password,role) VALUES($1,'unused','store_owner') RETURNING id",
      [marker+'@example.test'])).rows[0].id;
    const store = (await admin.query('INSERT INTO stores(name,slug,"ownerId") VALUES ($1,$1,$2) RETURNING id',[marker,user])).rows[0].id;
    const category = (await admin.query('INSERT INTO category(name,slug,"storeId") VALUES($1,$1,$2) RETURNING id',[marker,store])).rows[0].id;
    const products = (await admin.query(`INSERT INTO products(name,price,stock,"storeId","categoryId")
      SELECT 'Fixture '||n,100,1,$1,$2 FROM generate_series(1,4) n RETURNING id`,[store,category])).rows;
    for (const [run,enabled] of [true,false,false,true,false,true,true,false].entries()) {
      // Only test UPDATE on this table. Keep the product compatibility triggers in the application schema.
      await admin.query(enabled ? 'ALTER TABLE products ENABLE TRIGGER catalog_revisions_update'
        : 'ALTER TABLE products DISABLE TRIGGER catalog_revisions_update');
      const timing = createHistogram();
      const start = performance.now();
      await Promise.all(clients.map(async (client,index) => {
        for(let i=0;i<200;i++){
          const tick=process.hrtime.bigint();
          await client.query({name:'fixture-stock',text:'UPDATE products SET stock=stock+1 WHERE id=$1',values:[products[index].id]});
          timing.record(process.hrtime.bigint()-tick);
        }
      }));
      console.log(JSON.stringify({ run,enabled,updates:timing.count,rps:+(timing.count*1000/(performance.now()-start)).toFixed(1),
        p50Ms:timing.percentile(50)/1e6,p95Ms:timing.percentile(95)/1e6,p99Ms:timing.percentile(99)/1e6 }));
    }
    const { rows } = await admin.query('SELECT stock FROM products WHERE id=ANY($1::uuid[])',[products.map(product=>product.id)]);
    assert.ok(rows.every(row=>row.stock===1601));
  } finally {
    try { await admin.query('ALTER TABLE products ENABLE TRIGGER catalog_revisions_update'); }
    finally { await Promise.all([...clients,admin].map(client=>client.end())); }
  }
}

run().catch(error=>{console.error(error);process.exitCode=1;});
