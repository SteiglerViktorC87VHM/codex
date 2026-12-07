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

export function checkoutAction(order: { paymentMethod?: unknown; status?: unknown }): 'complete' | 'pay' {
  if (typeof order.status === 'string' && ['PROCESSING', 'SHIPPED', 'DELIVERED'].includes(order.status) &&
      (order.paymentMethod === 'cash' || order.paymentMethod === 'card')) return 'complete';
  if (order.paymentMethod === 'card' && order.status === 'PENDING') return 'pay';
  throw new Error('A korábbi rendelés nem folytatható. Kérlek, egyeztess a bolttal.');
}

export function hasCheckoutKey(storage: KeyStorage, storeId: string): boolean {
  if (!storeId) return false;
  const value = storage.getItem(storageKey(storeId));
  return value !== null && uuidV4.test(value);
}

export type CheckoutStore = { id: string; name: string };
export type PriceUpdate = { productId: string; unitPrice: number };

export function parseCheckoutOrder(value: unknown) {
  const order = responseFields(value);
  const total = (typeof order.total === 'number' || typeof order.total === 'string') ? Number(order.total) : NaN;
  if (!Number.isSafeInteger(total) || total < 0 ||
      (typeof order.total === 'string' && !order.total.trim())) {
    throw new Error('A rendelés mentett végösszege érvénytelen.');
  }
  if (typeof order.id !== 'string' || !order.id.trim()) throw new Error('Hiányzik a rendelés azonosítója.');
  return {
    id: order.id,
    total,
    action: checkoutAction(order),
    guestCheckoutToken: typeof order.guestCheckoutToken === 'string' ? order.guestCheckoutToken : undefined,
  };
}

export function parseCheckoutStore(value: unknown): CheckoutStore {
  const store = responseFields(value);
  if (typeof store.id !== 'string' || !store.id.trim() || typeof store.name !== 'string') {
    throw new Error('A bolt válasza érvénytelen.');
  }
  return { id: store.id, name: store.name };
}

export function checkoutPriceUpdates(value: unknown): PriceUpdate[] {
  const result: PriceUpdate[] = [];
  if (Array.isArray(value)) {
    for (const item of value as unknown[]) {
      const row = responseFields(item);
      if (typeof row.productId === 'string' && row.productId &&
          typeof row.unitPrice === 'number' && Number.isFinite(row.unitPrice) && row.unitPrice >= 0) {
        result.push({ productId: row.productId, unitPrice: row.unitPrice });
      }
    }
  }
  return result;
}

export function responseFields(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}
