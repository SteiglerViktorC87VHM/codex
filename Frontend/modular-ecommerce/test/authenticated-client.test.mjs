import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const hook = registerHooks({
  resolve(specifier, context, next) {
    return next(context.parentURL?.endsWith('/src/lib/api.ts') &&
      ['./api-base', './api-response'].includes(specifier) ? specifier + '.ts' : specifier, context);
  },
});
const { fetchWithAuth, signOut } = await import('../src/lib/api.ts');
hook.deregister();

function session(t, initial = 'session-A') {
  const values = new Map([['token', initial]]);
  const location = { href: '/stores' };
  const alert = t.mock.fn();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
  for (const [name, value] of Object.entries({ localStorage: storage, window: { location, alert } })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
  }
  return { storage, location, alert };
}

test('expired or revoked current sessions clear the local token and navigate to login', async t => {
  const { storage, location } = session(t);
  t.mock.method(globalThis, 'fetch', async (_url, { headers }) => {
    assert.equal(headers.get('Authorization'), 'Bearer session-A');
    return Response.json({ message: 'Expired session' }, { status: 401 });
  });
  await assert.rejects(fetchWithAuth('/user/me'), { message: 'Expired session' });
  assert.equal(storage.getItem('token'), null);
  assert.equal(location.href, '/login');
});

test('a late 401 cannot sign out a session that replaced the original token', async t => {
  const { storage, location } = session(t);
  const old = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', () => old.promise);
  const request = fetchWithAuth('/user/me');
  storage.setItem('token', 'session-B');
  old.resolve(new Response(null, { status: 401 }));
  await assert.rejects(request, { name: 'AbortError' });
  assert.equal(storage.getItem('token'), 'session-B');
  assert.equal(location.href, '/stores');
});

for (const status of [200, 400]) {
  test(`an account switch while decoding a ${status} response discards the old result`, async t => {
    const { storage } = session(t);
    const decoding = Promise.withResolvers();
    const body = Promise.withResolvers();
    const response = new Response(null, { status });
    t.mock.method(response, 'json', () => { decoding.resolve(); return body.promise; });
    t.mock.method(globalThis, 'fetch', async () => response);
    const request = fetchWithAuth('/user/me');
    await decoding.promise;
    storage.setItem('token', 'session-B');
    body.resolve({ message: 'old account' });
    await assert.rejects(request, { name: 'AbortError' });
  });
}

test('a cancelled form request cannot report success after its body is decoded', async t => {
  session(t);
  const controller = new AbortController();
  const decoding = Promise.withResolvers();
  const body = Promise.withResolvers();
  const response = new Response();
  t.mock.method(response, 'json', () => { decoding.resolve(); return body.promise; });
  t.mock.method(globalThis, 'fetch', async () => response);
  const request = fetchWithAuth('/form', { signal: controller.signal });
  await decoding.promise;
  controller.abort();
  body.resolve({ ok: true });
  await assert.rejects(request, { name: 'AbortError' });
});

test('logout clears the token before contacting the server and reports a network failure', async t => {
  const { storage, alert } = session(t);
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.ok(url.endsWith('/auth/logout'));
    assert.equal(options.headers.Authorization, 'Bearer session-A');
    assert.equal(storage.getItem('token'), null);
    throw new TypeError('Network unavailable');
  });
  await signOut();
  assert.equal(alert.mock.callCount(), 1);
  assert.equal(storage.getItem('token'), null);
});

test('a late network rejection is discarded after switching accounts', async t => {
  const { storage, location } = session(t);
  const old = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', () => old.promise);
  const request = fetchWithAuth('/user/me');
  storage.setItem('token', 'session-B');
  old.reject(new TypeError('Network unavailable'));
  await assert.rejects(request, { name: 'AbortError' });
  assert.equal(storage.getItem('token'), 'session-B');
  assert.equal(location.href, '/stores');
});
