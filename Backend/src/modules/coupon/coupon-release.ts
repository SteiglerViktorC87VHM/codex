import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Coupon } from './entities/coupon.entity';
import type { Order } from '../order/entities/order.entity';

export const isCouponIdentity = (id: unknown): id is string =>
  typeof id === 'string' &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

// Only call with the persisted Order row locked for writing, in the SAME
// transaction as the terminal order status update or order deletion. The caller
// must already have authorized the merchant or verified terminal payment proof.
// Legacy rows have no trustworthy identity; never resolve them by couponCode.
export async function releaseOrderCoupon(
  manager: EntityManager,
  order: Order,
  reason: 'cash-cancellation' | 'verified-card-cancellation',
): Promise<'RELEASED' | 'UNAVAILABLE' | undefined> {
  if (order.couponId == null) return undefined;
  if (
    !manager?.queryRunner?.isTransactionActive ||
    !isCouponIdentity(order.couponId) ||
    !isCouponIdentity(order.store_id)
  ) {
    throw new ConflictException('A kuponfelhasználás nem egyeztethető.');
  }
  const eligible =
    reason === 'verified-card-cancellation'
      ? order.paymentMethod === 'card' && order.status === 'PENDING'
      : ['cash', 'cod'].includes(order.paymentMethod) &&
        ['PENDING', 'PROCESSING'].includes(order.status);
  if (
    !eligible ||
    order.invoiceAttemptState != null ||
    order.invoiceNumber != null ||
    order.invoiceProviderDocumentId != null ||
    !!order.invoiceDownloadUrl ||
    order.invoicePaymentMethod != null
  ) {
    throw new ConflictException('A rendelés kuponja nem szabadítható fel.');
  }
  if (
    order.couponReleaseState === 'RELEASED' ||
    order.couponReleaseState === 'UNAVAILABLE'
  )
    return order.couponReleaseState;
  if (order.couponReleaseState != null)
    throw new ConflictException('A kuponfelhasználás állapota ismeretlen.');
  const where = { id: order.couponId, storeId: order.store_id };
  const coupon = await manager.findOne(Coupon, {
    where,
    lock: { mode: 'pessimistic_write' },
  });
  if (!coupon) return 'UNAVAILABLE'; // deleted original or invalid tenant binding; no other row is modified
  if (
    !Number.isInteger(coupon.usedCount) ||
    coupon.usedCount <= 0 ||
    coupon.usedCount > 2147483647
  ) {
    throw new ConflictException('A kupon számlálója kézi egyeztetést igényel.');
  }
  const result = await manager.decrement(Coupon, where, 'usedCount', 1);
  if (result.affected !== 1)
    throw new ConflictException('A kupon felhasználása nem állítható vissza.');
  return 'RELEASED';
}
