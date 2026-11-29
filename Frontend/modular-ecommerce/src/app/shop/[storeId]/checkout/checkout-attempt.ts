// Csak a véletlen kulcsot tároljuk, nem a vásárló adatait vagy a Stripe client secretet.
type KeyStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const storageKey = (storeId: string) => `checkout_attempt_v1:${storeId}`;
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function getCheckoutKey(storage: KeyStorage, storeId: string, generate: () => string): string {
  if (!storeId) throw new Error('Hiányzik a bolt azonosítója.');
  const previous = storage.getItem(storageKey(storeId));
  // Sérült állapotot nem írunk felül automatikusan: lehet korábbi rendelés.
  if (previous !== null) {
    if (!uuidV4.test(previous)) throw new Error('A korábbi vásárlási kísérlet nem olvasható; egyeztetés szükséges.');
    return previous;
  }
  const key = generate();
  if (!uuidV4.test(key)) throw new Error('Nem sikerült biztonságos vásárlási azonosítót létrehozni.');
  storage.setItem(storageKey(storeId), key);
  return key;
}

export function finishCheckout(storage: KeyStorage, storeId: string, key: string): void {
  if (storage.getItem(storageKey(storeId)) === key) storage.removeItem(storageKey(storeId));
}

export function checkoutAction(order: { paymentMethod?: string; status?: string }): 'complete' | 'pay' {
  if (['PROCESSING', 'SHIPPED', 'DELIVERED'].includes(order.status ?? '') &&
      ['cash', 'card'].includes(order.paymentMethod ?? '')) return 'complete';
  if (order.paymentMethod === 'card' && order.status === 'PENDING') return 'pay';
  throw new Error('A korábbi rendelés nem folytatható. Kérlek, egyeztess a bolttal.');
}

export function hasCheckoutKey(storage: KeyStorage, storeId: string): boolean {
  if (!storeId) return false;
  const value = storage.getItem(storageKey(storeId));
  return value !== null && uuidV4.test(value);
}
