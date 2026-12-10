import assert from 'node:assert/strict';
import test from 'node:test';
import { checkoutProfileFields, emptyCheckoutShipping, fillUntouchedShipping } from '../src/app/shop/[storeId]/checkout/checkout-profile.ts';

test('checkout uses explicit shipping profile fields and never the username as a full name', () => {
  const fromProfile = checkoutProfileFields({
    username: 'anonymous', fullName: '  Próba Anna ', email: 'anna@example.test',
    phone: '+3612345678', zip: '0123', city: 'Pécs', address: 'Próba utca 5',
  });
  assert.equal(fromProfile.customerName, 'Próba Anna');
  assert.equal(fromProfile.shippingZip, '0123');
  assert.equal(checkoutProfileFields({ username: 'anonymous', phone: 12345 }).phone, '');
  assert.equal(checkoutProfileFields({ username: 'anonymous' }).customerName, '');
});

test('a late profile cannot replace typed values or a field the customer deliberately cleared', () => {
  const before = { ...emptyCheckoutShipping, address: 'Másik cím' };
  const defaults = checkoutProfileFields({ address: 'Profil cím', city: 'Pécs', phone: '+3612345678' });
  assert.deepEqual(fillUntouchedShipping(before, defaults, new Set(['phone'])), { ...before, city: 'Pécs' });
  assert.equal(before.city, '');
});
