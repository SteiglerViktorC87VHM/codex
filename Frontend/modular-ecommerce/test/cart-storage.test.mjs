import assert from 'node:assert/strict';
import test from 'node:test';
import { addCartProduct, cartStorageKey, readCart } from '../src/lib/cart-storage.ts';

test('keeps existing store cart keys, decimal prices and product metadata', () => {
  const product = { id: 'item', name: 'Táska', price: '1234.50', sku: 'local' };
  const cart = readCart({
    getItem(key) {
      assert.equal(key, cartStorageKey('shop'));
      assert.equal(key, 'cart_shop');
      return JSON.stringify([{ product, quantity: '2' }, null, { product, quantity: 0 }]);
    },
  }, 'shop');
  assert.deepEqual(cart, [{ product, quantity: 2 }]);
  assert.deepEqual(addCartProduct(cart, { ...product, price: 2000 }), [{ product, quantity: 3 }]);
  assert.equal(cart[0].quantity, 2);
});

test('recovers from corrupt JSON and storage failures', () => {
  for (const text of ['{broken', '{}', '[{"product":null}]', null]) {
    assert.deepEqual(readCart({ getItem: () => text }, 'shop'), []);
  }
  assert.deepEqual(readCart({ getItem() { throw new Error('Storage unavailable'); } }, 'shop'), []);
});
