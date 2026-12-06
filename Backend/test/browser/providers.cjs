const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { dirname, join } = require('node:path');
const { createHmac, randomBytes } = require('node:crypto');
const Stripe = require('stripe');

assert.equal(process.env.NODE_ENV, 'test');
assert.equal(process.env.SMOKE_SYNTHETIC_DB, 'yes');
assert.ok(process.env.STRIPE_SECRET_KEY === 'sk_test_browser_fixture', 'Use the fixed synthetic Stripe key');
assert.ok(['localhost', '127.0.0.1'].includes(process.env.DATABASE_HOST));
assert.match(process.env.DATABASE_NAME || '', /_test$/);
assert.ok(!process.env.DATABASE_URL, 'Use the explicit loopback database settings');
const fixture = new URL(process.env.SMOKE_PROVIDER_URL);
assert.equal(fixture.protocol, 'http:');
assert.equal(fixture.hostname, '127.0.0.1');
assert.ok(fixture.port && !fixture.username && !fixture.password);
const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
assert.ok(webhookSecret);
const api = new URL(process.env.SMOKE_API_URL);
assert.ok(['localhost', '127.0.0.1'].includes(api.hostname));

const { NodeHttpClient } = require(join(dirname(require.resolve('stripe')), 'net/NodeHttpClient.js'));
const originalStripeRequest = NodeHttpClient.prototype.makeRequest;
NodeHttpClient.prototype.makeRequest = function (host, _port, path, method, headers, body, _protocol, timeout) {
  assert.equal(host, 'api.stripe.com');
  return originalStripeRequest.call(this, fixture.hostname, fixture.port, path, method, headers, body, 'http', timeout);
};
const originalFetch = globalThis.fetch;
globalThis.fetch = (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin === 'https://api.billingo.hu') return originalFetch(new URL(url.pathname, fixture), options);
  return originalFetch(input, options);
};

const intents = new Map();
const intentKeys = new Map();
const invoices = new Map();
const events = new Map();
const metrics = { intents: 0, confirmations: 0, intentReads: 0, cancellations: 0, partners: 0, documents: 0, lookups: 0 };
let outcome = 'succeeded';
let invoiceOutcome = 'succeeded';
let delayed = false;

function emit(intent, status) {
  const event = events.get(intent.id + status) ?? {
    id: 'evt_fixture_' + events.size,
    type: `payment_intent.${{ succeeded: 'succeeded', canceled: 'canceled', requires_payment_method: 'payment_failed' }[status]}`,
    data: { object: { ...intent, status, amount_received: status === 'succeeded' ? intent.amount : 0 } },
  };
  events.set(intent.id + status, event);
  const payload = JSON.stringify(event);
  return originalFetch(new URL('/webhook-events/payment/stripe', api), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'stripe-signature': Stripe.webhooks.generateTestHeaderString({ payload, secret: webhookSecret }),
    },
    body: payload,
  });
}

