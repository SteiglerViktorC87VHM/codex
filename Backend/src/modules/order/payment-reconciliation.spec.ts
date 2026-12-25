import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Or, IsNull, Equal } from 'typeorm';
import { OrderService } from './order.service';
import { OrderController } from './order.controller';
import { Order } from './entities/order.entity';
import { Product } from '../product/entities/product.entity';
import { ProductReservation } from '../product/entities/product-reservation.entity';
import { PaymentFactory } from '../payment/payment.factory';
import { StripeProvider } from '../payment/providers/stripe.provider';
import { WebhookEventService } from '../webhook-event/webhook-event.service';

// All IDs, responses and repositories are synthetic. No external network or DB.
describe('Stripe reconciliation for a known order (mock persistence)', () => {
  const id = 'order-a',
    storeId = 'store-a',
    intentId = 'pi_synthetic';
  const owner = { userId: 'owner-a', role: 'store_owner' };
  const admin = { userId: 'admin-a', role: 'admin' };
  const buyer = { userId: 'buyer-a', role: 'user' };
  const remote = (overrides: any = {}) => ({
    id: intentId,
    status: 'requires_payment_method',
    amount: 400000,
    amountReceived: 0,
    currency: 'huf',
    orderId: id,
    sessionId: id,
    ...overrides,
  });
  let row: any,
    reservations: any[],
    service: OrderService,
    controller: OrderController;
  const orders = { findOne: jest.fn(), update: jest.fn() };
  const manager = {
    query: jest.fn(),
    findOne: jest.fn(),
    find: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const db = { transaction: jest.fn() };
  const stock = { validateStockAndHandle: jest.fn() };
  const plugins = { findAllByStore: jest.fn() };
  const team = { validateStoreAccess: jest.fn() };
  const audit = { record: jest.fn() };
  const notify = { sendToUser: jest.fn() };
  const provider = {
    createPaymentIntent: jest.fn(),
    retrievePaymentIntent: jest.fn(),
    cancelPaymentIntent: jest.fn(),
    mapWebhookEvent: jest.fn(),
  };
  const reconcile = (actor: any = owner) =>
    (service as any).reconcilePayment(id, actor);
  const pay = () => service.createPaymentIntent(1, id, storeId, [], '', buyer);
  const noRelease = () => {
    expect(manager.delete).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
    expect(reservations).toHaveLength(1);
  };
  beforeEach(() => {
    jest.resetAllMocks();
    row = {
      id,
      store_id: storeId,
      store: { id: storeId },
      user_id: buyer.userId,
      paymentMethod: 'card',
      status: 'PENDING',
      total: 4000,
      stripePaymentIntentId: intentId,
      paymentAttemptExpiresAt: new Date(Date.now() - 1000),
      items: [{ product_id: 'p-a', quantity: 2, unit_price: 2000 }],
    };
    reservations = [
      {
        session_id: id,
        product: { id: 'p-a', storeId },
        quantity: 2,
        expires_at: new Date(Date.now() + 600000),
      },
    ];
    orders.findOne.mockImplementation(async () => ({ ...row }));
    orders.update.mockImplementation(async (_where, patch) => {
      Object.assign(row, patch);
      return { affected: 1 };
    });
    manager.findOne.mockImplementation(async (entity) =>
      entity === Order ? { ...row } : { id: 'p-a', storeId, stock: 10 },
    );
    manager.find.mockImplementation(async () => reservations.slice());
    manager.delete.mockImplementation(async () => {
      reservations = [];
      return { affected: 1 };
    });
    manager.update.mockImplementation(async (_entity, _id, patch) => {
      Object.assign(row, patch);
      return { affected: 1 };
    });
    db.transaction.mockImplementation(async (cb) => {
      const snapshot = { ...row },
        old = reservations.slice();
      try {
        return await cb(manager);
      } catch (error) {
        row = snapshot;
        reservations = old;
        throw error;
      }
    });
    team.validateStoreAccess.mockImplementation(async (_store, actor) => {
      if (actor.userId !== owner.userId) throw new ForbiddenException();
    });
    plugins.findAllByStore.mockResolvedValue([
      {
        enabled: true,
        plugin: { category: 'payment', identifier: 'stripe-payment' },
        config: { destinationAccountId: 'test-account' },
      },
    ]);
    provider.createPaymentIntent.mockResolvedValue({
      clientSecret: 'synthetic-secret',
      paymentIntentId: intentId,
    });
    provider.retrievePaymentIntent.mockResolvedValue(remote());
    provider.cancelPaymentIntent.mockResolvedValue(
      remote({ status: 'canceled' }),
    );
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
      team as any,
      notify as any,
      {} as any,
      audit as any,
    );
    controller = new OrderController(service);
  });
  afterEach(() => jest.restoreAllMocks());
  function activePayment() {
    row.paymentAttemptExpiresAt = new Date(Date.now() + 60000);
  }
  it('binds a second local adapter, refuses switching and reconciles without an installed plugin lookup', async () => {
    jest.restoreAllMocks();
    const key = 'fixture-payment';
    PaymentFactory.register(key, {
      create: () => provider,
      validIntent: (v) => /^fixture_[0-9]+$/.test(v),
      evidence: () => undefined,
    });
    expect(() =>
      PaymentFactory.register(key, {
        create: () => provider,
        validIntent: () => true,
        evidence: () => undefined,
      }),
    ).toThrow();
    activePayment();
    row.paymentProviderKey = key;
    row.stripePaymentIntentId = null;
    plugins.findAllByStore.mockResolvedValue([
      {
        enabled: true,
        plugin: { category: 'payment', identifier: key },
        config: {},
      },
    ]);
    provider.createPaymentIntent.mockResolvedValue({
      paymentIntentId: 'fixture_1',
      clientSecret: 'fixture-token',
    });
    await expect(pay()).resolves.toEqual({ clientSecret: 'fixture-token' });
    await expect(pay()).resolves.toEqual({ clientSecret: 'fixture-token' });
    expect(row.stripePaymentIntentId).toBe('fixture_1');
    plugins.findAllByStore.mockResolvedValue([
      {
        enabled: true,
        plugin: { category: 'payment', identifier: 'stripe-payment' },
        config: {},
      },
    ]);
    jest.spyOn(PaymentFactory, 'getProvider').mockReturnValueOnce(provider);
    await expect(pay()).rejects.toBeInstanceOf(ConflictException);
    expect(provider.createPaymentIntent).toHaveBeenCalledTimes(2);
    row.paymentAttemptExpiresAt = new Date(Date.now() - 1000);
    provider.retrievePaymentIntent.mockRejectedValueOnce(new Error('timeout'));
    await expect(reconcile()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(reservations).toHaveLength(1);
    provider.retrievePaymentIntent.mockResolvedValue(
      remote({ id: 'fixture_1', status: 'canceled' }),
    );
    await expect(reconcile()).resolves.toEqual({
      orderId: id,
      state: 'CANCELLED',
    });
    expect(reservations).toHaveLength(0);
  });
  it('PR-01 persists provider ID conditionally and exposes only client secret', async () => {
    activePayment();
    row.stripePaymentIntentId = null;
    await expect(pay()).resolves.toEqual({ clientSecret: 'synthetic-secret' });
    expect(orders.update).toHaveBeenCalledWith(
      {
        id,
        store_id: storeId,
        user_id: buyer.userId,
        total: 4000,
        paymentMethod: 'card',
        status: 'PENDING',
        stripePaymentIntentId: Or(IsNull(), Equal(intentId)),
      },
      { stripePaymentIntentId: intentId },
    );
    expect(orders.update.mock.invocationCallOrder[0]).toBeGreaterThan(
      provider.createPaymentIntent.mock.invocationCallOrder[0],
    );
  });
  it('PR-02 refuses client secret if intent binding could not be written', async () => {
    activePayment();
    orders.update.mockResolvedValue({ affected: 0 });
    await expect(pay()).rejects.toBeInstanceOf(ConflictException);
    expect(reservations).toHaveLength(1);
  });
  it('PR-03 missing provider ID fails closed before exposing client secret', async () => {
    activePayment();
    provider.createPaymentIntent.mockResolvedValue({
      clientSecret: 'synthetic-secret',
    });
    await expect(pay()).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(orders.update).not.toHaveBeenCalled();
    expect(reservations).toHaveLength(1);
  });
  it('PR-04 ID write error retains the reservation and fails request', async () => {
    activePayment();
    orders.update.mockRejectedValueOnce(new Error('synthetic write failure'));
    await expect(pay()).rejects.toThrow('synthetic write failure');
    expect(reservations).toHaveLength(1);
  });
  it('PR-05 active attempt is not cancelled', async () => {
    activePayment();
    await expect(reconcile()).resolves.toEqual({
      orderId: id,
      state: 'ACTIVE',
    });
    expect(provider.cancelPaymentIntent).not.toHaveBeenCalled();
    noRelease();
  });
  it('PR-06 expired unpaid intent is cancelled before local release, once on replay', async () => {
    await expect(reconcile()).resolves.toEqual({
      orderId: id,
      state: 'CANCELLED',
    });
    expect(provider.retrievePaymentIntent).toHaveBeenCalledWith(intentId);
    expect(provider.cancelPaymentIntent).toHaveBeenCalledWith(intentId);
    expect(manager.findOne).toHaveBeenCalledWith(Order, {
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    expect(manager.delete).toHaveBeenCalledWith(ProductReservation, {
      session_id: id,
    });
    expect(manager.update).toHaveBeenCalledWith(Order, id, {
      status: 'CANCELLED',
    });
    expect(
      provider.cancelPaymentIntent.mock.invocationCallOrder[0],
    ).toBeLessThan(manager.delete.mock.invocationCallOrder[0]);
    expect(row.status).toBe('CANCELLED');
    expect(reservations).toHaveLength(0);
    await expect(reconcile()).resolves.toEqual({
      orderId: id,
      state: 'CANCELLED',
    });
    expect(provider.cancelPaymentIntent).toHaveBeenCalledTimes(1);
    expect(manager.delete).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(notify.sendToUser).toHaveBeenCalledTimes(1);
  });
  it('PR-07 already canceled remote intent reconciles without new cancel call', async () => {
    provider.retrievePaymentIntent.mockResolvedValue(
      remote({ status: 'canceled' }),
    );
    await reconcile();
    expect(row.status).toBe('CANCELLED');
    expect(provider.cancelPaymentIntent).not.toHaveBeenCalled();
    expect(reservations).toHaveLength(0);
  });
  it.each(['processing', 'requires_capture', 'unknown'])(
    'PR-08 unresolved status %s retains stock',
    async (status) => {
      provider.retrievePaymentIntent.mockResolvedValue(remote({ status }));
      await expect(reconcile()).resolves.toEqual({
        orderId: id,
        state: 'RECONCILIATION_REQUIRED',
      });
      expect(provider.cancelPaymentIntent).not.toHaveBeenCalled();
      noRelease();
    },
  );
  it('PR-09 succeeded intent waits for verified webhook, never cancels', async () => {
    provider.retrievePaymentIntent.mockResolvedValue(
      remote({ status: 'succeeded', amountReceived: 400000 }),
    );
    await expect(reconcile()).resolves.toEqual({
      orderId: id,
      state: 'SUCCEEDED_AWAITING_WEBHOOK',
    });
    expect(provider.cancelPaymentIntent).not.toHaveBeenCalled();
    noRelease();
  });
  it.each([
    { id: 'pi_other' },
    { orderId: 'other' },
    { sessionId: 'other' },
    { amount: 1 },
    { currency: 'eur' },
    { amountReceived: -1 },
    { status: undefined },
    { status: '' },
  ])(
    'PR-10 mismatching remote data %p rejects before cancellation',
    async (patch) => {
      provider.retrievePaymentIntent.mockResolvedValue(remote(patch));
      await expect(reconcile()).rejects.toBeInstanceOf(ConflictException);
      expect(provider.cancelPaymentIntent).not.toHaveBeenCalled();
      noRelease();
    },
  );
  it('PR-11 unknown legacy intent cannot release stock or create an intent', async () => {
    row.stripePaymentIntentId = null;
    await expect(reconcile()).rejects.toBeInstanceOf(ConflictException);
    expect(provider.retrievePaymentIntent).not.toHaveBeenCalled();
    expect(provider.createPaymentIntent).not.toHaveBeenCalled();
    noRelease();
  });
  it('PR-12 foreign actor is refused before external call', async () => {
    await expect(
      reconcile({ userId: 'foreign', role: 'store_owner' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(provider.retrievePaymentIntent).not.toHaveBeenCalled();
    noRelease();
  });
  it('PR-13 network error retrieving intent does not release', async () => {
    provider.retrievePaymentIntent.mockRejectedValueOnce(new Error('network'));
    await expect(reconcile()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(provider.cancelPaymentIntent).not.toHaveBeenCalled();
    noRelease();
  });
  it('PR-14 uncertain cancellation keeps stock, retry of confirmed canceled state releases it', async () => {
    provider.cancelPaymentIntent.mockRejectedValueOnce(new Error('network'));
    await expect(reconcile()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    noRelease();
    provider.retrievePaymentIntent.mockResolvedValue(
      remote({ status: 'canceled' }),
    );
    await reconcile();
    expect(row.status).toBe('CANCELLED');
    expect(reservations).toHaveLength(0);
  });
  it('PR-15 foreign cancel response cannot release local stock', async () => {
    provider.cancelPaymentIntent.mockResolvedValue(
      remote({ id: 'pi_other', status: 'canceled' }),
    );
    await expect(reconcile()).rejects.toBeInstanceOf(ConflictException);
    noRelease();
  });
  it('PR-16 nonterminal cancel response cannot release local stock', async () => {
    provider.cancelPaymentIntent.mockResolvedValue(
      remote({ status: 'processing' }),
    );
    await expect(reconcile()).rejects.toBeInstanceOf(ConflictException);
    noRelease();
  });
  it('PR-17 canceled intent with captured money cannot release stock', async () => {
    provider.retrievePaymentIntent.mockResolvedValue(
      remote({ status: 'canceled', amountReceived: 100 }),
    );
    await expect(reconcile()).rejects.toBeInstanceOf(ConflictException);
    noRelease();
  });
  it('PR-18 local update failure rolls back release; canceled intent can reconcile again', async () => {
    manager.update.mockRejectedValueOnce(new Error('synthetic write error'));
    await expect(reconcile()).rejects.toThrow('synthetic write error');
    expect(reservations).toHaveLength(1);
    expect(row.status).toBe('PENDING');
    expect(audit.record).not.toHaveBeenCalled();
    provider.retrievePaymentIntent.mockResolvedValue(
      remote({ status: 'canceled' }),
    );
    await reconcile();
    expect(row.status).toBe('CANCELLED');
    expect(reservations).toHaveLength(0);
  });
  it('PR-19 changed intent or ownership under lock refuses release', async () => {
    manager.findOne.mockResolvedValue({
      ...row,
      stripePaymentIntentId: 'pi_other',
    });
    await expect(reconcile()).rejects.toBeInstanceOf(ConflictException);
    noRelease();
  });
  it('PR-20 processed local order needs no provider call', async () => {
    row.status = 'PROCESSING';
    await expect(reconcile()).resolves.toEqual({
      orderId: id,
      state: 'ALREADY_PROCESSED',
    });
    expect(provider.retrievePaymentIntent).not.toHaveBeenCalled();
    noRelease();
  });
  it('PR-21 cash order cannot be reconciled', async () => {
    row.paymentMethod = 'cash';
    await expect(reconcile()).rejects.toBeInstanceOf(BadRequestException);
    expect(provider.retrievePaymentIntent).not.toHaveBeenCalled();
    noRelease();
  });
  it('PR-22 admin can reconcile known expired card payment', async () => {
    await expect(reconcile(admin)).resolves.toEqual({
      orderId: id,
      state: 'CANCELLED',
    });
    expect(team.validateStoreAccess).not.toHaveBeenCalled();
  });
  it('PR-23 controller forwards verified actor, not a client-supplied intent ID', async () => {
    expect(typeof (service as any).reconcilePayment).toBe('function');
    const spy = jest
      .spyOn(service as any, 'reconcilePayment')
      .mockResolvedValue({ orderId: id, state: 'ACTIVE' });
    await expect(
      (controller as any).reconcilePayment(id, {
        user: owner,
        body: { intentId: 'pi_foreign' },
      }),
    ).resolves.toEqual({ orderId: id, state: 'ACTIVE' });
    expect(spy).toHaveBeenCalledWith(id, owner);
  });
});

describe('Stripe reconciliation adapter (mock SDK)', () => {
  const orderId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const raw = {
    object: 'payment_intent',
    id: 'pi_synthetic',
    status: 'requires_payment_method',
    amount: 400000,
    amount_received: 0,
    currency: 'huf',
    metadata: { order_id: orderId, session_id: orderId },
    transfer_data: { destination: 'acct_synthetic' },
    client_secret: 'pi_synthetic_secret_fixture',
  };
  const state = {
    id: raw.id,
    status: raw.status,
    amount: raw.amount,
    amountReceived: 0,
    currency: 'huf',
    orderId: orderId,
    sessionId: orderId,
  };
  const create = jest.fn(),
    retrieve = jest.fn(),
    cancel = jest.fn();
  let adapter: StripeProvider;
  beforeEach(() => {
    jest.resetAllMocks();
    create.mockResolvedValue(raw);
    retrieve.mockResolvedValue(raw);
    cancel.mockResolvedValue({ ...raw, status: 'canceled' });
    adapter = Object.create(StripeProvider.prototype);
    (adapter as any).stripe = { paymentIntents: { create, retrieve, cancel } };
  });
  it('PR-24 adapter returns the provider ID on creation', async () => {
    await expect(
      adapter.createPaymentIntent(orderId, 4000, 'huf', {
        destinationAccountId: 'acct_synthetic',
      }),
    ).resolves.toEqual({
      clientSecret: 'pi_synthetic_secret_fixture',
      paymentIntentId: raw.id,
    });
  });
  it('PR-25 retrieve maps only relevant state without client secret', async () => {
    await expect(
      (adapter as any).retrievePaymentIntent(raw.id),
    ).resolves.toEqual(state);
    expect(retrieve).toHaveBeenCalledWith(raw.id);
  });
  it('PR-26 cancellation uses stable idempotency key and maps result', async () => {
    await expect((adapter as any).cancelPaymentIntent(raw.id)).resolves.toEqual(
      { ...state, status: 'canceled' },
    );
    expect(cancel).toHaveBeenCalledWith(
      raw.id,
      {},
      { idempotencyKey: 'order-cancel:v1:pi_synthetic' },
    );
  });
});

describe('Known PaymentIntent webhook binding (mock persistence)', () => {
  const hooks = { create: jest.fn(), save: jest.fn() },
    orders = { update: jest.fn() };
  const manager = {
    findOne: jest.fn(),
    find: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    save: jest.fn(),
    remove: jest.fn(),
  };
  const products = { manager: { transaction: jest.fn() } },
    invoice = { processInvoicingForOrder: jest.fn() },
    notify = {
      sendToStores: jest.fn(),
      sendToUser: jest.fn(),
      sendStoreAlert: jest.fn(),
    };
  const provider = {
    createPaymentIntent: jest.fn(),
    mapWebhookEvent: jest.fn(),
  };
  let service: WebhookEventService, order: any, product: any;
  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(PaymentFactory, 'getProvider').mockReturnValue(provider);
    order = {
      id: 'order-a',
      store_id: 'store-a',
      user_id: 'buyer-a',
      paymentMethod: 'card',
      status: 'PENDING',
      total: 4000,
      stripePaymentIntentId: 'pi_correct',
      items: [{ product_id: 'p-a', quantity: 2 }],
    };
    product = { id: 'p-a', storeId: 'store-a', stock: 10, name: 'Test' };
    hooks.create.mockImplementation((v) => v);
    hooks.save.mockImplementation(async (v) => v);
    manager.findOne.mockImplementation(async (entity) =>
      entity === Order ? order : product,
    );
    manager.find.mockResolvedValue([
      { session_id: order.id, product, quantity: 2 },
    ]);
    manager.update.mockImplementation(async (_entity, _id, patch) => {
      Object.assign(order, patch);
      return { affected: 1 };
    });
    products.manager.transaction.mockImplementation(async (cb) => cb(manager));
    invoice.processInvoicingForOrder.mockResolvedValue(null);
    service = new WebhookEventService(
      hooks as any,
      orders as any,
      {} as any,
      products as any,
      invoice as any,
      notify as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  const event = (
    status: 'SUCCEEDED' | 'CANCELLED',
    intentId: string,
    overrides: any = {},
  ) => {
    const raw = {
      type:
        status === 'SUCCEEDED'
          ? 'payment_intent.succeeded'
          : 'payment_intent.canceled',
      data: {
        object: {
          id: intentId,
          object: 'payment_intent',
          currency: 'huf',
          amount: 400000,
          status: status === 'SUCCEEDED' ? 'succeeded' : 'canceled',
          amount_received: status === 'SUCCEEDED' ? 400000 : 0,
          metadata: { order_id: order.id, session_id: order.id },
          ...overrides,
        },
      },
    };
    provider.mapWebhookEvent.mockReturnValue({
      provider: 'STRIPE',
      orderId: order.id,
      sessionId: order.id,
      status,
      rawPayload: raw,
    });
    return service.processPaymentWebhook('stripe', raw);
  };
  it.each(['SUCCEEDED', 'CANCELLED'] as const)(
    'PR-27 wrong intent cannot perform terminal %s transition',
    async (status) => {
      await expect(event(status, 'pi_wrong')).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(order.status).toBe('PENDING');
      expect(product.stock).toBe(10);
      expect(manager.delete).not.toHaveBeenCalled();
      expect(manager.update).not.toHaveBeenCalled();
    },
  );
  it('requires provider, order and amount binding on a second adapter before applying a payment once', async () => {
    jest.restoreAllMocks();
    order.paymentProviderKey = 'local-payment';
    order.stripePaymentIntentId = 'local_1';
    const state = {
      id: 'local_1',
      orderId: order.id,
      sessionId: order.id,
      currency: 'huf',
      amount: 400000,
      amountReceived: 1,
      status: 'succeeded',
    };
    PaymentFactory.register('local-payment', {
      create: () => provider,
      validIntent: (v) => /^local_[0-9]+$/.test(v),
      evidence: () => state,
    });
    provider.mapWebhookEvent.mockReturnValue({
      status: 'SUCCEEDED',
      orderId: order.id,
      sessionId: order.id,
      rawPayload: {},
    });
    const apply = () =>
      service.processPaymentWebhook('local', { type: 'paid' });
    await expect(apply()).rejects.toBeInstanceOf(BadRequestException);
    expect(product.stock).toBe(10);
    state.amountReceived = 400000;
    state.orderId = 'other';
    await expect(apply()).rejects.toBeInstanceOf(ConflictException);
    state.orderId = order.id;
    await apply();
    await apply();
    expect(product.stock).toBe(8);
    expect(order.status).toBe('PROCESSING');
    expect(invoice.processInvoicingForOrder).toHaveBeenCalledTimes(1);
  });
  it('blocks a cross-provider event even for a matching external id', async () => {
    order.paymentProviderKey = 'other-payment';
    await expect(event('SUCCEEDED', 'pi_correct')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(product.stock).toBe(10);
  });
  it('PR-28 correct intent still settles payment', async () => {
    await event('SUCCEEDED', 'pi_correct');
    expect(order.status).toBe('PROCESSING');
    expect(product.stock).toBe(8);
  });
  it.each([
    { amount_received: 100 },
    { status: 'processing' },
    { amount: 1 },
    { currency: 'eur' },
  ])(
    'PR-30 inconsistent cancellation event %p cannot release stock',
    async (overrides) => {
      await expect(
        event('CANCELLED', 'pi_correct', overrides),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(order.status).toBe('PENDING');
      expect(manager.delete).not.toHaveBeenCalled();
      expect(manager.update).not.toHaveBeenCalled();
    },
  );
  it('PR-29 correct intent cancellation still releases stock', async () => {
    await event('CANCELLED', 'pi_correct');
    expect(order.status).toBe('CANCELLED');
    expect(manager.delete).toHaveBeenCalledWith(ProductReservation, {
      session_id: order.id,
    });
  });
});
