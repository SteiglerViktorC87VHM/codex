import type { Order } from './entities/order.entity';

export function orderForManagement(order: Order) {
  if (!order.store?.owner) return order;
  const { password, ...owner } = order.store.owner;
  return { ...order, store: { ...order.store, owner } };
}

export function orderForCustomer(order: Order) {
  const { store, ...details } = order;
  return {
    ...details,
    store: store ? { id: store.id, name: store.name, slug: store.slug } : store,
  };
}
