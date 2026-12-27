import { BadRequestException } from '@nestjs/common';
import fc from 'fast-check';
import type { Repository } from 'typeorm';
import { CouponService } from './coupon.service';
import type { Coupon } from './entities/coupon.entity';
import type { Product } from '../product/entities/product.entity';

const seed = Number(process.env.BUSINESS_TEST_SEED ?? 350614);
const storeId = 'fixture-store';
const couponCode = 'MODEL';
const huf = (cents: number) => Math.floor((cents + 50) / 100);
const cart = fc.array(
  fc.record({
    quarters: fc.integer({ min: 4, max: 4000 }),
    quantity: fc.integer({ min: 1, max: 6 }),
  }),
  { minLength: 1, maxLength: 8 },
);

function evaluator(coupon: Partial<Coupon>) {
  const repository = { findOne: jest.fn().mockResolvedValue(coupon) };
  const unused = {} as ConstructorParameters<typeof CouponService>[2];
  return new CouponService(
    repository as unknown as Repository<Coupon>,
    {} as Repository<Product>,
    unused,
    {} as ConstructorParameters<typeof CouponService>[3],
  );
}

describe('coupon business invariants', () => {
  it('discounts every Nth unit according to an independent expanded-cart model', async () => {
    await fc.assert(
      fc.asyncProperty(
        cart,
        fc.integer({ min: 1, max: 8 }),
        fc.integer({ min: 1, max: 100 }),
        fc.option(fc.integer({ min: 0, max: 400 }), { nil: null }),
        async (rows, nth, percent, capHuf) => {
          const items = rows.map(({ quarters, quantity }, index) => ({
            productId: 'item-' + index,
            unitPrice: quarters / 4,
            quantity,
          }));
          // The reference expands the cart into ordered physical units.
          const units = rows.flatMap(({ quarters, quantity }, line) =>
            Array.from({ length: quantity }, () => ({
              cents: quarters * 25,
              line,
            })),
          );
          const eligible = units.filter(
            (_, position) => (position + 1) % nth === 0,
          );
          const subtotal = units.reduce((sum, unit) => sum + unit.cents, 0);
          const service = evaluator({
            discountType: 'PERCENTAGE',
            discountValue: percent,
            scope: 'ALL_PRODUCTS',
            isActive: true,
            usedCount: 0,
            everyNthItem: nth,
            maxDiscountAmount: capHuf,
          });
          const evaluate = () =>
            service.evaluateCoupon(
              storeId,
              couponCode,
              subtotal / 100,
              items,
              undefined,
              false,
              [],
            );
          if (!eligible.length) {
            await expect(evaluate()).rejects.toBeInstanceOf(
              BadRequestException,
            );
            return;
          }
          const base = eligible.reduce((sum, unit) => sum + unit.cents, 0);
          const percentageHuf = Math.floor((base * percent + 5000) / 10000);
          const discount = Math.min(
            subtotal / 100,
            capHuf ?? Infinity,
            percentageHuf,
          );
          await expect(evaluate()).resolves.toMatchObject({
            discountAmount: discount,
            finalTotal: Math.max(0, huf(subtotal - discount * 100)),
            eligibleSubtotal: huf(base),
            eligibleUnitsCount: eligible.length,
            eligibleUnitsByItem: rows.map(
              (_, line) => eligible.filter((unit) => unit.line === line).length,
            ),
          });
        },
      ),
      { seed, numRuns: 300 },
    );
  });

  it('caps a fixed coupon at the purchase amount and respects the use and subtotal boundaries', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 15_000 }),
        fc.integer({ min: 1, max: 20_000 }),
        fc.integer({ min: 1, max: 20 }),
        async (subtotal, fixed, maxUses) => {
          const rules: Partial<Coupon> = {
            discountType: 'FIXED',
            discountValue: fixed,
            scope: 'ALL_PRODUCTS',
            isActive: true,
            usedCount: maxUses - 1,
            maxUses,
            minOrderAmount: subtotal,
          };
          const service = evaluator(rules);
          await expect(
            service.evaluateCoupon(storeId, couponCode, subtotal),
          ).resolves.toMatchObject({
            discountAmount: Math.min(fixed, subtotal),
            finalTotal: Math.max(0, subtotal - fixed),
          });
          await expect(
            service.evaluateCoupon(storeId, couponCode, subtotal - 1),
          ).rejects.toBeInstanceOf(BadRequestException);
          await expect(
            evaluator({ ...rules, usedCount: maxUses }).evaluateCoupon(
              storeId,
              couponCode,
              subtotal,
            ),
          ).rejects.toBeInstanceOf(BadRequestException);
        },
      ),
      { seed: seed + 1, numRuns: 180 },
    );
  });
});
