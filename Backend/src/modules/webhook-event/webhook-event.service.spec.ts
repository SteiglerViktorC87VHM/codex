import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { WebhookEventService } from './webhook-event.service';
import { WebhookEvent } from './entities/webhook-event.entity';
import { Order } from '../order/entities/order.entity';
import { Product } from '../product/entities/product.entity';
import { ProductReservation } from '../product/entities/product-reservation.entity';
import { InvoiceService } from '../billing/invoice.service';
import { NotificationService } from '../notification/notification.service';
import { PaymentFactory } from '../payment/payment.factory';
import { UnifiedPaymentStatus } from './dto/unified-webhook.dto';

// No external payment, invoicing or database connection is used.
describe('WebhookEventService - payment processing', () => {
  let service: WebhookEventService;
  const orderId = 'order-1';
  const storeId = 'store-1';
  const customerId = 'customer-1';
  const webhookRepo = { create: jest.fn(), save: jest.fn() };
  const orderRepo = { findOne: jest.fn(), save: jest.fn(), update: jest.fn() };
  const reservationRepo = { delete: jest.fn() };
  const manager = {
    find: jest.fn(),
    findOne: jest.fn(),
    save: jest.fn(),
    remove: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const productRepo = { manager: { transaction: jest.fn() } };
  const invoiceMock = { processInvoicingForOrder: jest.fn() };
  const notificationMock = {
    sendToUser: jest.fn(),
    sendToStores: jest.fn(),
    sendStoreAlert: jest.fn(),
  };
  const provider = {
    createPaymentIntent: jest.fn(),
    mapWebhookEvent: jest.fn(),
  };
  const savedAudit = { id: 'internal-event-1' };

  const orderFixture = () => ({
    id: orderId,
    store_id: storeId,
    store: { id: storeId },
    user_id: customerId,
    status: 'PENDING',
    paymentMethod: 'card',
    total: 7000,
    customerName: 'Test customer',
    customerEmail: 'test@example.com',
    items: [{ product_id: 'product-1', quantity: 2, unit_price: 3500 }],
  });
  const reservationFixture = (stock = 10) => ({
    id: 'reservation-1',
    session_id: orderId,
    quantity: 2,
    product: {
      id: 'product-1',
      name: 'Product A',
      stock,
      storeId,
      store: { id: storeId },
    },
  });
  let order: ReturnType<typeof orderFixture>;
  let reservation: ReturnType<typeof reservationFixture>;

  function event(
    status: UnifiedPaymentStatus = 'SUCCEEDED',
    sessionId = orderId,
  ) {
    const types: Record<UnifiedPaymentStatus, string> = {
      SUCCEEDED: 'payment_intent.succeeded',
      FAILED: 'payment_intent.payment_failed',
      CANCELLED: 'payment_intent.canceled',
      PENDING: 'payment_intent.processing',
    };
    const raw = {
      id: 'evt_test_1',
      type: types[status],
      data: {
        object: {
          id: 'pi_test_1',
          object: 'payment_intent',
          amount: 700000,
          amount_received: 700000,
          currency: 'huf',
          metadata: { order_id: orderId, session_id: sessionId },
        },
      },
    };
    provider.mapWebhookEvent.mockReturnValue({
      provider: 'STRIPE',
      orderId,
      sessionId,
      status,
      rawPayload: raw,
    });
    return raw;
  }

  beforeEach(async () => {
    jest.resetAllMocks();
    jest.spyOn(PaymentFactory, 'getProvider').mockReturnValue(provider);
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    order = orderFixture();
    reservation = reservationFixture();
    webhookRepo.create.mockImplementation((data) => data);
    webhookRepo.save.mockResolvedValue(savedAudit);
    orderRepo.findOne.mockResolvedValue(order);
    orderRepo.save.mockImplementation(async (data) => data);
    reservationRepo.delete.mockResolvedValue({ affected: 1 });
    manager.find.mockResolvedValue([reservation]);
    manager.findOne.mockImplementation(async (entity, options) => {
      if (entity === Order) return orderRepo.findOne(options);
      if (entity === Product && options.where.id === reservation.product.id)
        return reservation.product;
      return null;
    });
    manager.update.mockResolvedValue({ affected: 1 });
    manager.delete.mockResolvedValue({ affected: 1 });
    orderRepo.update.mockResolvedValue({ affected: 1 });
    manager.save.mockImplementation(async (data) => data);
    manager.remove.mockImplementation(async (data) => data);
    productRepo.manager.transaction.mockImplementation(async (callback) =>
      callback(manager),
    );
    invoiceMock.processInvoicingForOrder.mockResolvedValue(null);
    notificationMock.sendToUser.mockResolvedValue(undefined);
    notificationMock.sendToStores.mockResolvedValue(undefined);
    notificationMock.sendStoreAlert.mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WebhookEventService,
        { provide: getRepositoryToken(WebhookEvent), useValue: webhookRepo },
        { provide: getRepositoryToken(Order), useValue: orderRepo },
        {
          provide: getRepositoryToken(ProductReservation),
          useValue: reservationRepo,
        },
        { provide: getRepositoryToken(Product), useValue: productRepo },
        { provide: InvoiceService, useValue: invoiceMock },
        { provide: NotificationService, useValue: notificationMock },
      ],
    }).compile();
    service = module.get(WebhookEventService);
  });

  afterEach(() => jest.restoreAllMocks());

  it('UT-WHK-01: should decrement reserved stock and remove the reservation after success', async () => {
    const result = await service.processPaymentWebhook('stripe', event());
    expect(manager.find).toHaveBeenCalledWith(ProductReservation, {
      where: { session_id: orderId },
      relations: ['product', 'product.store'],
    });
    expect(reservation.product.stock).toBe(8);
    expect(manager.save).toHaveBeenCalledWith(reservation.product);
    expect(manager.remove).toHaveBeenCalledWith(reservation);
    expect(invoiceMock.processInvoicingForOrder).toHaveBeenCalledTimes(1);
    expect(result).toEqual(savedAudit);
  });

  it('UT-WHK-02: should notify the store about low stock', async () => {
    reservation.product.stock = 6;
    await service.processPaymentWebhook('stripe', event());
    expect(reservation.product.stock).toBe(4);
    expect(notificationMock.sendStoreAlert).toHaveBeenCalledWith(
      [storeId],
      expect.stringContaining('4 db'),
      undefined,
      'LOW_STOCK',
    );
  });

  it('UT-WHK-03: should release reservations for cancelled payment without deducting stock', async () => {
    await service.processPaymentWebhook('stripe', event('CANCELLED'));
    expect(manager.delete).toHaveBeenCalledWith(ProductReservation, {
      session_id: orderId,
    });
    expect(manager.update).toHaveBeenCalledWith(Order, orderId, {
      status: 'CANCELLED',
    });
    expect(productRepo.manager.transaction).toHaveBeenCalledTimes(1);
    expect(manager.save).not.toHaveBeenCalled();
    expect(invoiceMock.processInvoicingForOrder).not.toHaveBeenCalled();
    expect(order.status).toBe('CANCELLED');
  });

  it('UT-WHK-04: should not change stock or order status for a pending event', async () => {
    await service.processPaymentWebhook('stripe', event('PENDING'));
    expect(manager.save).not.toHaveBeenCalled();
    expect(manager.delete).not.toHaveBeenCalled();
    expect(reservationRepo.delete).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
    expect(orderRepo.save).not.toHaveBeenCalled();
    expect(invoiceMock.processInvoicingForOrder).not.toHaveBeenCalled();
  });

  it('UT-WHK-05: should not initiate business operations for an unmapped event', async () => {
    const raw = event();
    provider.mapWebhookEvent.mockReturnValue(null);
    await service.processPaymentWebhook('stripe', raw);
    expect(webhookRepo.save).toHaveBeenCalledTimes(1);
    expect(manager.update).not.toHaveBeenCalled();
    expect(orderRepo.save).not.toHaveBeenCalled();
    expect(productRepo.manager.transaction).not.toHaveBeenCalled();
    expect(manager.delete).not.toHaveBeenCalled();
    expect(reservationRepo.delete).not.toHaveBeenCalled();
    expect(invoiceMock.processInvoicingForOrder).not.toHaveBeenCalled();
  });

  it('UT-WHK-06: should report invoicing errors to the store', async () => {
    invoiceMock.processInvoicingForOrder.mockRejectedValue(
      new Error('Invoice provider unavailable'),
    );
    await service.processPaymentWebhook('stripe', event());
    expect(notificationMock.sendToStores).toHaveBeenCalledWith(
      [storeId],
      expect.stringContaining('Számlázási hiba'),
    );
    expect(webhookRepo.save).toHaveBeenCalledTimes(1);
  });

  it('UT-WHK-07: should set a valid PROCESSING order status after payment', async () => {
    await service.processPaymentWebhook('stripe', event());
    expect(order.status).toBe('PROCESSING');
    expect(manager.update).toHaveBeenCalledWith(Order, orderId, {
      status: 'PROCESSING',
      invoiceAttemptState: 'READY',
      invoicePaymentMethod: 'online_bankcard',
    });
    expect(manager.findOne).toHaveBeenCalledWith(Order, {
      where: { id: orderId },
      lock: { mode: 'pessimistic_write' },
    });
  });

  it('UT-WHK-08: should not deduct stock or invoice twice for a replayed success event', async () => {
    // Simulate reservations already removed by the first delivery.
    manager.find.mockResolvedValueOnce([reservation]).mockResolvedValueOnce([]);
    invoiceMock.processInvoicingForOrder.mockResolvedValue({
      invoiceNumber: 'TEST-001',
      downloadUrl: '',
    });
    const raw = event();
    await service.processPaymentWebhook('stripe', raw);
    await service.processPaymentWebhook('stripe', raw);
    expect(manager.save).toHaveBeenCalledTimes(1);
    expect(reservation.product.stock).toBe(8);
    expect(invoiceMock.processInvoicingForOrder).toHaveBeenCalledTimes(1);
  });

  it('UT-WHK-09: should not deduct stock for a nonexistent order', async () => {
    orderRepo.findOne.mockResolvedValue(null);
    await service.processPaymentWebhook('stripe', event());
    expect(manager.save).not.toHaveBeenCalled();
    expect(manager.remove).not.toHaveBeenCalled();
    expect(invoiceMock.processInvoicingForOrder).not.toHaveBeenCalled();
  });

  it('UT-WHK-10: should not consume reservations from an unrelated session', async () => {
    reservation.session_id = 'other-order';
    await service.processPaymentWebhook(
      'stripe',
      event('SUCCEEDED', 'other-order'),
    );
    expect(manager.save).not.toHaveBeenCalled();
    expect(manager.remove).not.toHaveBeenCalled();
    expect(invoiceMock.processInvoicingForOrder).not.toHaveBeenCalled();
  });

  it('UT-WHK-11: should not cancel an already processed order on a late failure', async () => {
    order.status = 'PROCESSING';
    await service.processPaymentWebhook('stripe', event('FAILED'));
    expect(order.status).toBe('PROCESSING');
    expect(manager.delete).not.toHaveBeenCalled();
    expect(reservationRepo.delete).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
    expect(orderRepo.save).not.toHaveBeenCalled();
  });

  it('UT-WHK-12: should map a raw Stripe event to the audit entity fields', async () => {
    const raw = event('PENDING');
    Object.assign(raw.data.object, {
      client_secret: 'synthetic-private-value',
    });
    await service.processPaymentWebhook('stripe', raw);
    expect(webhookRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        event_type: raw.type,
        payload: expect.objectContaining({ id: raw.id, type: raw.type }),
      }),
    );
    expect(
      webhookRepo.create.mock.calls[0][0].payload.data.object,
    ).not.toHaveProperty('client_secret');
    // A Stripe event ID is not the local UUID primary key.
    expect(webhookRepo.create.mock.calls[0][0].id).not.toBe(raw.id);
  });
  it('UT-WHK-13: should reject a payment with an incorrect received amount', async () => {
    const raw = event();
    raw.data.object.amount_received = 100;
    await expect(
      service.processPaymentWebhook('stripe', raw),
    ).rejects.toThrow();
    expect(manager.save).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
    expect(invoiceMock.processInvoicingForOrder).not.toHaveBeenCalled();
  });

  it('UT-WHK-14: should reject reservations that do not match the order quantity', async () => {
    reservation.quantity = 3;
    await expect(
      service.processPaymentWebhook('stripe', event()),
    ).rejects.toThrow();
    expect(manager.save).not.toHaveBeenCalled();
    expect(manager.remove).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('UT-WHK-15: should reject a reservation belonging to another store', async () => {
    reservation.product.storeId = 'foreign-store';
    await expect(
      service.processPaymentWebhook('stripe', event()),
    ).rejects.toThrow();
    expect(manager.save).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('UT-WHK-16: should not process a cash order as a card payment', async () => {
    order.paymentMethod = 'cash';
    await service.processPaymentWebhook('stripe', event());
    expect(manager.save).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
    expect(invoiceMock.processInvoicingForOrder).not.toHaveBeenCalled();
  });

  it('UT-WHK-17: should not invoice when the database transaction fails', async () => {
    productRepo.manager.transaction.mockRejectedValue(
      new Error('Database transaction failed'),
    );
    await expect(
      service.processPaymentWebhook('stripe', event()),
    ).rejects.toThrow('Database transaction failed');
    expect(invoiceMock.processInvoicingForOrder).not.toHaveBeenCalled();
    expect(notificationMock.sendStoreAlert).not.toHaveBeenCalled();
    expect(notificationMock.sendToUser).not.toHaveBeenCalled();
  });
});
