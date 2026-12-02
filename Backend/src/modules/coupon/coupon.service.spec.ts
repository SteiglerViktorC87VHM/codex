
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { CouponService } from './coupon.service';
import { Coupon } from './entities/coupon.entity';
import { Product } from '../product/entities/product.entity';
import { StoreService } from '../store/store.service';
import { StoreAccessService } from '../store-team/store-access.service';

describe('CouponService', () => {
  let service: CouponService;

  const storeId = 'store-1';

  const couponRepo = {
    findOne: jest.fn(),
  };

  const productRepo = {
    find: jest.fn(),
  };

  const createCoupon = (overrides: Partial<Coupon> = {}) => ({
    id: 'coupon-1',
    storeId,
    code: 'TEST10',
    discountType: 'PERCENTAGE',
    discountValue: 10,
    scope: 'ALL_PRODUCTS',
    isActive: true,
    usedCount: 0,
    maxUses: null,
    expiresAt: null,
    minOrderAmount: null,
    maxDiscountAmount: null,
    everyNthItem: null,
    categoryId: null,
    productIds: null,
    ...overrides,
  });

  const items = [
    {
      productId: 'product-1',
      unitPrice: 2000,
      quantity: 2,
    },
    {
      productId: 'product-2',
      unitPrice: 3000,
      quantity: 2,
    },
  ];

  beforeEach(async () => {
    jest.resetAllMocks();

    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          CouponService,
          {
            provide: getRepositoryToken(Coupon),
            useValue: couponRepo,
          },
          {
            provide: getRepositoryToken(Product),
            useValue: productRepo,
          },
          {
            provide: StoreService,
            useValue: {},
          },
          {
            provide: StoreAccessService,
            useValue: {},
          },
        ],
      }).compile();

    service = module.get<CouponService>(CouponService);

    couponRepo.findOne.mockResolvedValue(createCoupon());

    productRepo.find.mockResolvedValue([
      {
        id: 'product-1',
        category: { id: 'category-1' },
      },
      {
        id: 'product-2',
        category: { id: 'category-2' },
      },
    ]);
  });

  it('UT-CPN-01: should normalize the coupon code and calculate percentage discount', async () => {
    const result = await service.evaluateCoupon(
      storeId, '  test10  ', 10000,
    );

    expect(couponRepo.findOne).toHaveBeenCalledWith({
      where: {
        storeId,
        code: 'TEST10',
      },
    });

    expect(result.discountAmount).toBe(1000);
    expect(result.finalTotal).toBe(9000);
  });

  it('UT-CPN-02: should calculate a fixed discount', async () => {
    couponRepo.findOne.mockResolvedValue(
      createCoupon({
        discountType: 'FIXED',
        discountValue: 1500,
      }),
    );

    const result = await service.evaluateCoupon(
      storeId, 'TEST10', 10000,
    );

    expect(result.discountAmount).toBe(1500);
    expect(result.finalTotal).toBe(8500);
  });

  it('UT-CPN-03: should prevent a negative final total', async () => {
    couponRepo.findOne.mockResolvedValue(
      createCoupon({
        discountType: 'FIXED',
        discountValue: 15000,
      }),
    );

    const result = await service.evaluateCoupon(
      storeId, 'TEST10', 10000,
    );

    expect(result.discountAmount).toBe(10000);
    expect(result.finalTotal).toBe(0);
  });

  it('UT-CPN-04: should enforce the maximum percentage discount', async () => {
    couponRepo.findOne.mockResolvedValue(
      createCoupon({
        discountValue: 50,
        maxDiscountAmount: 2000,
      }),
    );

    const result = await service.evaluateCoupon(
      storeId, 'TEST10', 10000,
    );

    expect(result.discountAmount).toBe(2000);
    expect(result.finalTotal).toBe(8000);
  });

  it('UT-CPN-05: should round the discount to whole forints', async () => {
    const result = await service.evaluateCoupon(
      storeId, 'TEST10', 999,
    );

    expect(result.discountAmount).toBe(100);
    expect(result.finalTotal).toBe(899);
  });

  it('UT-CPN-06: should accept the exact minimum order amount', async () => {
    couponRepo.findOne.mockResolvedValue(
      createCoupon({
        minOrderAmount: 10000,
      }),
    );

    const result = await service.evaluateCoupon(
      storeId, 'TEST10', 10000,
    );

    expect(result.finalTotal).toBe(9000);
  });

  it('UT-CPN-07: should apply a category-specific discount', async () => {
    couponRepo.findOne.mockResolvedValue(
      createCoupon({
        scope: 'CATEGORY',
        categoryId: 'category-1',
      }),
    );

    const result = await service.evaluateCoupon(
      storeId, 'TEST10', 10000, items,
    );

    expect(result.eligibleSubtotal).toBe(4000);
    expect(result.eligibleUnitsCount).toBe(2);
    expect(result.discountAmount).toBe(400);
    expect(result.finalTotal).toBe(9600);
  });

  it('UT-CPN-08: should apply a product-specific discount', async () => {
    couponRepo.findOne.mockResolvedValue(
      createCoupon({
        scope: 'SPECIFIC_PRODUCTS',
        productIds: ['product-2'],
      }),
    );

    const result = await service.evaluateCoupon(
      storeId, 'TEST10', 10000, items,
    );

    expect(result.eligibleSubtotal).toBe(6000);
    expect(result.eligibleUnitsCount).toBe(2);
    expect(result.discountAmount).toBe(600);
    expect(result.finalTotal).toBe(9400);
  });

  it('UT-CPN-09: should apply the discount to every second unit', async () => {
    couponRepo.findOne.mockResolvedValue(
      createCoupon({
        discountValue: 50,
        everyNthItem: 2,
      }),
    );

    const result = await service.evaluateCoupon(
      storeId, 'TEST10', 10000, items,
    );

    expect(result.eligibleUnitsCount).toBe(2);
    expect(result.eligibleSubtotal).toBe(5000);
    expect(result.discountAmount).toBe(2500);
    expect(result.finalTotal).toBe(7500);
  });

  it('UT-CPN-10: should reject insufficient eligible units', async () => {
    couponRepo.findOne.mockResolvedValue(
      createCoupon({
        everyNthItem: 5,
      }),
    );

    await expect(
      service.evaluateCoupon(
        storeId, 'TEST10', 10000, items,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('UT-CPN-11: should reject a cart without eligible products', async () => {
    couponRepo.findOne.mockResolvedValue(
      createCoupon({
        scope: 'CATEGORY',
        categoryId: 'category-unknown',
      }),
    );

    await expect(
      service.evaluateCoupon(
        storeId, 'TEST10', 10000, items,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('UT-CPN-12: should reject a nonexistent coupon', async () => {
    couponRepo.findOne.mockResolvedValue(null);

    await expect(
      service.evaluateCoupon(
        storeId, 'UNKNOWN', 10000,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('UT-CPN-13: should reject an inactive coupon', async () => {
    couponRepo.findOne.mockResolvedValue(
      createCoupon({
        isActive: false,
      }),
    );

    await expect(
      service.evaluateCoupon(
        storeId, 'TEST10', 10000,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('UT-CPN-14: should reject an expired coupon', async () => {
    couponRepo.findOne.mockResolvedValue(
      createCoupon({
        expiresAt: new Date(Date.now() - 60000),
      }),
    );

    await expect(
      service.evaluateCoupon(
        storeId, 'TEST10', 10000,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('UT-CPN-15: should reject a coupon at its usage limit', async () => {
    couponRepo.findOne.mockResolvedValue(
      createCoupon({
        maxUses: 5,
        usedCount: 5,
      }),
    );

    await expect(
      service.evaluateCoupon(
        storeId, 'TEST10', 10000,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('UT-CPN-16: should reject an order below the minimum amount', async () => {
    couponRepo.findOne.mockResolvedValue(
      createCoupon({
        minOrderAmount: 10000,
      }),
    );

    await expect(
      service.evaluateCoupon(
        storeId, 'TEST10', 9999,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('UT-CPN-17: should increment usage through the transaction manager', async () => {
    const transactionCouponRepo = {
      findOne: jest.fn().mockResolvedValue(createCoupon()),
    };

    const transactionProductRepo = {
      find: jest.fn().mockResolvedValue([]),
    };

    const manager = {
      queryRunner: { isTransactionActive: true },
      getRepository: jest.fn((entity) =>
        entity === Coupon
          ? transactionCouponRepo
          : transactionProductRepo,
      ),
      increment: jest.fn().mockResolvedValue({
        affected: 1,
      }),
    };

    const result = await service.consumeCouponInTransaction(
      storeId,
      'TEST10',
      10000,
      items,
      manager as unknown as EntityManager,
    );

    expect(manager.increment).toHaveBeenCalledTimes(1);

    expect(manager.increment).toHaveBeenCalledWith(
      Coupon,
      { id: 'coupon-1', storeId },
      'usedCount',
      1,
    );

    expect(couponRepo.findOne).not.toHaveBeenCalled();
    expect(productRepo.find).not.toHaveBeenCalled();

    expect(result).toEqual({
      couponId: 'coupon-1',
      eligibleUnitsByItem: items.map(item => item.quantity),
      couponCode: 'TEST10',
      discountAmount: 1000,
      finalTotal: 9000,
    });
  });

  it('UT-CPN-18: should not increment usage for an invalid coupon', async () => {
    const manager = {
      queryRunner: { isTransactionActive: true },
      getRepository: jest.fn().mockReturnValue({
        findOne: jest.fn().mockResolvedValue(null),
      }),
      increment: jest.fn(),
    };

    await expect(
      service.consumeCouponInTransaction(
        storeId,
        'INVALID',
        10000,
        items,
        manager as unknown as EntityManager,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(manager.increment).not.toHaveBeenCalled();
  });
});
