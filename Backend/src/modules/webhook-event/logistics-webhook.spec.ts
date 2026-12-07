import {
  INestApplication,
  ValidationPipe,
  UnauthorizedException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { createHmac } from 'crypto';
import { WebhookEventController } from './webhook-event.controller';
import { WebhookEventService } from './webhook-event.service';
import { WebhookEvent } from './entities/webhook-event.entity';
import { PaymentWebhookGuard } from '../auth/guards/payment-webhook.guard';
import { Order } from '../order/entities/order.entity';

const storeId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const otherStore = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const orderId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const key = '12'.repeat(32); // synthetic, local-only
const otherKey = '34'.repeat(32);
const body = { order_id: orderId, payload: { status: 'SHIPPED' } };

describe('Logistics HTTP boundary (real controller and guard, mock service)', () => {
  let app: INestApplication;
  const svc = {
    processLogisticsWebhook: jest.fn(),
    processPaymentWebhook: jest.fn(),
  };
  const previous = process.env.LOGISTICS_WEBHOOK_SECRETS;
  const sign = (
    payload: string,
    store: string,
    timestamp: string,
    secret: string,
  ) =>
    createHmac('sha256', Buffer.from(secret, 'hex'))
      .update(`logistics:v1\n${store}\n${timestamp}\n`)
      .update(payload)
      .digest('hex');
  const post = (
    options: {
      store?: string;
      timestamp?: string;
      key?: string;
      signature?: string;
      unsigned?: boolean;
      raw?: string;
      signedRaw?: string;
    } = {},
  ) => {
    const raw = options.raw ?? JSON.stringify(body);
    const store = options.store ?? storeId;
    const timestamp =
      options.timestamp ?? String(Math.floor(Date.now() / 1000));
    const sig =
      options.signature ??
      sign(options.signedRaw ?? raw, store, timestamp, options.key ?? key);
    const req = request(app.getHttpServer())
      .post('/webhook-events/logistics')
      .set('Content-Type', 'application/json');
    if (!options.unsigned)
      req
        .set('x-logistics-store-id', store)
        .set('x-logistics-timestamp', timestamp)
        .set('x-logistics-signature', sig);
    return req.send(raw);
  };
  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      controllers: [WebhookEventController],
      providers: [{ provide: WebhookEventService, useValue: svc }],
    })
      .overrideGuard(PaymentWebhookGuard)
      .useValue({ canActivate: () => false })
      .compile();
    app = mod.createNestApplication({ rawBody: true });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
  });
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.LOGISTICS_WEBHOOK_SECRETS = JSON.stringify({
      [storeId]: key,
      [otherStore]: otherKey,
    });
    svc.processLogisticsWebhook.mockResolvedValue({ received: true });
  });
  afterAll(async () => {
    if (previous === undefined) delete process.env.LOGISTICS_WEBHOOK_SECRETS;
    else process.env.LOGISTICS_WEBHOOK_SECRETS = previous;
    await app?.close();
  });
  const denied = async (res: PromiseLike<any>) => {
    expect((await res).status).toBe(401);
    expect(svc.processLogisticsWebhook).not.toHaveBeenCalled();
  };
  it('LW-01 valid signature forwards verified store context', async () => {
    expect((await post()).status).toBe(201);
    expect(svc.processLogisticsWebhook).toHaveBeenCalledWith(
      expect.objectContaining(body),
      storeId,
    );
  });
  it('LW-02 unsigned callback rejected', async () =>
    denied(post({ unsigned: true })));
  it('LW-03 wrong key rejected', async () => denied(post({ key: otherKey })));
  it('LW-04 modified body rejected', async () =>
    denied(
      post({
        raw: JSON.stringify({ ...body, payload: { status: 'DELIVERED' } }),
        signedRaw: JSON.stringify(body),
      }),
    ));
  it.each([-600, 600])('LW-05 timestamp offset %s rejected', async (offset) =>
    denied(post({ timestamp: String(Math.floor(Date.now() / 1000) + offset) })),
  );
  it('LW-06 malformed signature rejected', async () =>
    denied(post({ signature: 'invalid' })));
  it('LW-07 unconfigured store rejected', async () =>
    denied(post({ store: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' })));
  it('LW-08 another store cannot use first store key', async () =>
    denied(post({ store: otherStore })));
  it('LW-09 no secret configuration fails closed', async () => {
    delete process.env.LOGISTICS_WEBHOOK_SECRETS;
    await denied(post());
  });
  it('LW-10 malformed secret configuration fails closed', async () => {
    process.env.LOGISTICS_WEBHOOK_SECRETS = '{';
    await denied(post());
  });
  it('LW-11 shared keys across stores rejected', async () => {
    process.env.LOGISTICS_WEBHOOK_SECRETS = JSON.stringify({
      [storeId]: key,
      [otherStore]: key,
    });
    await denied(post());
  });
  it('LW-12 signed top-level status survives DTO whitelist', async () => {
    const raw = JSON.stringify({
      order_id: orderId,
      status: 'DELIVERED',
      payment_method: 'bankcard',
    });
    expect((await post({ raw })).status).toBe(201);
    expect(svc.processLogisticsWebhook).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'DELIVERED',
        payment_method: 'bankcard',
      }),
      storeId,
    );
  });
});

