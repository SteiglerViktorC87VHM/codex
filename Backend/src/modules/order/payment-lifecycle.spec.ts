import { IsNull } from 'typeorm';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { OrderService } from './order.service';
import { Order } from './entities/order.entity';
import { ProductService } from '../product/product.service';
import { Product } from '../product/entities/product.entity';
import { ProductReservation } from '../product/entities/product-reservation.entity';
import { WebhookEventService } from '../webhook-event/webhook-event.service';
import { PaymentFactory } from '../payment/payment.factory';

// Isolated persistence and SDK mocks. No DB, Stripe, mail or Redis connection.
describe('Card order retention (mock persistence)', () => {
  const owner = { userId: 'owner-a', role: 'store_owner' };
  const admin = { userId: 'admin-a', role: 'admin' };
  const stranger = { userId: 'foreign', role: 'store_owner' };
  const orders = { findOne: jest.fn(), delete: jest.fn() };
  const team = { validateStoreAccess: jest.fn() };
  const audit = { record: jest.fn() };
  let service: OrderService;
  let row: any;
  beforeEach(() => {
    jest.resetAllMocks();
    row = {
      id: 'order-a',
      store_id: 'store-a',
      store: { id: 'store-a' },
      user_id: 'buyer-a',
      paymentMethod: 'card',
      status: 'PENDING',
      total: 4000,
    };
    orders.findOne.mockResolvedValue(row);
    orders.delete.mockResolvedValue({ affected: 1 });
    team.validateStoreAccess.mockImplementation(async (_store, actor) => {
      if (actor.userId !== owner.userId) throw new ForbiddenException();
      return true;
    });
    service = new OrderService(
      orders as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {
        transaction: async (work: (tx: unknown) => Promise<unknown>) =>
          work({ query: jest.fn(), getRepository: () => orders }),
      } as any,
      {} as any,
      team as any,
      {} as any,
      {} as any,
      audit as any,
    );
  });
  const noDelete = () => {
    expect(orders.delete).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  };
  it.each(['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED'])(
    'LC-01 owner cannot hard-delete card order %s',
    async (status) => {
      row.status = status;
      await expect(service.remove(row.id, owner)).rejects.toBeInstanceOf(
        ConflictException,
      );
      noDelete();
    },
  );
  it.each(['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED'])(
    'LC-02 admin cannot hard-delete card order %s',
    async (status) => {
      row.status = status;
      await expect(service.remove(row.id, admin)).rejects.toBeInstanceOf(
        ConflictException,
      );
      noDelete();
    },
  );
  it('LC-03 existing cash deletion and audit remain available', async () => {
    row.paymentMethod = 'cash';
    row.status = 'PROCESSING';
    await expect(service.remove(row.id, owner)).resolves.toEqual({
      affected: 1,
    });
    expect(orders.delete).toHaveBeenCalledWith({
      id: row.id,
      store_id: row.store_id,
      status: row.status,
      invoiceAttemptState: IsNull(),
      invoiceNumber: IsNull(),
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ORDER_DELETED' }),
    );
  });
  it('LC-04 foreign actor remains forbidden before deletion', async () => {
    await expect(service.remove(row.id, stranger)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    noDelete();
  });
  it('LC-05 unauthenticated actor remains forbidden', async () => {
    await expect(service.remove(row.id, undefined)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    noDelete();
  });
});

describe('Card payment lifecycle events (mock persistence)', () => {
  const webhooks = { create: jest.fn(), save: jest.fn() };
  const orders = { update: jest.fn() };
  const manager = {
    findOne: jest.fn(),
    find: jest.fn(),
    save: jest.fn(),
    remove: jest.fn(),
    delete: jest.fn(),
    update: jest.fn(),
  };
  const productRepo = { manager: { transaction: jest.fn() } };
  const invoice = { processInvoicingForOrder: jest.fn() };
  const notification = {
    sendStoreAlert: jest.fn(),
    sendToStores: jest.fn(),
    sendToUser: jest.fn(),
  };
  const provider = {
    createPaymentIntent: jest.fn(),
    mapWebhookEvent: jest.fn(),
  };
  let order: any;
  let product: any;
  let reservations: any[];
  let service: WebhookEventService;
  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(PaymentFactory, 'getProvider').mockReturnValue(provider as any);
    order = {
      id: 'order-a',
      store_id: 'store-a',
      user_id: 'buyer-a',
      paymentMethod: 'card',
      status: 'PENDING',
      total: 4000,
      items: [{ product_id: 'p-a', quantity: 2 }],
    };
    product = {
      id: 'p-a',
      storeId: 'store-a',
      stock: 10,
      name: 'Test product',
    };
    reservations = [
      {
        id: 'r-a',
        session_id: order.id,
        quantity: 2,
        product,
        expires_at: new Date(Date.now() + 60000),
      },
    ];
    webhooks.create.mockImplementation((v) => v);
    webhooks.save.mockImplementation(async (v) => v);
    manager.findOne.mockImplementation(async (entity, _options) =>
      entity === Order ? order : entity === Product ? product : null,
    );
    manager.find.mockImplementation(async () => reservations.slice());
    manager.delete.mockImplementation(async () => {
      reservations = [];
      return { affected: 1 };
    });
    manager.remove.mockImplementation(async (row) => {
      reservations = reservations.filter((r) => r.id !== row.id);
    });
    manager.update.mockImplementation(async (_entity, _id, changes) => {
      Object.assign(order, changes);
      return { affected: 1 };
    });
    manager.save.mockImplementation(async (row) => row);
    productRepo.manager.transaction.mockImplementation(async (cb) =>
      cb(manager),
    );
    invoice.processInvoicingForOrder.mockResolvedValue({
      invoiceNumber: 'TEST-1',
    });
    orders.update.mockResolvedValue({ affected: 1 });
    service = new WebhookEventService(
      webhooks as any,
      orders as any,
      {} as any,
      productRepo as any,
      invoice as any,
      notification as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  const event = async (
    status: 'FAILED' | 'SUCCEEDED' | 'CANCELLED' | 'PENDING',
  ) => {
    const type = {
      FAILED: 'payment_intent.payment_failed',
      SUCCEEDED: 'payment_intent.succeeded',
      CANCELLED: 'payment_intent.canceled',
      PENDING: 'payment_intent.processing',
    }[status];
    const raw = {
      type,
      data: {
        object: {
          id: 'pi_synthetic',
          object: 'payment_intent',
          amount_received: status === 'SUCCEEDED' ? 400000 : 0,
          currency: 'huf',
          metadata: { order_id: order.id, session_id: order.id },
        },
      },
    };
    provider.mapWebhookEvent.mockReturnValue({
      provider: 'STRIPE',
      status,
      orderId: order.id,
      sessionId: order.id,
      rawPayload: raw,
    });
    return service.processPaymentWebhook('stripe', raw);
  };
  it('LC-06 retryable failure is logged but does not cancel or release stock', async () => {
    await event('FAILED');
    expect(webhooks.save).toHaveBeenCalledTimes(1);
    expect(order.status).toBe('PENDING');
    expect(reservations).toHaveLength(1);
    expect(manager.update).not.toHaveBeenCalled();
    expect(manager.delete).not.toHaveBeenCalled();
    expect(invoice.processInvoicingForOrder).not.toHaveBeenCalled();
    expect(notification.sendToUser).not.toHaveBeenCalled();
  });
  it('LC-07 retryable failure followed by success consumes stock once', async () => {
    await event('FAILED');
    await event('SUCCEEDED');
    await event('SUCCEEDED');
    expect(order.status).toBe('PROCESSING');
    expect(product.stock).toBe(8);
    expect(reservations).toHaveLength(0);
    expect(invoice.processInvoicingForOrder).toHaveBeenCalledTimes(1);
  });
  it('LC-08 retryable failure followed by actual cancellation releases stock once', async () => {
    await event('FAILED');
    expect(reservations).toHaveLength(1);
    await event('CANCELLED');
    await event('CANCELLED');
    expect(order.status).toBe('CANCELLED');
    expect(reservations).toHaveLength(0);
    expect(manager.delete).toHaveBeenCalledTimes(1);
    expect(product.stock).toBe(10);
  });
  it('LC-09 late success with retained expired reservation still settles order', async () => {
    order.paymentAttemptExpiresAt = new Date(Date.now() - 1000);
    reservations[0].expires_at = new Date(Date.now() - 1000);
    await event('SUCCEEDED');
    expect(order.status).toBe('PROCESSING');
    expect(product.stock).toBe(8);
    expect(reservations).toHaveLength(0);
  });
  it('LC-10 late failure after success does not reverse order', async () => {
    await event('SUCCEEDED');
    await event('FAILED');
    expect(order.status).toBe('PROCESSING');
    expect(product.stock).toBe(8);
    expect(manager.delete).not.toHaveBeenCalled();
  });
  it('LC-11 processing event preserves the pending order and reservation', async () => {
    await event('PENDING');
    expect(order.status).toBe('PENDING');
    expect(reservations).toHaveLength(1);
    expect(manager.update).not.toHaveBeenCalled();
  });
});

describe('Expired reservation cleanup policy (query inspection and simulated persistence)', () => {
  // This is NOT a SQL engine. Simulate the specific cleanup predicates and inspect the emitted SQL.
  let rows: {
    quantity: number;
    expired: boolean;
    paymentMethod?: string;
    status?: string;
  }[];
  let predicate: string;
  const cleanup = {
    delete: jest.fn(),
    from: jest.fn(),
    where: jest.fn(),
    execute: jest.fn(),
  };
  const sum = { select: jest.fn(), where: jest.fn(), getRawOne: jest.fn() };
  const manager = {
    createQueryBuilder: jest.fn(),
    findOne: jest.fn(),
    save: jest.fn(),
  };
  let service: ProductService;
  let product: any;
  beforeEach(() => {
    jest.resetAllMocks();
    predicate = '';
    rows = [];
    product = { id: 'p-a', name: 'Test product', stock: 10 };
    cleanup.delete.mockReturnValue(cleanup);
    cleanup.from.mockReturnValue(cleanup);
    cleanup.where.mockImplementation((sql) => {
      predicate = sql;
      return cleanup;
    });
    cleanup.execute.mockImplementation(async () => {
      const protectsPendingCard =
        predicate.includes('NOT EXISTS') &&
        predicate.includes('product_reservations.session_id') &&
        predicate.includes('o.id::text') &&
        predicate.includes(`o."paymentMethod" = 'card'`) &&
        predicate.includes(`o.status = 'PENDING'`);
      rows = rows.filter(
        (r) =>
          !r.expired ||
          (protectsPendingCard &&
            r.paymentMethod === 'card' &&
            r.status === 'PENDING'),
      );
      return { affected: 0 };
    });
    sum.select.mockReturnValue(sum);
    sum.where.mockReturnValue(sum);
    sum.getRawOne.mockImplementation(async () => ({
      totalReserved: String(rows.reduce((s, r) => s + r.quantity, 0)),
    }));
    manager.createQueryBuilder.mockImplementation((entity?: any) =>
      entity === ProductReservation ? sum : cleanup,
    );
    manager.findOne.mockResolvedValue(product);
    manager.save.mockImplementation(async (p) => p);
    service = new ProductService(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
  });
  it('LC-12 cleanup excludes pending card order reservations in SQL', async () => {
    await service.validateStockAndHandle('p-a', 1, manager as any, true);
    expect(cleanup.from).toHaveBeenCalledWith(ProductReservation);
    expect(predicate).toMatch(/expires_at\s*<=\s*NOW\(\)\s+AND NOT EXISTS/i);
    expect(predicate).toContain('o.id::text = product_reservations.session_id');
    expect(predicate).toContain(`o."paymentMethod" = 'card'`);
    expect(predicate).toContain(`o.status = 'PENDING'`);
  });
  it('LC-13 expired unresolved card hold remains counted in available stock', async () => {
    rows = [
      { quantity: 9, expired: true, paymentMethod: 'card', status: 'PENDING' },
    ];
    await expect(
      service.validateStockAndHandle('p-a', 2, manager as any, true),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(rows).toHaveLength(1);
    expect(manager.save).not.toHaveBeenCalled();
  });
  it('LC-14 ordinary expired orphan and cancelled holds remain eligible for cleanup', async () => {
    rows = [
      { quantity: 2, expired: true },
      {
        quantity: 2,
        expired: true,
        paymentMethod: 'card',
        status: 'CANCELLED',
      },
      { quantity: 2, expired: false, paymentMethod: 'card', status: 'PENDING' },
    ];
    await service.validateStockAndHandle('p-a', 8, manager as any, true);
    expect(rows).toHaveLength(1);
    expect(product.stock).toBe(2);
  });
});
