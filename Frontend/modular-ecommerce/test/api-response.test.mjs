import assert from 'node:assert/strict';
import test from 'node:test';
import { readApiResponse } from '../src/lib/api-response.ts';

test('empty authorization and server error responses never resolve as a successful mutation', async () => {
  for (const status of [401, 403, 500]) {
    await assert.rejects(readApiResponse(new Response(null, { status, headers: { 'Content-Length': '0' } })));
  }
});

test('reads successful responses and preserves validation error messages', async () => {
  assert.deepEqual(await readApiResponse(new Response(null, { status: 204 })), {});
  await assert.rejects(readApiResponse(Response.json({ message: 'Invalid field' }, { status: 400 })),
    error => error.message === 'Invalid field');
});
