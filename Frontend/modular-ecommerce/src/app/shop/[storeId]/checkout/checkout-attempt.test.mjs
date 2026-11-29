import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getCheckoutKey, finishCheckout, checkoutAction } from './checkout-attempt.ts';
const a = 'a1111111-1111-4111-8111-111111111111';
const b = 'b2222222-2222-4222-8222-222222222222';
function memory() { const values = new Map(); return { values, getItem:k=>values.get(k)??null, setItem:(k,v)=>values.set(k,v), removeItem:k=>values.delete(k) }; }
test('FE-01 stores key before returning', () => { const s=memory(); assert.equal(getCheckoutKey(s,'shop',()=>a),a); assert.deepEqual([...s.values.values()],[a]); });
test('FE-02 reuses key after network error or remount', () => { const s=memory(); getCheckoutKey(s,'shop',()=>a); assert.equal(getCheckoutKey(s,'shop',()=>{throw Error('must not generate');}),a); });
test('FE-03 isolates stores', () => { const s=memory(); getCheckoutKey(s,'shop-a',()=>a); assert.equal(getCheckoutKey(s,'shop-b',()=>b),b); });
test('FE-04 after confirmed completion permits a new purchase', () => { const s=memory(); getCheckoutKey(s,'shop',()=>a); finishCheckout(s,'shop',a); assert.equal(getCheckoutKey(s,'shop',()=>b),b); });
test('FE-05 stale completion does not clear another key', () => { const s=memory(); getCheckoutKey(s,'shop',()=>b); finishCheckout(s,'shop',a); assert.equal(getCheckoutKey(s,'shop',()=>a),b); });
test('FE-06 storage failure fails closed', () => { const s=memory(); s.setItem=()=>{throw Error('storage unavailable')}; assert.throws(()=>getCheckoutKey(s,'shop',()=>a),/storage unavailable/); });
test('FE-07 corrupt stored key not replaced', () => { const s=memory(); s.setItem('checkout_attempt_v1:shop','bad'); assert.throws(()=>getCheckoutKey(s,'shop',()=>a)); assert.equal(s.getItem('checkout_attempt_v1:shop'),'bad'); });
test('FE-08 pending card order resumes payment', () => { assert.equal(checkoutAction({paymentMethod:'card',status:'PENDING'}),'pay'); });
test('FE-09 already processed card and cash orders skip payment', () => { for (const paymentMethod of ['cash','card']) for(const status of ['PROCESSING','SHIPPED','DELIVERED']) assert.equal(checkoutAction({paymentMethod,status}),'complete'); });
test('FE-10 cancelled or malformed orders are not restarted', () => { assert.throws(()=>checkoutAction({paymentMethod:'card',status:'CANCELLED'})); assert.throws(()=>checkoutAction({})); });
