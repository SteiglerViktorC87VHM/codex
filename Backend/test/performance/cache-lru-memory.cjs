const assert = require('node:assert/strict');
const { CatalogCache } = require('../../dist/modules/catalog-cache');

assert.equal(typeof global.gc, 'function');
const utf8Payload = 81_920;
const scope = index => `/component/page/a0000000-0000-4000-8000-${String(index).padStart(12,'0')}`;

function heap() {
  global.gc();
  global.gc();
  return process.memoryUsage().heapUsed;
}

async function measure(enabled) {
  process.env.CATALOG_LOCAL_CACHE_ENABLED = String(enabled);
  const cache = new CatalogCache({
    query: async () => [{ epoch:'epoch',revision:'revision' }],
  });
  const fallback = () => { throw new Error('Memory probe should read the synthetic Redis value'); };
  cache.client = {
    isReady:true,isOpen:false,get:async key => JSON.stringify([key,Buffer.alloc(utf8Payload,97).toString()]),
  };
  heap();
  const baseline = heap();
  let requests = 0;
  let peakEntries = 0;
  let peakBytes = 0;
  for (let index=0;index<160;index++) {
    await cache.read(scope(index),fallback,()=>{});
    requests++;
    peakEntries=Math.max(peakEntries,cache.localEntries.size);
    peakBytes=Math.max(peakBytes,cache.localBytes);
  }
  const retained = heap() - baseline;
  cache.onModuleDestroy();
  const afterDestroy = heap() - baseline;
  assert.ok(peakBytes <= 8_388_608 && peakEntries <= 128);
  assert.equal(cache.localEntries.size,0);
  console.log(JSON.stringify({enabled,requests,peakEntries,peakBytes,retained,afterDestroy}));
}

measure(false).then(()=>measure(true)).catch(error=>{console.error(error);process.exitCode=1;});