describe('Logistics order transitions (mock persistence)', () => {
  let row: any,
    service: WebhookEventService,
    inTx: boolean,
    failCommit: boolean;
  const logRepo = { create: jest.fn(), save: jest.fn() };
  const manager = {
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    transaction: jest.fn(),
  };
  const orders = {
    findOne: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    manager,
  };
  const invoice = { processInvoicingForOrder: jest.fn() };
  const notify = { sendToUser: jest.fn(), sendToStores: jest.fn() };
  const run = (status: string, extra: any = {}, scope: any = storeId) =>
    (service as any).processLogisticsWebhook(
      {
        order_id: orderId,
        event_type: status,
        ...(status === 'DELIVERED'
          ? {
              payment_collected: true,
              ...(extra.payload?.payment_method === undefined
                ? { payment_method: 'cash' }
                : {}),
            }
          : {}),
        ...extra,
      },
      scope,
    );
  const unchanged = () => {
    expect(manager.update).not.toHaveBeenCalled();
    expect(orders.save).not.toHaveBeenCalled();
    expect(invoice.processInvoicingForOrder).not.toHaveBeenCalled();
    expect(notify.sendToUser).not.toHaveBeenCalled();
  };
  beforeEach(() => {
    jest.resetAllMocks();
    inTx = false;
    failCommit = false;
    row = {
      id: orderId,
      store_id: storeId,
      store: { id: storeId },
      status: 'PROCESSING',
      paymentMethod: 'cash',
      user_id: 'buyer',
      total: 1000,
      items: [],
      customerName: 'Test',
    };
    logRepo.create.mockImplementation((x) => x);
    logRepo.save.mockImplementation(async (x) => ({ ...x, id: 'local-event' }));
    manager.findOne.mockImplementation(async (entity) =>
      entity === Order && row ? { ...row } : null,
    );
    manager.create.mockImplementation((_entity, x) => x);
    manager.save.mockImplementation(async (x) => {
      expect(inTx).toBe(true);
      return { ...x, id: 'local-event' };
    });
    manager.update.mockImplementation(async (_entity, _id, x) => {
      expect(inTx).toBe(true);
      Object.assign(row, x);
      return { affected: 1 };
    });
    manager.transaction.mockImplementation(async (fn) => {
      const before = row ? { ...row } : null;
      inTx = true;
      try {
        const result = await fn(manager);
        if (failCommit) throw new Error('synthetic commit failure');
        return result;
      } catch (e) {
        row = before;
        throw e;
      } finally {
        inTx = false;
      }
    });
    orders.findOne.mockImplementation(async () => (row ? { ...row } : null));
    orders.save.mockImplementation(async (x) => {
      row = { ...x };
      return row;
    });
    orders.update.mockImplementation(async (_id, x) => {
      Object.assign(row, x);
      return { affected: 1 };
    });
    invoice.processInvoicingForOrder.mockImplementation(async () => {
      /* InvoiceService now owns the durable reference write. */ expect(
        inTx,
      ).toBe(false);
      Object.assign(row, {
        invoiceNumber: 'TEST-1',
        invoiceDownloadUrl: 'https://example.invalid/invoice',
        invoiceAttemptState: 'ISSUED',
        invoiceProviderDocumentId: '42',
      });
      return {
        invoiceNumber: 'TEST-1',
        downloadUrl: 'https://example.invalid/invoice',
        providerDocumentId: '42',
      };
    });
    notify.sendToUser.mockResolvedValue(undefined);
    notify.sendToStores.mockResolvedValue(undefined);
    service = new WebhookEventService(
      logRepo as any,
      orders as any,
      {} as any,
      {} as any,
      invoice as any,
      notify as any,
    );
  });
  it('LW-13 service rejects absent verified scope before persistence', async () => {
    await expect(
      (service as any).processLogisticsWebhook({
        order_id: orderId,
        event_type: 'SHIPPED',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(manager.transaction).not.toHaveBeenCalled();
    expect(logRepo.save).not.toHaveBeenCalled();
  });
  it('LW-14 foreign store rejected without log or side effects', async () => {
    await expect(run('DELIVERED', {}, otherStore)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    unchanged();
    expect(manager.save).not.toHaveBeenCalled();
    expect(logRepo.save).not.toHaveBeenCalled();
  });
  it('LW-15 nonexistent order rejected', async () => {
    row = null;
    await expect(run('SHIPPED')).rejects.toBeInstanceOf(NotFoundException);
    unchanged();
  });
  it.each(['SHIPPED', 'DELIVERED'])(
    'LW-16 pending card cannot transition to %s',
    async (status) => {
      row.status = 'PENDING';
      row.paymentMethod = 'card';
      await run(status);
      expect(row.status).toBe('PENDING');
      unchanged();
    },
  );
  it.each(['PENDING', 'PROCESSING', 'ARBITRARY'])(
    'LW-17 invalid logistics status %s rejected',
    async (status) => {
      await expect(run(status)).rejects.toBeInstanceOf(BadRequestException);
      unchanged();
    },
  );
  it('LW-18 delivered cannot regress to shipped', async () => {
    row.status = 'DELIVERED';
    await run('SHIPPED');
    expect(row.status).toBe('DELIVERED');
    unchanged();
  });
  it('LW-19 cancelled cannot reopen', async () => {
    row.status = 'CANCELLED';
    await run('DELIVERED');
    expect(row.status).toBe('CANCELLED');
    unchanged();
  });
  it.each(['FAILED', 'RETURNING', 'CANCELLED'])(
    'LW-20 logistics issue %s alerts but never overwrites order status',
    async (status) => {
      row.status = 'SHIPPED';
      await run(status);
      expect(row.status).toBe('SHIPPED');
      unchanged();
      expect(notify.sendToStores).toHaveBeenCalledWith(
        [storeId],
        expect.any(String),
      );
    },
  );
  it('LW-21 valid shipped transition locks order and audits inside transaction, notifies after commit', async () => {
    notify.sendToUser.mockImplementation(async () => expect(inTx).toBe(false));
    await run('shipped');
    expect(manager.findOne).toHaveBeenNthCalledWith(1, Order, {
      where: { id: orderId },
      lock: { mode: 'pessimistic_write' },
    });
    expect(manager.create).toHaveBeenCalledWith(
      WebhookEvent,
      expect.objectContaining({ order_id: orderId, event_type: 'SHIPPED' }),
    );
    expect(row.status).toBe('SHIPPED');
    expect(notify.sendToUser).toHaveBeenCalledTimes(1);
  });
  it('LW-22 duplicate delivered event invoices once and persists invoice reference', async () => {
    row.status = 'SHIPPED';
    await run('DELIVERED', { payload: { payment_method: 'bankcard' } });
    await run('DELIVERED', { payload: { payment_method: 'bankcard' } });
    expect(row.status).toBe('DELIVERED');
    expect(row.paymentMethod).toBe('cash');
    expect(invoice.processInvoicingForOrder).toHaveBeenCalledTimes(1);
    expect(invoice.processInvoicingForOrder).toHaveBeenCalledWith(
      storeId,
      expect.objectContaining({ paymentMethod: 'bankcard' }),
      expect.any(Object),
    );
    expect(row.invoiceNumber).toBe('TEST-1');
    expect(notify.sendToUser).toHaveBeenCalledTimes(1);
  });
  it('LW-23 paid card delivery does not invoice again', async () => {
    row.paymentMethod = 'card';
    await run('DELIVERED');
    expect(row.status).toBe('DELIVERED');
    expect(invoice.processInvoicingForOrder).not.toHaveBeenCalled();
  });
  it('LW-24 existing invoice is not regenerated', async () => {
    row.invoiceNumber = 'EXISTING';
    await run('DELIVERED');
    expect(invoice.processInvoicingForOrder).not.toHaveBeenCalled();
  });
  it('LW-25 failed commit prevents notifications and invoice', async () => {
    failCommit = true;
    await expect(run('DELIVERED')).rejects.toThrow('synthetic commit failure');
    expect(row.status).toBe('PROCESSING');
    expect(invoice.processInvoicingForOrder).not.toHaveBeenCalled();
    expect(notify.sendToUser).not.toHaveBeenCalled();
  });
  it('LW-26 conflicting order IDs rejected', async () => {
    await expect(
      run('SHIPPED', { payload: { order_id: otherStore } }),
    ).rejects.toBeInstanceOf(BadRequestException);
    unchanged();
  });
  it('LW-27 conflicting explicit statuses rejected', async () => {
    await expect(
      run('SHIPPED', { status: 'SHIPPED', payload: { status: 'DELIVERED' } }),
    ).rejects.toBeInstanceOf(BadRequestException);
    unchanged();
  });
  it('LW-28 invalid payment method rejected', async () => {
    await expect(
      run('DELIVERED', { payload: { payment_method: 'not-a-card-method' } }),
    ).rejects.toBeInstanceOf(BadRequestException);
    unchanged();
  });
  it('LW-29 external ID and claimed plugin ID never used as local audit identity', async () => {
    await run('SHIPPED', { id: 'external-event', plugin_id: otherStore });
    expect(manager.create).toHaveBeenCalledWith(WebhookEvent, {
      order_id: orderId,
      event_type: 'SHIPPED',
      payload: { order_id: orderId, status: 'SHIPPED', payment_method: 'cash' },
    });
  });
  it('LW-30 generic event name with nested status remains supported', async () => {
    await run('tracker.updated', { payload: { status: 'SHIPPED' } });
    expect(row.status).toBe('SHIPPED');
  });
  it('LW-31 duplicate shipped has no extra status notification', async () => {
    await run('SHIPPED');
    await run('SHIPPED');
    expect(row.status).toBe('SHIPPED');
    expect(notify.sendToUser).toHaveBeenCalledTimes(1);
  });
});