async function reply(req, res) {
  const { pathname: path } = new URL(req.url, fixture);
  const send = (value, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
  let raw = '';
  for await (const chunk of req) raw += chunk;
  if (req.method === 'POST' && path === '/v1/payment_intents') {
    const params = new URLSearchParams(raw);
    const orderId = params.get('metadata[order_id]');
    assert.equal(params.get('metadata[session_id]'), orderId);
    assert.equal(params.get('transfer_data[destination]'), 'acct_browserfixture');
    const key = req.headers['idempotency-key'];
    assert.equal(key, `order-payment:v1:${orderId}`);
    if (intentKeys.has(key)) return send(intents.get(intentKeys.get(key)));
    const id = 'pi_browser_fixture_' + ++metrics.intents;
    const intent = { id, object: 'payment_intent', status: 'requires_payment_method',
      amount: Number(params.get('amount')), amount_received: 0, currency: params.get('currency'),
      metadata: { order_id: orderId, session_id: orderId }, transfer_data: { destination: 'acct_browserfixture' },
      client_secret: id + '_secret_local' };
    intents.set(id, intent);
    intentKeys.set(key, id);
    return send(intent);
  }
  const stripe = path.match(/^\/(?:v1|browser)\/payment_intents\/(pi_[\w]+)(?:\/(confirm|cancel|event))?$/);
  if (stripe) {
    const [, id, action] = stripe;
    const intent = intents.get(id);
    if (!intent) return send({ error: 'unknown intent' }, 404);
    if (action === 'confirm') {
      metrics.confirmations++;
      if (outcome === 'interrupted') return res.destroy();
      intent.status = outcome;
      intent.amount_received = outcome === 'succeeded' ? intent.amount : 0;
      if (!delayed) assert.equal((await emit(intent, outcome)).status, 201);
      if (outcome !== 'succeeded') return send({ error: { message: 'A szintetikus fizetést elutasították.' } });
    }
    if (action === 'cancel') {
      metrics.cancellations++;
      intent.status = 'canceled';
    }
    if (!action && path.startsWith('/v1/')) metrics.intentReads++;
    if (action === 'event') {
      const status = JSON.parse(raw).status;
      assert.equal((await emit(intent, status)).status, 201);
    }
    return path.startsWith('/browser/') ? send({ paymentIntent: { status: intent.status } }) : send(intent);
  }
  if (path === '/v3/partners') {
    metrics.partners++;
    assert.ok(req.headers['x-api-key'] === 'synthetic-browser-billingo', 'Use the fixed synthetic Billingo key');
    return send(invoiceOutcome === 'partner-error' ? {} : { id: 11 });
  }
  if (path === '/v3/documents' && req.method === 'POST') {
    const payload = JSON.parse(raw);
    metrics.documents++;
    const id = 100 + metrics.documents;
    const document = { id, type: 'invoice', cancelled: false, block_id: payload.block_id, currency: payload.currency,
      gross_total: payload.items.reduce((sum, item) => sum + item.unit_price * item.quantity, 0),
      settings: payload.settings, payment_method: payload.payment_method, invoice_number: 'BROWSER-' + id };
    invoices.set(id, document);
    return send(invoiceOutcome === 'lost-document-response' ? {} : document);
  }
  const documentId = path.match(/^\/v3\/documents\/(\d+)$/);
  if (documentId) {
    metrics.lookups++;
    const row = invoices.get(Number(documentId[1]));
    return send(row ?? {}, row ? 200 : 404);
  }
  if (path === '/fixture' && req.method === 'POST') {
    ({ outcome = 'succeeded', invoiceOutcome = 'succeeded', delayed = false } = JSON.parse(raw));
    assert.ok(['succeeded', 'requires_payment_method', 'interrupted'].includes(outcome));
    assert.ok(['succeeded', 'partner-error', 'lost-document-response'].includes(invoiceOutcome));
    return send({});
  }
  if (path === '/fixture' && req.method === 'GET') return send(metrics);
  if (path === '/fixture/logistics' && req.method === 'POST') {
    const { storeId, orderId, status } = JSON.parse(raw);
    for (const id of [storeId, orderId]) assert.match(id, /^[a-f0-9-]{36}$/);
    assert.ok(['SHIPPED', 'DELIVERED'].includes(status));
    const key = randomBytes(32);
    process.env.LOGISTICS_WEBHOOK_SECRETS = JSON.stringify({ [storeId]: key.toString('hex') });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const payload = JSON.stringify({ order_id: orderId, status,
      ...(status === 'DELIVERED' && { payment_method: 'cash', payment_collected: true }) });
    const signature = createHmac('sha256', key)
      .update(`logistics:v1\n${storeId}\n${timestamp}\n`).update(payload).digest('hex');
    const result = await originalFetch(new URL('/webhook-events/logistics', api), {
      method: 'POST', body: payload,
      headers: { 'content-type': 'application/json', 'x-logistics-store-id': storeId,
        'x-logistics-timestamp': timestamp, 'x-logistics-signature': signature },
    });
    return send({}, result.status);
  }
  return send({}, 404);
}

createServer((req, res) => {
  reply(req, res).catch(error => {
    console.error('Provider fixture: ' + error.message);
    res.writeHead(500).end();
  });
}).listen(Number(fixture.port), fixture.hostname);
