import { test } from 'node:test';
import assert from 'node:assert/strict';
import { couponCartKey, couponQuoteKey, currentCouponQuote, parseCouponQuote, canAcceptCouponResponse } from './coupon-preview.ts';
import { hasCheckoutKey, getCheckoutKey, finishCheckout } from './checkout-attempt.ts';
const a={productId:'a',quantity:1,priceSnapshot:1000}, b={productId:'b',quantity:1,priceSnapshot:1000};
const key=(items=[a],store='store-a',code='LAST',rev=1)=>couponQuoteKey(couponCartKey(store,items),code,rev);
const response={valid:true,code:'LAST',discountType:'PERCENTAGE',discountValue:10,subtotal:1000,discountAmount:100,finalTotal:900};
const data=parseCouponQuote(response,'LAST');
test('CP-FE01 same subtotal, different product invalidates quote',()=>assert.notEqual(key([a]),key([b])));
test('CP-FE02 reordered lines invalidate nth-item quote',()=>assert.notEqual(key([a,b]),key([b,a])));
test('CP-FE03 changed quantity invalidates quote',()=>assert.notEqual(key(),key([{...a,quantity:2}])));
test('CP-FE04 price-only snapshot change invalidates quote',()=>assert.notEqual(key(),key([{...a,priceSnapshot:2000}])));
test('CP-FE05 tenant, code and revision isolate responses',()=>{assert.notEqual(key(),key([a],'store-b'));assert.notEqual(key(),key([a],'store-a','OTHER'));assert.notEqual(key(),key([a],'store-a','LAST',2));});
test('CP-FE06 old quote immediately hidden for changed cart',()=>{assert.equal(currentCouponQuote({key:key(),data},key([b])),null);assert.equal(currentCouponQuote({key:key(),data},key()),data);});
test('CP-FE07 delayed older response cannot replace a newer quote',async()=>{let release;const slow=new Promise(r=>release=r);const controller=new AbortController();let version=1,applied=null;const task=slow.then(()=>{if(canAcceptCouponResponse(controller.signal,1,version))applied='old';});version=2;applied='new';release();await task;assert.equal(applied,'new');});
test('CP-FE08 removing coupon aborts delayed response',()=>{const controller=new AbortController();controller.abort();assert.equal(canAcceptCouponResponse(controller.signal,1,1),false);});
test('CP-FE09 valid latest response accepted',()=>assert.equal(canAcceptCouponResponse(new AbortController().signal,2,2),true));
test('CP-FE10 backend amount and rounding retained',()=>{const q=parseCouponQuote({...response,subtotal:1000.49,discountAmount:100,finalTotal:900},'LAST');assert.equal(q.finalTotal,900);assert.equal(q.subtotal,1000.49);});
test('CP-FE11 invalid, wrong-code, inconsistent or malformed quote rejected',()=>{for(const patch of [{valid:false},{code:'OTHER'},{subtotal:'1000'},{discountAmount:-1},{finalTotal:901},{discountAmount:1001},{finalTotal:NaN},{discountType:'UNKNOWN'}])assert.throws(()=>parseCouponQuote({...response,...patch},'LAST'));});
test('CP-FE12 recovery detection preserves existing key, creates nothing',()=>{const m=new Map();const s={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};assert.equal(hasCheckoutKey(s,'a'),false);assert.equal(m.size,0);const id=getCheckoutKey(s,'a',()=> 'a1111111-1111-4111-8111-111111111111');assert.equal(hasCheckoutKey(s,'a'),true);assert.equal(hasCheckoutKey(s,'b'),false);finishCheckout(s,'a',id);assert.equal(hasCheckoutKey(s,'a'),false);});

test('checkout reports a useful error when no quote object is returned', () => {
  for (const invalid of [null, undefined, true, 'unavailable']) {
    assert.throws(() => parseCouponQuote(invalid, 'LAST'), {
      message: 'A kuponellenőrzés válasza érvénytelen.',
    });
  }
});
test('checkout accepts a full discount and rejects an over-discount with the same displayed total', () => {
  assert.equal(parseCouponQuote({ ...response, discountAmount: 1000, finalTotal: 0 }, 'LAST').finalTotal, 0);
  assert.throws(() => parseCouponQuote({ ...response, discountAmount: 1001, finalTotal: 0 }, 'LAST'));
});
test('checkout keeps zero eligible totals and ignores optional non-numeric fields', () => {
  const unknown = parseCouponQuote({ ...response, eligibleSubtotal: '0', eligibleUnitsCount: Infinity }, 'LAST');
  assert.equal(unknown.eligibleSubtotal, undefined);
  assert.equal(unknown.eligibleUnitsCount, undefined);
  const known = parseCouponQuote({ ...response, eligibleSubtotal: 0, eligibleUnitsCount: 0 }, 'LAST');
  assert.equal(known.eligibleSubtotal, 0);
  assert.equal(known.eligibleUnitsCount, 0);
  assert.equal(parseCouponQuote({ ...response, eligibleSubtotal: -1 }, 'LAST').eligibleSubtotal, undefined);
});
