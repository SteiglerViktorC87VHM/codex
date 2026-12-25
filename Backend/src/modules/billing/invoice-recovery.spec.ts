import { Logger, ConflictException } from '@nestjs/common';
import { IsNull } from 'typeorm';
import { InvoiceService } from './invoice.service';
import { BillingoProvider } from './providers/billingo.provider';
import { Order } from '../order/entities/order.entity';
import { OrderService } from '../order/order.service';
import { WebhookEventService } from '../webhook-event/webhook-event.service';
import { PaymentFactory } from '../payment/payment.factory';
import { Product } from '../product/entities/product.entity';

// No provider, database, Redis or mail connection; all fetch calls are stubbed.
const storeId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const orderId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const config = { apiKey: 'synthetic-key', blockId: 1 };
const result = {
  invoiceNumber: 'TEST-1',
  providerDocumentId: '42',
  downloadUrl: 'https://example.invalid/invoice',
};
const customer = {
  name: 'Test',
  email: 'test@example.invalid',
  postCode: '7621',
  city: 'Pécs',
  address: 'Test utca 1.',
};
const fixture = () => ({
  id: orderId,
  store_id: storeId,
  paymentMethod: 'card',
  status: 'PROCESSING',
  invoiceAttemptState: 'READY',
  invoicePaymentMethod: 'online_bankcard',
  invoiceNumber: null,
  customerName: customer.name,
  customerEmail: customer.email,
  shippingZip: customer.postCode,
  city: customer.city,
  address: customer.address,
  items: [
    {
      product_id: 'p-a',
      product_name: 'Test item',
      quantity: 2,
      unit_price: '500.00',
    },
  ],
  total: '1000.00',
});
const active = {
  enabled: true,
  plugin: {
    category: 'invoice',
    identifier: 'billingo-invoice',
    name: 'Billingo',
  },
  config,
};
const response = (data: any, ok = true) =>
  ({ ok, json: async () => data }) as Response;

