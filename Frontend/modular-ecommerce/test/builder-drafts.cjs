const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { request } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const { launchBrowser } = require('./browser-engine.cjs');

assert.equal(process.env.SMOKE_SYNTHETIC_DB, 'yes');
const apiOrigin = new URL(process.env.SMOKE_API_URL);
const webOrigin = new URL(process.env.SMOKE_WEB_URL);
const local = ['localhost', '127.0.0.1'];
assert.ok(local.includes(apiOrigin.hostname) && local.includes(webOrigin.hostname));

async function run() {
  const api = await request.newContext({ baseURL: apiOrigin.href });
  const browser = await launchBrowser();
  try {
    const email = `draft-${randomUUID()}@example.test`;
    const password = randomUUID();
    assert.equal((await api.post('/user', { data: { email, password, role: 'store_owner' } })).status(), 201);
    const login = async (email, password) => {
      const response = await api.post('/auth/login', { data: { email, password } });
      assert.equal(response.status(), 201);
      return (await response.json()).access_token;
    };
    const token = await login(email, password);
    const headers = { Authorization: 'Bearer ' + token };
    const makeStore = async () => {
      const created = await api.post('/store', { headers, data:{name:`Draft shop ${randomUUID()}`} });
      assert.equal(created.status(),201);
      const shop = await created.json();
      const page = await api.post('/page', { headers, data:{storeId:shop.id,title:'Home',slug:'home',isHome:true} });
      assert.equal(page.status(),201);
      const record = await page.json();
      const result = await api.put(`/component/page/${record.id}/sync`, { headers, data:[
        { type:'TEXT',order:0,config:{content:{text:'Published fixture'},styles:{}} },
      ]});
      assert.equal(result.status(),200);
      return { id:shop.id, page:record.id };
    };
    const store = await makeStore();
    const other = await makeStore();
    const url = id => new URL(`/stores/${id}/builder`,webOrigin).href;
    const context = await browser.newContext({ viewport:{width:1440,height:1000} });
    await context.route('**/*', route => local.includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort());
    const first = await context.newPage();
    await first.goto(new URL('/login', webOrigin).href);
    await first.evaluate(value => localStorage.setItem('token',value),token);
    const canvas = page => page.getByRole('region',{name:'Szerkesztővászon'});
    const hasText = (page,text) => canvas(page).getByText(text,{exact:true}).waitFor();
    const edit = async (page, from, to) => {
      await canvas(page).getByText(from,{exact:true}).click();
      await page.getByLabel('SZÖVEG TARTALMA').fill(to);
      await hasText(page,to);
    };
    const durable = page => page.getByRole('status').filter({hasText:'Helyi vázlat elmentve'}).waitFor();
    const storeText = async expected => {
      const result=await api.get(`/component/page/${store.page}`);
      assert.equal(result.status(),200);
      assert.equal((await result.json())[0].config.content.text,expected);
    };
    const save = page => page.getByRole('button',{name:'MENTÉS ADATBÁZISBA'});
    const confirm = page => page.once('dialog', dialog => dialog.accept());

    await first.goto(url(store.id));
    await hasText(first,'Published fixture');
    await context.setOffline(true);
    await edit(first,'Published fixture','Offline draft');
    await durable(first);
    await context.setOffline(false);
    await storeText('Published fixture');
    await first.close();

    const author = await context.newPage();
    await author.goto(url(store.id));
    await hasText(author,'Published fixture');
    await author.getByRole('button',{name:'Folytatás a vázlatból'}).click();
    await hasText(author,'Offline draft');
    await durable(author);
    await storeText('Published fixture');

    const parallel = await context.newPage();
    await parallel.goto(url(store.id));
    await parallel.getByRole('button',{name:'Szerverállapot használata'}).click();
    await edit(parallel,'Published fixture','Parallel draft');
    await parallel.getByRole('button',{name:'Visszavonás',exact:true}).click();
    await hasText(parallel,'Published fixture');
    await parallel.getByRole('button',{name:'Újraalkalmazás',exact:true}).click();
    await hasText(parallel,'Parallel draft');
    await canvas(parallel).getByLabel('Oldal tartalma').focus();
    await parallel.keyboard.press('Control+z');
    await hasText(parallel,'Published fixture');
    await parallel.keyboard.press('Control+Shift+z');
    await hasText(parallel,'Parallel draft');
    await durable(parallel);
    await save(author).click();
    await author.getByRole('status').filter({hasText:'sikeresen mentve'}).waitFor();
    await storeText('Offline draft');

    await save(parallel).click();
    await parallel.getByRole('alert').filter({hasText:'A szerveren újabb Builder-verzió van'}).waitFor();
    await hasText(parallel,'Parallel draft');
    await storeText('Offline draft');
    await parallel.getByRole('button',{name:'Vázlat megőrzése és újratöltés'}).click();
    await parallel.getByRole('button',{name:'Folytatás a vázlatból'}).click();
    await hasText(parallel,'Parallel draft');
    assert.equal(await save(parallel).isDisabled(),true);
    confirm(parallel);
    await parallel.getByRole('button',{name:'Vázlat alkalmazása a megnyitott szerververzióra'}).click();
    await save(parallel).click();
    await parallel.getByRole('status').filter({hasText:'sikeresen mentve'}).waitFor();
    await storeText('Parallel draft');
    await author.close();
    await parallel.waitForFunction(() => new Promise(resolve => {
      const opening = indexedDB.open('store-builder-drafts', 1);
      opening.onsuccess = () => {
        const db = opening.result;
        const tx = db.transaction('metadata');
        const count = tx.objectStore('metadata').count();
        count.onsuccess = () => resolve(count.result === 0);
        tx.oncomplete = () => db.close();
      };
    }));

    await edit(parallel,'Parallel draft','Discard isolated draft');
    await durable(parallel);
    if (process.env.SMOKE_ADMIN_PASSWORD) {
      const admin = await login('admin@platform.hu',process.env.SMOKE_ADMIN_PASSWORD);
      await parallel.evaluate(value => localStorage.setItem('token',value),admin);
      await parallel.goto(url(store.id));
      await hasText(parallel,'Parallel draft');
      assert.equal(await parallel.getByRole('button',{name:'Folytatás a vázlatból'}).count(),0);
      await parallel.evaluate(value => localStorage.setItem('token',value),token);
    }
    await parallel.goto(url(other.id));
    await hasText(parallel,'Published fixture');
    assert.equal(await parallel.getByRole('button',{name:'Folytatás a vázlatból'}).count(),0);
    await parallel.goto(url(store.id));
    await hasText(parallel,'Parallel draft');
    confirm(parallel);
    await parallel.getByRole('button',{name:'Vázlat elvetése'}).click();
    await parallel.getByRole('button',{name:'Vázlat elvetése'}).waitFor({state:'detached'});
    await storeText('Parallel draft');
    await edit(parallel,'Parallel draft','Revocation fixture');
    await durable(parallel);
    await parallel.reload();
    const recover = parallel.getByRole('button',{name:'Folytatás a vázlatból'});
    await recover.waitFor();
    assert.equal((await api.post('/auth/logout',{headers})).status(),204);
    await recover.click();
    await parallel.waitForURL(/\/login$/);
    assert.equal(await canvas(parallel).count(),0);
    await storeText('Parallel draft');
    const freshToken = await login(email,password);
    await parallel.evaluate(value => localStorage.setItem('token',value),freshToken);
    await parallel.goto(url(store.id));
    await parallel.getByRole('button',{name:'Folytatás a vázlatból'}).click();
    await hasText(parallel,'Revocation fixture');
    await durable(parallel);
    const removed = await api.delete(`/store/${store.id}`, {
      headers: { Authorization: 'Bearer ' + freshToken },
    });
    assert.ok(removed.ok());
    await parallel.reload();
    await parallel.getByRole('alert').filter({ hasText: 'Nem sikerült betölteni a boltszerkesztőt' }).waitFor();
    assert.equal(await recover.count(), 0);

    await parallel.goto(url(other.id));
    await edit(parallel, 'Published fixture', 'Expired draft fixture');
    await durable(parallel);
    const expiredId = await parallel.evaluate(shop => new Promise((resolve, reject) => {
      const opening = indexedDB.open('store-builder-drafts', 1);
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const db = opening.result;
        const tx = db.transaction('metadata', 'readwrite');
        const metadata = tx.objectStore('metadata');
        const rows = metadata.getAll();
        let draft;
        rows.onsuccess = () => {
          draft = rows.result.find(row => row.scope.endsWith(':' + shop));
          if (!draft) return tx.abort();
          metadata.put({ ...draft, savedAt: Date.now() - 8 * 24 * 60 * 60 * 1000 });
        };
        tx.oncomplete = () => { db.close(); resolve(draft.id); };
        tx.onabort = () => { db.close(); reject(tx.error ?? new Error('Missing fixture draft')); };
      };
    }), other.id);
    await parallel.reload();
    await hasText(parallel, 'Published fixture');
    assert.equal(await recover.count(), 0);
    const expired = await parallel.evaluate(id => new Promise((resolve, reject) => {
      const opening = indexedDB.open('store-builder-drafts', 1);
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const db = opening.result;
        const tx = db.transaction(['metadata', 'bodies']);
        const records = ['metadata', 'bodies'].map(name => tx.objectStore(name).get(id));
        tx.oncomplete = () => { db.close(); resolve(records.every(record => record.result === undefined)); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    }), expiredId);
    assert.equal(expired, true);
    console.log('Offline draft, tab close, two editors, explicit rebase, undo/redo, account and shop isolation, discard, revocation, shop deletion and IndexedDB expiration verified.');
  } finally { await browser.close(); await api.dispose(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
