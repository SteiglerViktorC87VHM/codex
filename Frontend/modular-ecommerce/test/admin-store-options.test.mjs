import assert from 'node:assert/strict';
import test from 'node:test';
import { readStoreOptions } from '../src/app/admin/store-options.ts';

test('admin store options retain valid stores and ignore malformed rows', () => {
  assert.deepEqual(readStoreOptions([
    { id: 'one', name: 'First', slug: 'first', internal: 'omitted' },
    { id: 'two', name: 'Second', slug: 123 },
    { id: '', name: 'Missing identifier' },
    { id: 'three', name: null },
    null,
  ]), [
    { id: 'one', name: 'First', slug: 'first' },
    { id: 'two', name: 'Second', slug: undefined },
  ]);
  assert.deepEqual(readStoreOptions({ items: [] }), []);
});
