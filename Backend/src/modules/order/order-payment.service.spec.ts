import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { OrderService } from './order.service';
import { Order } from './entities/order.entity';
import { User } from '../user/entities/user.entity';
import { Product } from '../product/entities/product.entity';
import { ProductReservation } from '../product/entities/product-reservation.entity';
import { MailService } from '../mail/mail.service';
import { InstalledPluginService } from '../installed-plugin/installed-plugin.service';
import { ProductService } from '../product/product.service';
import { StoreAccessService } from '../store-team/store-access.service';
import { NotificationService } from '../notification/notification.service';
import { CouponService } from '../coupon/coupon.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { PaymentFactory } from '../payment/payment.factory';

describe('OrderService - payment initialization', () => {
  let service: OrderService;
  let module: TestingModule;

  const orderId = 'order-1';
  const storeId = 'store-1';
  const buyer = { userId: 'buyer-1', role: 'user' };
  const sessionId = 'session-1';
  const config = { destinationAccountId: 'test-account' };
  const orderRepo = { findOne: jest.fn(), update: jest.fn() };
  const installedPluginMock = { findAllByStore: jest.fn() };
  const productMock = { validateStockAndHandle: jest.fn() };
  const manager = { findOne: jest.fn(), find: jest.fn(), update: jest.fn() };
  let reservationRows: any[];
  const dataSourceMock = { transaction: jest.fn() };
  const paymentProvider = {
    createPaymentIntent: jest.fn(),
    mapWebhookEvent: jest.fn(),
  };

  const savedOrder = (overrides = {}) => ({
    id: orderId,
    user_id: buyer.userId,
    store_id: storeId,
    store: { id: storeId },
    status: 'PENDING',
    paymentMethod: 'card',
    total: '7000.00', // TypeORM decimal values can be strings at runtime.
    items: [
      { product_id: 'product-1', quantity: 2, unit_price: 2000 },
      { product_id: 'product-2', quantity: 1, unit_price: 3000 },
    ],
    ...overrides,
  });

  const cart = () => [
    { productId: 'product-1', quantity: 2 },
    { productId: 'product-2', quantity: 1 },
  ];

  beforeEach(async () => {
    jest.resetAllMocks();
    reservationRows = [];
    manager.find.mockImplementation(async () => [...reservationRows]);
    manager.update.mockResolvedValue({ affected: 1 });
    orderRepo.update.mockResolvedValue({ affected: 1 });
    orderRepo.findOne.mockResolvedValue(savedOrder());
    manager.findOne.mockImplementation(async (entity, options) => {
      if (entity === Order) return savedOrder();
      if (entity === Product) {
        return {
          id: options.where.id,
          storeId,
          store: { id: storeId },
          stock: 10,
        };
      }
      return null;
    });
    dataSourceMock.transaction.mockImplementation(async (callback) =>
      callback(manager),
    );
    productMock.validateStockAndHandle.mockImplementation(
      async (id, quantity, _manager, cash, session) => {
        if (!cash && session)
          reservationRows.push({
            session_id: session,
            quantity,
            product: { id, storeId },
            expires_at: new Date(Date.now() + 600000),
          });
      },
    );
    installedPluginMock.findAllByStore.mockResolvedValue([
      {
        enabled: true,
        plugin: { category: 'payment', identifier: 'stripe-payment' },
        config,
      },
    ]);
    paymentProvider.createPaymentIntent.mockResolvedValue({
      clientSecret: 'mock-secret',
      paymentIntentId: 'pi_fixture',
    });
    jest.spyOn(PaymentFactory, 'getProvider').mockReturnValue(paymentProvider);

    module = await Test.createTestingModule({
      providers: [
        OrderService,
        { provide: getRepositoryToken(Order), useValue: orderRepo },
        { provide: getRepositoryToken(User), useValue: {} },
        { provide: getRepositoryToken(Product), useValue: {} },
        { provide: getRepositoryToken(ProductReservation), useValue: {} },
        { provide: MailService, useValue: {} },
        { provide: InstalledPluginService, useValue: installedPluginMock },
        { provide: DataSource, useValue: dataSourceMock },
        { provide: ProductService, useValue: productMock },
        { provide: StoreAccessService, useValue: {} },
        { provide: NotificationService, useValue: {} },
        { provide: CouponService, useValue: {} },
        { provide: AuditLogService, useValue: {} },
      ],
    }).compile();
    service = module.get(OrderService);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await module?.close();
  });

  it('UT-PAY-01: should initialize a valid online payment', async () => {
    const result = await service.createPaymentIntent(
      7000,
      orderId,
      storeId,
      cart(),
      sessionId,
      buyer,
    );
    expect(result).toEqual({ clientSecret: 'mock-secret' });
    expect(installedPluginMock.findAllByStore).toHaveBeenCalledWith(storeId);
    expect(PaymentFactory.getProvider).toHaveBeenCalledWith('stripe-payment');
    expect(paymentProvider.createPaymentIntent).toHaveBeenCalledWith(
      orderId,
      7000,
      'huf',
      config,
    );
    expect(productMock.validateStockAndHandle).toHaveBeenCalledTimes(2);
  });

  it('UT-PAY-02: should use the persisted order total instead of the request amount', async () => {
    await service.createPaymentIntent(
      1,
      orderId,
      storeId,
      cart(),
      sessionId,
      buyer,
    );
    expect(paymentProvider.createPaymentIntent).toHaveBeenCalledWith(
      orderId,
      7000,
      'huf',
      config,
    );
  });

  it('UT-PAY-03: should select the payment plugin from the persisted store', async () => {
    await service.createPaymentIntent(
      7000,
      orderId,
      'foreign-store',
      cart(),
      sessionId,
      buyer,
    );
    expect(installedPluginMock.findAllByStore).toHaveBeenCalledWith(storeId);
    expect(installedPluginMock.findAllByStore).not.toHaveBeenCalledWith(
      'foreign-store',
    );
  });

  it('UT-PAY-04: should reserve only the products and quantities in the persisted order', async () => {
    await service.createPaymentIntent(
      7000,
      orderId,
      storeId,
      [{ productId: 'foreign-product', quantity: 9 }],
      sessionId,
      buyer,
    );
    const reservedItems = productMock.validateStockAndHandle.mock.calls.map(
      ([id, quantity]) => ({ productId: id, quantity }),
    );
    expect(reservedItems).toEqual(cart());
  });

  it('UT-PAY-05: should reject an order that does not exist', async () => {
    orderRepo.update.mockResolvedValue({ affected: 1 });
    orderRepo.findOne.mockResolvedValue(null);
    manager.findOne.mockResolvedValue(null);
    await expect(
      service.createPaymentIntent(
        7000,
        'unknown-order',
        storeId,
        cart(),
        sessionId,
        buyer,
      ),
    ).rejects.toThrow();
    expect(productMock.validateStockAndHandle).not.toHaveBeenCalled();
    expect(paymentProvider.createPaymentIntent).not.toHaveBeenCalled();
  });

  it.each([
    ['UT-PAY-06', { paymentMethod: 'cash' }],
    ['UT-PAY-07', { status: 'CANCELLED' }],
  ])(
    '%s: should reject an order not eligible for online payment',
    async (_, overrides) => {
      orderRepo.update.mockResolvedValue({ affected: 1 });
      orderRepo.findOne.mockResolvedValue(savedOrder(overrides));
      manager.findOne.mockResolvedValue(savedOrder(overrides));
      await expect(
        service.createPaymentIntent(
          7000,
          orderId,
          storeId,
          cart(),
          sessionId,
          buyer,
        ),
      ).rejects.toThrow();
      expect(productMock.validateStockAndHandle).not.toHaveBeenCalled();
      expect(paymentProvider.createPaymentIntent).not.toHaveBeenCalled();
    },
  );

  it('UT-PAY-08: should reject a missing payment plugin before reserving stock', async () => {
    installedPluginMock.findAllByStore.mockResolvedValue([]);
    await expect(
      service.createPaymentIntent(
        7000,
        orderId,
        storeId,
        cart(),
        sessionId,
        buyer,
      ),
    ).rejects.toThrow();
    expect(productMock.validateStockAndHandle).not.toHaveBeenCalled();
    expect(paymentProvider.createPaymentIntent).not.toHaveBeenCalled();
  });
  // További regressziós esetek: a foglalás kötése és a mentett adatok ellenőrzése.
  it.each([
    ['UT-PAY-09', 'foreign-session'],
    ['UT-PAY-10', undefined],
  ])(
    '%s: should reserve stock under the persisted order ID',
    async (_, suppliedSession) => {
      await service.createPaymentIntent(
        7000,
        orderId,
        storeId,
        cart(),
        suppliedSession,
        buyer,
      );
      expect(productMock.validateStockAndHandle).toHaveBeenCalledTimes(2);
      expect(productMock.validateStockAndHandle).toHaveBeenNthCalledWith(
        1,
        'product-1',
        2,
        manager,
        false,
        orderId,
      );
      expect(productMock.validateStockAndHandle).toHaveBeenNthCalledWith(
        2,
        'product-2',
        1,
        manager,
        false,
        orderId,
      );
    },
  );

  it('UT-PAY-11: should reject an order containing a product from another store', async () => {
    manager.findOne.mockImplementation(async (entity, options) =>
      entity === Order
        ? savedOrder()
        : { id: options.where.id, storeId: 'foreign-store', stock: 10 },
    );
    await expect(
      service.createPaymentIntent(
        7000,
        orderId,
        storeId,
        cart(),
        sessionId,
        buyer,
      ),
    ).rejects.toThrow();
    expect(productMock.validateStockAndHandle).not.toHaveBeenCalled();
    expect(paymentProvider.createPaymentIntent).not.toHaveBeenCalled();
  });

  it('UT-PAY-12: should reject a nonpositive persisted total', async () => {
    orderRepo.update.mockResolvedValue({ affected: 1 });
    orderRepo.findOne.mockResolvedValue(savedOrder({ total: '0.00' }));
    await expect(
      service.createPaymentIntent(
        7000,
        orderId,
        storeId,
        cart(),
        sessionId,
        buyer,
      ),
    ).rejects.toThrow();
    expect(productMock.validateStockAndHandle).not.toHaveBeenCalled();
    expect(paymentProvider.createPaymentIntent).not.toHaveBeenCalled();
  });
});
