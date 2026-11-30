export interface CartProduct {
  id: string;
  name: string;
  price: number | string;
  imageUrl?: string | null;
  category?: { id?: string } | null;
  categoryId?: string | null;
}

export interface CartItem {
  product: CartProduct;
  quantity: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function isCartProduct(value: unknown): value is CartProduct {
  return isRecord(value) && typeof value.id === 'string' && value.id.length > 0 &&
    typeof value.name === 'string' &&
    (typeof value.price === 'number' || (typeof value.price === 'string' && !!value.price.trim())) &&
    Number.isFinite(Number(value.price)) &&
    (value.imageUrl == null || typeof value.imageUrl === 'string');
}

export function cartStorageKey(store: string) {
  return `cart_${store}`;
}

export function readCart(storage: Pick<Storage, 'getItem'>, store: string): CartItem[] {
  try {
    const value: unknown = JSON.parse(storage.getItem(cartStorageKey(store)) ?? '[]');
    if (!Array.isArray(value)) return [];
    return value.flatMap(entry => {
      if (!isRecord(entry) || !isCartProduct(entry.product)) return [];
      const quantity = entry.quantity;
      if (typeof quantity !== 'number' && typeof quantity !== 'string') return [];
      const count = Number(quantity);
      return Number.isSafeInteger(count) && count > 0 ? [{ ...entry, product: entry.product, quantity: count }] : [];
    });
  } catch {
    return [];
  }
}

export function addCartProduct(cart: CartItem[], product: CartProduct): CartItem[] {
  if (!cart.some(item => item.product.id === product.id)) return [...cart, { product, quantity: 1 }];
  return cart.map(item => item.product.id === product.id ? { ...item, quantity: item.quantity + 1 } : item);
}
