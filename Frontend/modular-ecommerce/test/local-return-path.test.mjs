import assert from 'node:assert/strict';
import test from 'node:test';
import { getLocalReturnPath } from '../src/lib/local-return-path.ts';

test('login can return to an internal path and falls back for malformed or foreign destinations', () => {
  const origin = 'https://shop.example.test';
  assert.equal(getLocalReturnPath('/customer/dashboard?tab=orders#recent', origin), '/customer/dashboard?tab=orders#recent');
  assert.equal(getLocalReturnPath('https://foreign.example.test/', origin), null);
  assert.equal(getLocalReturnPath('//foreign.example.test/', origin), null);
  assert.equal(getLocalReturnPath('///', origin), null);
});
