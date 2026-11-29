
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import {
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { ProductService } from './product.service';
import { Product } from './entities/product.entity';
import { ProductReservation } from './entities/product-reservation.entity';
import { StoreService } from '../store/store.service';
import { CategoryService } from '../category/category.service';
import { NotificationService } from '../notification/notification.service';
import { SystemSettingsService } from '../system-settings/system-settings.service';
import { AuditLogService } from '../audit-log/audit-log.service';

describe('ProductService - stock management', () => {
  let service: ProductService;

  const productId = 'product-1';
  const sessionId = 'session-1';

  const notificationMock = {
    sendStoreAlert: jest.fn(),
  };

  const settingsMock = {
    getSettings: jest.fn(),
  };

  const cleanupQuery = {
    delete: jest.fn().mockReturnThis(),
    from: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    execute: jest.fn(),
  };

  const reservationQuery = {
    select: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    getRawOne: jest.fn(),
  };

  const manager = {
    createQueryBuilder: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  };

  const entityManager = manager as unknown as EntityManager;

  const createProduct = (stock = 10) => ({
    id: productId,
    name: 'Test product',
    stock,
    store: { id: 'store-1' },
  });

  beforeEach(async () => {
    jest.resetAllMocks();

    cleanupQuery.delete.mockReturnThis();
    cleanupQuery.from.mockReturnThis();
    cleanupQuery.where.mockReturnThis();
    cleanupQuery.execute.mockResolvedValue({
      affected: 0,
    });

    reservationQuery.select.mockReturnThis();
    reservationQuery.where.mockReturnThis();
    reservationQuery.getRawOne.mockResolvedValue({
      totalReserved: '3',
    });

    manager.createQueryBuilder.mockImplementation(
      (entity?: unknown) =>
        entity === ProductReservation
          ? reservationQuery
          : cleanupQuery,
    );

    manager.findOne.mockResolvedValue(createProduct());

    manager.create.mockImplementation(
      (_entity, data) => data,
    );

    manager.save.mockImplementation(
      async (data) => data,
    );

    notificationMock.sendStoreAlert
      .mockResolvedValue(undefined);

    settingsMock.getSettings.mockResolvedValue({
      cart_reservation_minutes: 20,
    });

    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          ProductService,
          {
            provide: CACHE_MANAGER,
            useValue: {},
          },
          {
            provide: getRepositoryToken(Product),
            useValue: {},
          },
          {
            provide: StoreService,
            useValue: {},
          },
          {
            provide: CategoryService,
            useValue: {},
          },
          {
            provide: NotificationService,
            useValue: notificationMock,
          },
          {
            provide: SystemSettingsService,
            useValue: settingsMock,
          },
          {
            provide: AuditLogService,
            useValue: {},
          },
        ],
      }).compile();

    service = module.get<ProductService>(ProductService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('UT-STK-01: should decrease stock for a cash purchase', async () => {
    const result = await service.validateStockAndHandle(
      productId,
      2,
      entityManager,
      true,
    );

    expect(result.stock).toBe(8);

    expect(manager.save).toHaveBeenCalledWith(
      expect.objectContaining({ stock: 8 }),
    );

    expect(manager.create).not.toHaveBeenCalled();

    expect(notificationMock.sendStoreAlert)
      .not.toHaveBeenCalled();
  });

  it('UT-STK-02: should reject a purchase exceeding available stock', async () => {
    await expect(
      service.validateStockAndHandle(
        productId,
        8,
        entityManager,
        true,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(manager.save).not.toHaveBeenCalled();
    expect(manager.create).not.toHaveBeenCalled();
  });

  it('UT-STK-03: should reject a nonexistent product', async () => {
    manager.findOne.mockResolvedValue(null);

    await expect(
      service.validateStockAndHandle(
        'unknown-product',
        1,
        entityManager,
        true,
      ),
    ).rejects.toThrow(NotFoundException);

    expect(manager.save).not.toHaveBeenCalled();
  });

  it('UT-STK-04: should delete expired reservations before checking stock', async () => {
    await service.validateStockAndHandle(
      productId,
      1,
      entityManager,
      false,
    );

    expect(cleanupQuery.from)
      .toHaveBeenCalledWith(ProductReservation);

    expect(cleanupQuery.where)
      .toHaveBeenCalledWith(expect.stringContaining('expires_at <= NOW() AND NOT EXISTS'), { productId });
    expect(cleanupQuery.where).toHaveBeenCalledWith(expect.stringContaining('AND product_id = :productId'), { productId });

    expect(cleanupQuery.execute)
      .toHaveBeenCalledTimes(1);

    expect(
      cleanupQuery.execute.mock.invocationCallOrder[0],
    ).toBeLessThan(
      reservationQuery.getRawOne.mock.invocationCallOrder[0],
    );

    expect(reservationQuery.where)
      .toHaveBeenCalledWith(
        'res.product_id = :productId',
        { productId },
      );
  });

  it('UT-STK-05: should accept the exact available quantity and notify about low stock', async () => {
    const result = await service.validateStockAndHandle(
      productId,
      7,
      entityManager,
      true,
    );

    expect(result.stock).toBe(3);

    expect(notificationMock.sendStoreAlert)
      .toHaveBeenCalledWith(
        ['store-1'],
        expect.stringContaining('3 db'),
        undefined,
        'LOW_STOCK',
      );
  });

  it('UT-STK-06: should reserve stock without decreasing physical stock for online payment', async () => {
    jest.useFakeTimers().setSystemTime(
      new Date('2026-11-25T10:00:00Z'),
    );

    const product = createProduct();

    manager.findOne.mockResolvedValue(product);

    const result = await service.validateStockAndHandle(
      productId,
      2,
      entityManager,
      false,
      sessionId,
    );

    const expectedReservation = {
      product,
      quantity: 2,
      session_id: sessionId,
      expires_at: new Date('2026-11-25T10:20:00Z'),
    };

    expect(manager.create).toHaveBeenCalledWith(
      ProductReservation,
      expectedReservation,
    );

    expect(manager.save)
      .toHaveBeenCalledWith(expectedReservation);

    expect(result.stock).toBe(10);
    expect(product.stock).toBe(10);
  });

  it('UT-STK-07: should use the default 15-minute reservation duration', async () => {
    jest.useFakeTimers().setSystemTime(
      new Date('2026-11-25T10:00:00Z'),
    );

    settingsMock.getSettings.mockResolvedValue({});

    await service.validateStockAndHandle(
      productId,
      2,
      entityManager,
      false,
      sessionId,
    );

    expect(manager.create).toHaveBeenCalledWith(
      ProductReservation,
      expect.objectContaining({
        expires_at: new Date('2026-11-25T10:15:00Z'),
      }),
    );
  });

  it('UT-STK-08: should only validate stock when no payment session exists', async () => {
    const result = await service.validateStockAndHandle(
      productId,
      2,
      entityManager,
      false,
    );

    expect(result.stock).toBe(10);

    expect(manager.create).not.toHaveBeenCalled();
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('UT-STK-09: should reject a negative purchase quantity', async () => {
    await expect(
      service.validateStockAndHandle(
        productId,
        -2,
        entityManager,
        true,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(manager.save).not.toHaveBeenCalled();
    expect(manager.create).not.toHaveBeenCalled();
  });
  it.each([
  ['UT-STK-10', 0],
  ['UT-STK-11', 1.5],
  ['UT-STK-12', NaN],
  ['UT-STK-13', Infinity],
])(
  '%s: should reject invalid quantity %s',
  async (_, quantity) => {
    await expect(
      service.validateStockAndHandle(
        productId,
        quantity,
        entityManager,
        true,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(manager.createQueryBuilder)
      .not.toHaveBeenCalled();

    expect(manager.save)
      .not.toHaveBeenCalled();

    expect(manager.create)
      .not.toHaveBeenCalled();
  },
);
});

