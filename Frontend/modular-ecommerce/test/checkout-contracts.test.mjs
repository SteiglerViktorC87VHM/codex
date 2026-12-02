import assert from 'node:assert/strict';
import test from 'node:test';
import { checkoutAction, finishCheckout, getCheckoutKey, hasCheckoutKey } from '../src/app/shop/[storeId]/checkout/checkout-attempt.ts';
import { canAcceptCouponResponse, couponCartKey, couponQuoteKey, currentCouponQuote, parseCouponQuote } from '../src/app/shop/[storeId]/checkout/coupon-preview.ts';

function localStorage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
}

test('checkout retries preserve the key of each shop and stale completion cannot clear a newer attempt', () => {
  const storage = localStorage();
  const first = '00000000-0000-4000-8000-000000000001';
  const next = '00000000-0000-4000-8000-000000000002';
  assert.equal(getCheckoutKey(storage, 'shop-a', () => first), first);
  assert.equal(getCheckoutKey(storage, 'shop-a', assert.fail), first);
  assert.equal(getCheckoutKey(storage, 'shop-b', () => next), next);
  finishCheckout(storage, 'shop-a', first);
  assert.equal(getCheckoutKey(storage, 'shop-a', () => next), next);
  finishCheckout(storage, 'shop-a', first);
  finishCheckout(storage, 'shop-b', next);
  assert.equal(getCheckoutKey(storage, 'shop-a', assert.fail), next);
  assert.equal(hasCheckoutKey(storage, 'shop-b'), false);
});

test('a damaged checkout attempt remains intact for reconciliation', () => {
  const storage = localStorage();
  storage.setItem('checkout_attempt_v1:shop', 'invalid');
  assert.equal(hasCheckoutKey(storage, 'shop'), false);
  assert.throws(() => getCheckoutKey(storage, 'shop', assert.fail), /nem olvasható/);
  assert.equal(storage.getItem('checkout_attempt_v1:shop'), 'invalid');
  assert.throws(() => getCheckoutKey(storage, 'other-shop', () => 'invalid'), /biztonságos/);
});

test('only outstanding card orders can retry payment and settled orders complete', () => {
  assert.equal(checkoutAction({ paymentMethod: 'card', status: 'PENDING' }), 'pay');
  for (const paymentMethod of ['cash', 'card']) {
    assert.equal(checkoutAction({ paymentMethod, status: 'PROCESSING' }), 'complete');
    assert.throws(() => checkoutAction({ paymentMethod, status: 'CANCELLED' }));
  }
  assert.throws(() => checkoutAction({ paymentMethod: 'cash', status: 'PENDING' }));
});

const input = { valid: true, code: 'FIXTURE', discountType: 'PERCENTAGE', discountValue: 10,
  subtotal: 1200, discountAmount: 120, finalTotal: 1080 };

test('only a current quote survives shop, price, quantity, or explicit validation changes', () => {
  const item = { productId: 'item', quantity: 1, priceSnapshot: 1200 };
  const key = couponQuoteKey(couponCartKey('shop-a', [item]), input.code, 1);
  const quote = { key, data: parseCouponQuote(input, input.code) };
  assert.equal(currentCouponQuote(quote, key)?.finalTotal, 1080);
  for (const [shop, items, revision] of [
    ['shop-b', [item], 1], ['shop-a', [{ ...item, quantity: 2 }], 1],
    ['shop-a', [{ ...item, priceSnapshot: 1500 }], 1], ['shop-a', [item], 2],
  ]) assert.equal(currentCouponQuote(quote, couponQuoteKey(couponCartKey(shop, items), input.code, revision)), null);
  const controller = new AbortController();
  assert.equal(canAcceptCouponResponse(controller.signal, 2, 1), false);
  assert.equal(canAcceptCouponResponse(controller.signal, 2, 2), true);
  controller.abort();
  assert.equal(canAcceptCouponResponse(controller.signal, 2, 2), false);
});

test('rejects invalid quote totals, currencies represented as text, and responses for another code', () => {
  for (const patch of [
    { valid: false }, { code: 'OTHER' }, { finalTotal: 1081 }, { finalTotal: 1080.1 },
    { subtotal: '1200' }, { discountAmount: 1500 }, { discountValue: Infinity },
  ]) assert.throws(() => parseCouponQuote({ ...input, ...patch }, input.code), /érvénytelen/);
});
