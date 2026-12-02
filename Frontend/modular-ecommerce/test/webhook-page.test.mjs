import assert from 'node:assert/strict';
import test from 'node:test';
import { readWebhookPage } from '../src/app/admin/webhooks/webhook-page.ts';

test('adapts the existing webhook page fields and keeps the JSON payload exact', () => {
  const payload = { status: 'pending', attempts: [1, 2] };
  const page = readWebhookPage({ page: 2, limit: 50, hasNext: false, items: [
    { id: 'one', event_type: 'invoice.sent', payload, order: { id: 'order-1' }, plugin: null },
    { id: 'two', eventType: 'legacy', status: 'FAILED', plugin: { id: 'plugin-1', name: 'Fixture' } },
  ] });
  assert.equal(page.page, 2);
  assert.equal(page.hasNext, false);
  assert.equal(page.items[0].eventType, 'invoice.sent');
  assert.equal(page.items[0].payload, payload);
  assert.equal(page.items[0].order.id, 'order-1');
  assert.equal(page.items[1].eventType, 'legacy');
  assert.equal(page.items[1].plugin.name, 'Fixture');
});

test('rejects invalid envelopes and malformed rows without passing them to React', () => {
  const valid = { page: 1, hasNext: false, items: [] };
  for (const data of [null, [], { ...valid, page: '1' }, { ...valid, hasNext: 'false' }, { ...valid, items: [null] }]) {
    assert.throws(() => readWebhookPage(data), TypeError);
  }
  const [row] = readWebhookPage({ ...valid, items: [{ id: 'one', order: { id: false }, plugin: null }] }).items;
  assert.equal(row.order, undefined);
  assert.equal(row.plugin, undefined);
});