describe('Durable invoice attempts (real service, mock persistence and provider)', () => {
  let service: InvoiceService,
    row: any,
    inTx: boolean,
    failClaim: boolean,
    failFinish: boolean,
    failAllFinish: boolean,
    failOnce: boolean,
    tail: Promise<void>;
  const provider = { generateInvoice: jest.fn() };
  const factory = { getProvider: jest.fn() };
  const plugins = { findAllByStore: jest.fn() };
  const notify = { sendToStores: jest.fn() };
  const manager = {
    findOne: jest.fn(),
    update: jest.fn(),
    transaction: jest.fn(),
  };
  const orders = { manager, update: jest.fn() };
  const run = (
    scope = storeId,
    data: any = { id: orderId },
    passedCustomer: any = customer,
  ) => service.processInvoicingForOrder(scope, data, passedCustomer);
  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    row = fixture();
    inTx = false;
    failClaim = false;
    failFinish = false;
    failAllFinish = false;
    failOnce = false;
    tail = Promise.resolve();
    provider.generateInvoice.mockResolvedValue(result);
    factory.getProvider.mockReturnValue(provider);
    plugins.findAllByStore.mockResolvedValue([active]);
    notify.sendToStores.mockResolvedValue(undefined);
    manager.findOne.mockImplementation(async () => (row ? { ...row } : null));
    manager.update.mockImplementation(async (_entity, _id, patch) => {
      expect(inTx).toBe(true);
      Object.assign(row, patch);
      return { affected: 1 };
    });
    manager.transaction.mockImplementation(async (cb) => {
      const previous = tail;
      let release!: () => void;
      tail = new Promise<void>((r) => {
        release = r;
      });
      await previous;
      const before = row ? { ...row } : null;
      inTx = true;
      try {
        const value = await cb(manager);
        if (failClaim) throw new Error('synthetic claim commit failure');
        return value;
      } catch (e) {
        row = before;
        throw e;
      } finally {
        inTx = false;
        release();
      }
    });
    orders.update.mockImplementation(async (criteria, patch) => {
      if (failOnce && patch.invoiceAttemptState === 'ISSUED') {
        failOnce = false;
        throw new Error('synthetic transient write failure');
      }
      if (
        failAllFinish ||
        (failFinish && patch.invoiceAttemptState === 'ISSUED')
      )
        throw new Error('synthetic result write failure');
      if (
        !row ||
        criteria.id !== row.id ||
        criteria.store_id !== row.store_id ||
        criteria.invoiceAttemptState !== row.invoiceAttemptState ||
        row.invoiceNumber !== null
      )
        return { affected: 0 };
      Object.assign(row, patch);
      return { affected: 1 };
    });
    service = new (InvoiceService as any)(factory, plugins, notify, orders);
  });
  afterEach(() => jest.restoreAllMocks());
  it('IR-01 claim is locked and committed before external call, then atomically persists reference', async () => {
    provider.generateInvoice.mockImplementation(async () => {
      expect(inTx).toBe(false);
      expect(row.invoiceAttemptState).toBe('IN_FLIGHT');
      return result;
    });
    await run();
    expect(manager.findOne).toHaveBeenNthCalledWith(1, Order, {
      where: { id: orderId },
      lock: { mode: 'pessimistic_write' },
    });
    expect(row).toMatchObject({
      invoiceAttemptState: 'ISSUED',
      invoiceNumber: 'TEST-1',
      invoiceProviderDocumentId: '42',
    });
    expect(orders.update).toHaveBeenCalledWith(
      {
        id: orderId,
        store_id: storeId,
        invoiceAttemptState: 'IN_FLIGHT',
        invoiceNumber: IsNull(),
      },
      expect.objectContaining({
        invoiceAttemptState: 'ISSUED',
        invoiceNumber: 'TEST-1',
        invoiceProviderDocumentId: '42',
      }),
    );
  });
  it('IR-02 concurrent calls and replay can issue only once', async () => {
    await Promise.all([run(), run()]);
    await run();
    expect(provider.generateInvoice).toHaveBeenCalledTimes(1);
    expect(row.invoiceAttemptState).toBe('ISSUED');
  });
  it.each([null, 'IN_FLIGHT', 'RECONCILIATION_REQUIRED', 'ISSUED'])(
    'IR-03 blocked or unknown state %p never dispatches',
    async (state) => {
      row.invoiceAttemptState = state;
      await expect(run()).resolves.toBeNull();
      expect(provider.generateInvoice).not.toHaveBeenCalled();
      expect(manager.update).not.toHaveBeenCalled();
    },
  );
  it('IR-04 existing invoice cannot be reissued even with READY state', async () => {
    row.invoiceNumber = 'EXISTING';
    await run();
    expect(provider.generateInvoice).not.toHaveBeenCalled();
  });
  it('IR-05 wrong store and missing order denied before provider', async () => {
    await run('foreign');
    row = null;
    await run();
    expect(provider.generateInvoice).not.toHaveBeenCalled();
    expect(plugins.findAllByStore).not.toHaveBeenCalled();
  });
  it.each(['PENDING', 'CANCELLED'])(
    'IR-06 card order %s is not eligible',
    async (status) => {
      row.status = status;
      await run();
      expect(provider.generateInvoice).not.toHaveBeenCalled();
    },
  );
  it('IR-07 cash order cannot invoice before delivery', async () => {
    row.paymentMethod = 'cash';
    row.invoicePaymentMethod = 'cash';
    await run();
    expect(provider.generateInvoice).not.toHaveBeenCalled();
  });
  it('IR-08 no active plugin is safely retryable, no provider dispatch', async () => {
    plugins.findAllByStore.mockResolvedValue([]);
    await expect(run()).resolves.toBeNull();
    expect(row.invoiceAttemptState).toBe('RETRYABLE');
    expect(provider.generateInvoice).not.toHaveBeenCalled();
  });
  it('IR-09 multiple active invoice plugins do not choose an arbitrary account', async () => {
    plugins.findAllByStore.mockResolvedValue([active, active]);
    await expect(run()).rejects.toMatchObject({ disposition: 'SAFE_TO_RETRY' });
    expect(row.invoiceAttemptState).toBe('RETRYABLE');
    expect(provider.generateInvoice).not.toHaveBeenCalled();
  });
  it('IR-10 unknown provider failure cannot trigger new issuance', async () => {
    provider.generateInvoice.mockRejectedValue(
      new Error('synthetic network failure'),
    );
    await expect(run()).rejects.toMatchObject({
      disposition: 'RECONCILIATION_REQUIRED',
    });
    expect(row.invoiceAttemptState).toBe('RECONCILIATION_REQUIRED');
    await run();
    expect(provider.generateInvoice).toHaveBeenCalledTimes(1);
  });
  it('IR-11 remote success with local write failure blocks retry', async () => {
    failFinish = true;
    await expect(run()).rejects.toMatchObject({
      disposition: 'RECONCILIATION_REQUIRED',
    });
    expect(row.invoiceAttemptState).toBe('RECONCILIATION_REQUIRED');
    expect(row.invoiceNumber).toBeNull();
    expect(row.invoiceProviderDocumentId).toBe('42');
    await run();
    expect(provider.generateInvoice).toHaveBeenCalledTimes(1);
  });
  it('IR-32 transient result write error retries only local persistence', async () => {
    failOnce = true;
    await run();
    expect(row.invoiceAttemptState).toBe('ISSUED');
    expect(row.invoiceNumber).toBe('TEST-1');
    expect(provider.generateInvoice).toHaveBeenCalledTimes(1);
    expect(orders.update).toHaveBeenCalledTimes(2);
  });
  it('IR-12 unavailable database after remote success leaves durable IN_FLIGHT marker', async () => {
    failAllFinish = true;
    await expect(run()).rejects.toThrow();
    expect(row.invoiceAttemptState).toBe('IN_FLIGHT');
    failAllFinish = false;
    await run();
    expect(provider.generateInvoice).toHaveBeenCalledTimes(1);
  });
  it('IR-13 partial provider result is not treated as successful or safely retryable', async () => {
    provider.generateInvoice.mockResolvedValue({ invoiceNumber: 'TEST-1' });
    await expect(run()).rejects.toMatchObject({
      disposition: 'RECONCILIATION_REQUIRED',
    });
    expect(row.invoiceNumber).toBeNull();
    expect(row.invoiceAttemptState).toBe('RECONCILIATION_REQUIRED');
  });
  it('IR-14 failed claim commit means no external call', async () => {
    failClaim = true;
    await expect(run()).rejects.toThrow('synthetic claim commit failure');
    expect(row.invoiceAttemptState).toBe('READY');
    expect(provider.generateInvoice).not.toHaveBeenCalled();
  });
  it('IR-15 safe partner failure can be explicitly retried after recovery', async () => {
    factory.getProvider.mockReturnValue(new BillingoProvider());
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new Error('synthetic partner network error'))
      .mockResolvedValueOnce(response({ id: 11 }))
      .mockResolvedValueOnce(response({ id: 42, invoice_number: 'TEST-1' }));
    await expect(run()).rejects.toMatchObject({ disposition: 'SAFE_TO_RETRY' });
    expect(row.invoiceAttemptState).toBe('RETRYABLE');
    await run();
    expect(row.invoiceAttemptState).toBe('ISSUED');
    expect(
      fetchMock.mock.calls.filter((c) => String(c[0]).endsWith('/documents')),
    ).toHaveLength(1);
  });
  it('IR-16 provider gets persisted items and customer, never caller-supplied prices or address', async () => {
    await run(
      storeId,
      { id: orderId, total: 1, items: [], paymentMethod: 'cash' },
      { name: 'Forged', postCode: '9999' },
    );
    expect(provider.generateInvoice).toHaveBeenCalledWith(
      expect.objectContaining({
        total: '1000.00',
        items: fixture().items,
        paymentMethod: 'online_bankcard',
      }),
      customer,
      config,
    );
  });
  it('IR-17 raw provider error text is not forwarded to store notifications', async () => {
    provider.generateInvoice.mockRejectedValue(
      new Error('synthetic-private-detail'),
    );
    await expect(run()).rejects.toThrow();
    expect(JSON.stringify(notify.sendToStores.mock.calls)).not.toContain(
      'synthetic-private-detail',
    );
  });
});

