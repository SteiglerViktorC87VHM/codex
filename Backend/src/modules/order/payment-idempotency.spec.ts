import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { OrderService } from './order.service';
import { Order } from './entities/order.entity';
import { Product } from '../product/entities/product.entity';
import { ProductReservation } from '../product/entities/product-reservation.entity';
import { PaymentFactory } from '../payment/payment.factory';
import { StripeProvider } from '../payment/providers/stripe.provider';

// Persistence/transaction simulation only; no network, Stripe account, or real DB.
describe('Payment idempotency for an existing order (mock persistence)', () => {
  const orderId = 'order-a',
    storeId = 'store-a';
  const buyer = { userId: 'buyer-a', role: 'user' };
  const config = { destinationAccountId: 'synthetic-destination' };
  let row: any, reservations: any[], service: OrderService;
  let tail: Promise<unknown>;
  const orders = { findOne: jest.fn(), update: jest.fn() };
  const manager = { findOne: jest.fn(), find: jest.fn(), update: jest.fn() };
  const db = { transaction: jest.fn() };
  const stock = { validateStockAndHandle: jest.fn() };
  const plugins = { findAllByStore: jest.fn() };
  const provider = {
    createPaymentIntent: jest.fn(),
    mapWebhookEvent: jest.fn(),
  };
  const product = (id: string, store = storeId) => ({
    id,
    storeId: store,
    stock: 20,
  });
  const reservation = (
    id = 'p-a',
    quantity = 2,
    expiry = Date.now() + 600000,
  ) => ({
    session_id: orderId,
    product: product(id),
    quantity,
    expires_at: new Date(expiry),
  });
  const mark = (expiry = Date.now() + 600000) => {
    row.paymentAttemptExpiresAt = new Date(expiry);
  };
  const pay = (actor: any = buyer) =>
    service.createPaymentIntent(
      1,
      orderId,
      'untrusted-store',
      [],
      'untrusted-session',
      actor,
    );
  const noNewPayment = () => {
    expect(stock.validateStockAndHandle).not.toHaveBeenCalled();
    expect(provider.createPaymentIntent).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
  };
  beforeEach(() => {
    jest.resetAllMocks();
    orders.update.mockResolvedValue({ affected: 1 });
    row = {
      id: orderId,
      store_id: storeId,
      user_id: buyer.userId,
      status: 'PENDING',
      paymentMethod: 'card',
      total: 4000,
      items: [{ product_id: 'p-a', quantity: 2, unit_price: 2000 }],
    };
    reservations = [];
    tail = Promise.resolve();
    orders.findOne.mockImplementation(async () => ({ ...row }));
    manager.findOne.mockImplementation(async (entity, options) =>
      entity === Order ? { ...row } : product(options.where.id),
    );
    manager.find.mockImplementation(async () => [...reservations]);
    manager.update.mockImplementation(async (entity, id, patch) => {
      if (entity === Order && id === orderId) Object.assign(row, patch);
      return { affected: 1 };
    });
    stock.validateStockAndHandle.mockImplementation(
      async (id, qty, _manager, cash, session) => {
        if (!cash && session === orderId)
          reservations.push(reservation(id, qty));
      },
    );
    // Deterministic simulation of serial transactions and rollback, NOT a PostgreSQL lock test.
    db.transaction.mockImplementation((callback) => {
      const run = tail.then(async () => {
        const before = { ...row },
          beforeReservations = [...reservations];
        try {
          return await callback(manager);
        } catch (err) {
          row = before;
          reservations = beforeReservations;
          throw err;
        }
      });
      tail = run.catch(() => undefined);
      return run;
    });
    plugins.findAllByStore.mockResolvedValue([
      {
        enabled: true,
        plugin: { category: 'payment', identifier: 'stripe-payment' },
        config,
      },
    ]);
    provider.createPaymentIntent.mockResolvedValue({
      clientSecret: 'synthetic-client-secret',
      paymentIntentId: 'pi_synthetic',
    });
    jest.spyOn(PaymentFactory, 'getProvider').mockReturnValue(provider);
    service = new OrderService(
      orders as any,
      {} as any,
      {} as any,
      plugins as any,
      {} as any,
      {} as any,
      db as any,
      stock as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());

  it('PI-01 first payment still returns provider response and uses stored data', async () => {
    await expect(pay()).resolves.toEqual({
      clientSecret: 'synthetic-client-secret',
    });
    expect(provider.createPaymentIntent).toHaveBeenCalledWith(
      orderId,
      4000,
      'huf',
      config,
    );
    expect(stock.validateStockAndHandle).toHaveBeenCalledWith(
      'p-a',
      2,
      manager,
      false,
      orderId,
    );
  });
  it('PI-02 locks actual order row before reservation and persists its deadline', async () => {
    await pay();
    expect(manager.findOne).toHaveBeenCalledWith(Order, {
      where: { id: orderId },
      lock: { mode: 'pessimistic_write' },
    });
    expect(manager.update).toHaveBeenCalledWith(Order, orderId, {
      paymentAttemptExpiresAt: expect.any(Date),
      paymentProviderKey: 'stripe-payment',
    });
    expect(row.paymentAttemptExpiresAt.getTime()).toBe(
      reservations[0].expires_at.getTime(),
    );
    expect(manager.update.mock.invocationCallOrder[0]).toBeLessThan(
      provider.createPaymentIntent.mock.invocationCallOrder[0],
    );
  });
  it('PI-03 repeat request reuses reservation without extending deadline', async () => {
    await pay();
    const expiry = row.paymentAttemptExpiresAt;
    await pay();
    expect(stock.validateStockAndHandle).toHaveBeenCalledTimes(1);
    expect(reservations).toHaveLength(1);
    expect(manager.update).toHaveBeenCalledTimes(1);
    expect(row.paymentAttemptExpiresAt).toEqual(expiry);
    expect(provider.createPaymentIntent).toHaveBeenCalledTimes(2);
  });
  it('PI-04 two simultaneous requests reserve only once in serialized mock transactions', async () => {
    await Promise.all([pay(), pay()]);
    expect(stock.validateStockAndHandle).toHaveBeenCalledTimes(1);
    expect(reservations).toHaveLength(1);
    expect(manager.update).toHaveBeenCalledTimes(1);
  });
  it('PI-05 network error preserves committed reservation and retry does not reserve twice', async () => {
    provider.createPaymentIntent.mockRejectedValueOnce(
      new Error('synthetic connection failure'),
    );
    await expect(pay()).rejects.toThrow('synthetic connection failure');
    expect(reservations).toHaveLength(1);
    await expect(pay()).resolves.toEqual({
      clientSecret: 'synthetic-client-secret',
    });
    expect(stock.validateStockAndHandle).toHaveBeenCalledTimes(1);
    expect(manager.update).toHaveBeenCalledTimes(1);
  });
  it('PI-06 expired persisted attempt is refused even when reservations have been cleaned up', async () => {
    mark(Date.now() - 1000);
    await expect(pay()).rejects.toBeInstanceOf(ConflictException);
    noNewPayment();
  });
  it('PI-07 expired reservation with a still active attempt is refused', async () => {
    mark();
    reservations.push(reservation('p-a', 2, Date.now() - 1000));
    await expect(pay()).rejects.toBeInstanceOf(ConflictException);
    noNewPayment();
  });
  it('PI-08 active attempt with missing reservation is refused', async () => {
    mark();
    await expect(pay()).rejects.toBeInstanceOf(ConflictException);
    noNewPayment();
  });
  it.each([1, 3])(
    'PI-09 refuses reservation quantity mismatch (%s)',
    async (quantity) => {
      mark();
      reservations.push(reservation('p-a', quantity));
      await expect(pay()).rejects.toBeInstanceOf(ConflictException);
      noNewPayment();
    },
  );
  it('PI-10 refuses foreign tenant reservation', async () => {
    mark();
    reservations.push({ ...reservation(), product: product('p-a', 'foreign') });
    await expect(pay()).rejects.toBeInstanceOf(ConflictException);
    noNewPayment();
  });
  it('PI-11 refuses extra unrelated product reservation', async () => {
    mark();
    reservations.push(reservation(), reservation('p-extra', 1));
    await expect(pay()).rejects.toBeInstanceOf(ConflictException);
    noNewPayment();
  });
  it('PI-12 legacy reservation without attempt marker requires reconciliation', async () => {
    reservations.push(reservation());
    await expect(pay()).rejects.toBeInstanceOf(ConflictException);
    noNewPayment();
  });
  it('PI-13 order status changed between initial read and transaction is refused', async () => {
    manager.findOne.mockImplementation(async (entity, options) =>
      entity === Order
        ? { ...row, status: 'PROCESSING' }
        : product(options.where.id),
    );
    await expect(pay()).rejects.toBeInstanceOf(ConflictException);
    noNewPayment();
  });
  it('PI-14 order ownership changed between initial read and transaction is refused', async () => {
    manager.findOne.mockImplementation(async (entity, options) =>
      entity === Order
        ? { ...row, user_id: 'other' }
        : product(options.where.id),
    );
    await expect(pay()).rejects.toBeInstanceOf(ConflictException);
    noNewPayment();
  });
  it('PI-15 repeated product lines are aggregated before reservation', async () => {
    row.items.push({ product_id: 'p-a', quantity: 1, unit_price: 2000 });
    await pay();
    expect(stock.validateStockAndHandle).toHaveBeenCalledTimes(1);
    expect(stock.validateStockAndHandle).toHaveBeenCalledWith(
      'p-a',
      3,
      manager,
      false,
      orderId,
    );
  });
  it('PI-16 failed reservation does not call payment provider or commit attempt', async () => {
    stock.validateStockAndHandle.mockRejectedValueOnce(
      new BadRequestException('stock'),
    );
    await expect(pay()).rejects.toBeInstanceOf(BadRequestException);
    expect(reservations).toHaveLength(0);
    expect(manager.update).not.toHaveBeenCalled();
    expect(provider.createPaymentIntent).not.toHaveBeenCalled();
  });
  it('PI-17 reservation lifetime cannot extend payment retries beyond 20 minutes', async () => {
    stock.validateStockAndHandle.mockImplementation(async (id, qty) => {
      reservations.push(reservation(id, qty, Date.now() + 3600000));
    });
    const before = Date.now();
    await pay();
    expect(row.paymentAttemptExpiresAt.getTime()).toBeGreaterThanOrEqual(
      before + 1200000,
    );
    expect(row.paymentAttemptExpiresAt.getTime()).toBeLessThanOrEqual(
      Date.now() + 1200000,
    );
  });
  it('PI-18 authorization remains before transaction and provider', async () => {
    await expect(pay({ userId: 'other', role: 'user' })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(db.transaction).not.toHaveBeenCalled();
    noNewPayment();
  });
  it('PI-19 deadline persistence failure rolls back reservations and prevents provider call', async () => {
    manager.update.mockRejectedValueOnce(new Error('synthetic write failure'));
    await expect(pay()).rejects.toThrow('synthetic write failure');
    expect(reservations).toHaveLength(0);
    expect(provider.createPaymentIntent).not.toHaveBeenCalled();
  });
});

describe('Stripe idempotency request options (real adapter, mock SDK)', () => {
  it('PI-20 same order always uses same key and different order uses different key', async () => {
    const firstOrder = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const secondOrder = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const create = jest.fn().mockImplementation(async (params) => ({
      object: 'payment_intent',
      id: 'pi_synthetic',
      client_secret: 'pi_synthetic_secret_fixture',
      status: 'requires_payment_method',
      amount_received: 0,
      amount: params.amount,
      currency: params.currency,
      metadata: params.metadata,
      transfer_data: params.transfer_data,
    }));
    const adapter = Object.create(StripeProvider.prototype) as StripeProvider;
    (adapter as any).stripe = { paymentIntents: { create } };
    const config = { destinationAccountId: 'acct_synthetic' };
    await adapter.createPaymentIntent(firstOrder, 4000, 'huf', config);
    await adapter.createPaymentIntent(firstOrder, 4000, 'huf', config);
    await adapter.createPaymentIntent(secondOrder, 4000, 'huf', config);
    expect(create).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        amount: 400000,
        currency: 'huf',
        metadata: { order_id: firstOrder, session_id: firstOrder },
        transfer_data: { destination: 'acct_synthetic' },
      }),
      { idempotencyKey: `order-payment:v1:${firstOrder}` },
    );
    expect(create.mock.calls[1][1]).toEqual(create.mock.calls[0][1]);
    expect(create.mock.calls[2][1]).toEqual({
      idempotencyKey: `order-payment:v1:${secondOrder}`,
    });
  });
});