describe('Billingo failure boundary and invoice data (mock fetch)', () => {
  let provider: BillingoProvider,
    order: any,
    buyer: any,
    fetchMock: jest.SpyInstance;
  beforeEach(() => {
    provider = new BillingoProvider();
    order = { ...fixture(), paymentMethod: 'online_bankcard' };
    buyer = { ...customer };
    fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(response({ id: 11 }))
      .mockResolvedValueOnce(
        response({
          id: 42,
          invoice_number: 'TEST-1',
          download_url: 'https://example.invalid/invoice',
        }),
      );
  });
  afterEach(() => jest.restoreAllMocks());
  const run = () => provider.generateInvoice(order, buyer, config);
  it('IR-18 persisted item names and prices mapped correctly, returns external document ID', async () => {
    const value = await run();
    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(body.items).toEqual([
      {
        name: 'Test item',
        unit_price: 500,
        unit_price_type: 'gross',
        quantity: 2,
        unit: 'db',
        vat: '27%',
      },
    ]);
    expect(body.settings).toEqual({ order_number: orderId });
    expect(body.paid).toBe(true);
    expect(value).toMatchObject(result);
  });
  it('IR-19 mismatched order total blocks issuing wrong amount', async () => {
    order.total = 900;
    await expect(run()).rejects.toMatchObject({ disposition: 'SAFE_TO_RETRY' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it.each([undefined, '10000', 'abcd'])(
    'IR-20 missing or invalid postcode %p fails before external call',
    async (postCode) => {
      buyer.postCode = postCode;
      await expect(run()).rejects.toMatchObject({
        disposition: 'SAFE_TO_RETRY',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
  it('IR-21 invalid partner result cannot issue invoice', async () => {
    fetchMock
      .mockReset()
      .mockResolvedValueOnce(response({}))
      .mockResolvedValueOnce(response({ id: 42, invoice_number: 'TEST-1' }));
    await expect(run()).rejects.toMatchObject({ disposition: 'SAFE_TO_RETRY' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('IR-22 document timeout is ambiguous, no retry', async () => {
    fetchMock
      .mockReset()
      .mockResolvedValueOnce(response({ id: 11 }))
      .mockRejectedValueOnce(new Error('timeout'));
    await expect(run()).rejects.toMatchObject({
      disposition: 'RECONCILIATION_REQUIRED',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('IR-23 non-success document response is conservatively ambiguous', async () => {
    fetchMock
      .mockReset()
      .mockResolvedValueOnce(response({ id: 11 }))
      .mockResolvedValueOnce(response({ secret: 'synthetic' }, false));
    await expect(run()).rejects.toMatchObject({
      disposition: 'RECONCILIATION_REQUIRED',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('keeps the confirmed document reference when the optional download field is malformed', async () => {
    fetchMock
      .mockReset()
      .mockResolvedValueOnce(response({ id: 11 }))
      .mockResolvedValueOnce(
        response({
          id: 42,
          invoice_number: 'TEST-1',
          download_url: { url: 'bad-shape' },
        }),
      );
    await expect(run()).resolves.toEqual({
      invoiceNumber: 'TEST-1',
      providerDocumentId: '42',
      downloadUrl: undefined,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('IR-24 missing invoice number in successful response is ambiguous', async () => {
    fetchMock
      .mockReset()
      .mockResolvedValueOnce(response({ id: 11 }))
      .mockResolvedValueOnce(response({ id: 42 }));
    await expect(run()).rejects.toMatchObject({
      disposition: 'RECONCILIATION_REQUIRED',
    });
  });
  it('IR-25 bounded fetch calls disable redirects', async () => {
    await run();
    for (const call of fetchMock.mock.calls)
      expect(call[1]).toEqual(
        expect.objectContaining({
          redirect: 'error',
          signal: expect.any(AbortSignal),
        }),
      );
  });
});

describe('Invoice readiness in webhook business transactions (mock persistence)', () => {
  let row: any,
    inTx: boolean,
    service: WebhookEventService,
    failCommit: boolean;
  const webhooks = { create: jest.fn(), save: jest.fn() };
  const manager = {
    findOne: jest.fn(),
    find: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    remove: jest.fn(),
    delete: jest.fn(),
    update: jest.fn(),
    transaction: jest.fn(),
  };
  const orders = { manager, update: jest.fn() };
  const invoices = { processInvoicingForOrder: jest.fn() };
  const notify = {
    sendToUser: jest.fn(),
    sendToStores: jest.fn(),
    sendStoreAlert: jest.fn(),
  };
  const payment = {
    mapWebhookEvent: jest.fn(),
    createPaymentIntent: jest.fn(),
  };
  const product = { id: 'p-a', storeId, stock: 10, name: 'Test item' };
  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(PaymentFactory, 'getProvider').mockReturnValue(payment as any);
    row = {
      ...fixture(),
      invoiceAttemptState: null,
      invoicePaymentMethod: null,
    };
    inTx = false;
    failCommit = false;
    product.stock = 10;
    webhooks.create.mockImplementation((x) => x);
    webhooks.save.mockImplementation(async (x) => x);
    manager.create.mockImplementation((_e, x) => x);
    manager.save.mockImplementation(async (x) => x);
    manager.findOne.mockImplementation(async (e) =>
      e === Order ? { ...row } : e === Product ? product : null,
    );
    manager.find.mockResolvedValue([
      { session_id: orderId, product, quantity: 2 },
    ]);
    manager.update.mockImplementation(async (_e, _id, patch) => {
      expect(inTx).toBe(true);
      Object.assign(row, patch);
      return { affected: 1 };
    });
    manager.transaction.mockImplementation(async (cb) => {
      inTx = true;
      const before = { ...row };
      try {
        const v = await cb(manager);
        if (failCommit) throw new Error('synthetic commit failure');
        return v;
      } catch (e) {
        row = before;
        throw e;
      } finally {
        inTx = false;
      }
    });
    orders.update.mockResolvedValue({ affected: 1 });
    invoices.processInvoicingForOrder.mockImplementation(async () => {
      expect(inTx).toBe(false);
      return null;
    });
    service = new WebhookEventService(
      webhooks as any,
      orders as any,
      {} as any,
      { manager } as any,
      invoices as any,
      notify as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  it('IR-26 payment transaction persists READY and online method before invoking invoice service', async () => {
    row.status = 'PENDING';
    const raw = {
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: 'pi_test',
          currency: 'huf',
          amount_received: 100000,
          metadata: { order_id: orderId, session_id: orderId },
        },
      },
    };
    payment.mapWebhookEvent.mockReturnValue({
      provider: 'STRIPE',
      orderId,
      sessionId: orderId,
      status: 'SUCCEEDED',
      rawPayload: raw,
    });
    await service.processPaymentWebhook('stripe', raw);
    expect(row).toMatchObject({
      status: 'PROCESSING',
      invoiceAttemptState: 'READY',
      invoicePaymentMethod: 'online_bankcard',
    });
    expect(invoices.processInvoicingForOrder).toHaveBeenCalledTimes(1);
  });
  it('IR-27 delivery persists READY with actual COD method and retains original payment method', async () => {
    row.paymentMethod = 'cash';
    row.status = 'SHIPPED';
    await (service as any).processLogisticsWebhook(
      {
        order_id: orderId,
        event_type: 'DELIVERED',
        payment_method: 'bankcard',
        payment_collected: true,
      },
      storeId,
    );
    expect(row).toMatchObject({
      status: 'DELIVERED',
      paymentMethod: 'cash',
      invoiceAttemptState: 'READY',
      invoicePaymentMethod: 'bankcard',
    });
    expect(invoices.processInvoicingForOrder).toHaveBeenCalledTimes(1);
  });
  it('IR-28 failed delivery commit leaves no readiness marker or provider invocation', async () => {
    row.paymentMethod = 'cash';
    row.status = 'SHIPPED';
    failCommit = true;
    await expect(
      (service as any).processLogisticsWebhook(
        {
          order_id: orderId,
          event_type: 'DELIVERED',
          payment_method: 'cash',
          payment_collected: true,
        },
        storeId,
      ),
    ).rejects.toThrow('synthetic commit failure');
    expect(row.invoiceAttemptState).toBeNull();
    expect(invoices.processInvoicingForOrder).not.toHaveBeenCalled();
  });
});

describe('Invoice history retention (mock persistence)', () => {
  let service: OrderService, row: any;
  const orders = { findOne: jest.fn(), delete: jest.fn() };
  const audit = { record: jest.fn() };
  const admin = { userId: 'admin-a', role: 'admin' };
  beforeEach(() => {
    jest.resetAllMocks();
    row = { ...fixture(), paymentMethod: 'cash', status: 'DELIVERED' };
    orders.findOne.mockImplementation(async () => row);
    orders.delete.mockResolvedValue({ affected: 1 });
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
      {} as any,
      {} as any,
      {} as any,
      audit as any,
    );
  });
  it.each([
    'READY',
    'IN_FLIGHT',
    'RETRYABLE',
    'RECONCILIATION_REQUIRED',
    'ISSUED',
  ])('IR-29 %s order cannot be hard-deleted even by admin', async (state) => {
    row.invoiceAttemptState = state;
    await expect(service.remove(orderId, admin)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(orders.delete).not.toHaveBeenCalled();
  });
  it('IR-30 legacy order with issued invoice is retained', async () => {
    row.invoiceAttemptState = null;
    row.invoiceNumber = 'EXISTING';
    await expect(service.remove(orderId, admin)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(orders.delete).not.toHaveBeenCalled();
  });
  it('IR-31 conditional deletion blocks concurrent invoice readiness and does not audit false deletion', async () => {
    row.invoiceAttemptState = null;
    row.status = 'PROCESSING';
    orders.delete.mockResolvedValue({ affected: 0 });
    await expect(service.remove(orderId, admin)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(orders.delete).toHaveBeenCalledWith({
      id: orderId,
      store_id: storeId,
      status: 'PROCESSING',
      invoiceAttemptState: IsNull(),
      invoiceNumber: IsNull(),
    });
    expect(audit.record).not.toHaveBeenCalled();
  });
});

describe('Checkout postcode persistence and replay (mock persistence)', () => {
  let service: OrderService, saved: any, attempt: any;
  const key = 'a1111111-1111-4111-8111-111111111111';
  const manager = {
    query: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    insert: jest.fn(),
  };
  const stock = { validateStockAndHandle: jest.fn() };
  const mail = { sendOrderConfirmation: jest.fn() };
  const notification = { sendToUser: jest.fn(), sendStoreAlert: jest.fn() };
  const db = { transaction: jest.fn() };
  const dto = (extra: any = {}) => ({
    store_id: storeId,
    customerName: 'Test',
    customerEmail: 'test@example.invalid',
    city: 'Pécs',
    address: 'Test utca 1.',
    phone: '123456',
    paymentMethod: 'cash',
    total: 1000,
    items: [{ product_id: 'p-a', quantity: 2 }],
    ...extra,
  });
  beforeEach(() => {
    jest.resetAllMocks();
    saved = null;
    attempt = null;
    db.transaction.mockImplementation(async (fn) => fn(manager));
    manager.query.mockResolvedValue([]);
    manager.findOne.mockImplementation(async (e, opts) =>
      e === Product
        ? { id: opts.where.id, name: 'Test item', price: 500, storeId }
        : e === Order
          ? saved
          : attempt,
    );
    manager.create.mockImplementation((_e, x) => x);
    manager.save.mockImplementation(async (x) => {
      saved = { ...x, id: orderId };
      return saved;
    });
    manager.insert.mockImplementation(async (_e, x) => {
      attempt = x;
    });
    stock.validateStockAndHandle.mockResolvedValue(undefined);
    mail.sendOrderConfirmation.mockResolvedValue(undefined);
    notification.sendStoreAlert.mockResolvedValue(undefined);
    service = new OrderService(
      {} as any,
      {} as any,
      mail as any,
      {} as any,
      {} as any,
      {} as any,
      db as any,
      stock as any,
      {} as any,
      notification as any,
      {} as any,
      {} as any,
    );
  });
  it('IR-33 changing postcode with same idempotency key rejects replay', async () => {
    const first = await service.create(
      dto({ shippingZip: '7621' }),
      undefined,
      key,
    );
    expect(first).toMatchObject({ shippingZip: '7621' });
    await expect(
      service.create(dto({ shippingZip: '7622' }), undefined, key),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(manager.save).toHaveBeenCalledTimes(1);
  });
  it('IR-34 malformed postcode rejected before transaction', async () => {
    await expect(
      service.create(dto({ shippingZip: 'invalid' }), undefined, key),
    ).rejects.toThrow('irányítószám');
    expect(db.transaction).not.toHaveBeenCalled();
  });
  it('IR-35 legacy client without postcode can still replay identical order', async () => {
    const first = await service.create(dto(), undefined, key);
    const second = await service.create(dto(), undefined, key);
    expect(second.id).toBe(first.id);
    expect(manager.save).toHaveBeenCalledTimes(1);
  });
});
