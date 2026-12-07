import {
  INestApplication,
  ForbiddenException,
  Logger,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import request = require('supertest');
import { Order } from '../order/entities/order.entity';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { InvoiceService } from './invoice.service';
import { InvoiceAttemptError } from './invoice.interface';

// Run the same spec against the baseline (new routes absent) and the fix.
// Do not swallow failures when a new implementation file exists but fails to load.
const hasController = existsSync(
  join(__dirname, 'invoice-recovery.controller.ts'),
);
const hasService = existsSync(join(__dirname, 'invoice-recovery.service.ts'));
if (hasController !== hasService)
  throw new Error('Incomplete invoice recovery patch');
const RecoveryController = hasController
  ? require('./invoice-recovery.controller').InvoiceRecoveryController
  : undefined;
const RecoveryService = hasService
  ? require('./invoice-recovery.service').InvoiceRecoveryService
  : undefined;

const orderId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const storeId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const otherStore = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const owner = { userId: 'owner-a', role: 'store_owner' };
const member = { userId: 'member-a', role: 'user' };
const buyer = { userId: 'buyer-a', role: 'user' };
const admin = { userId: 'admin-a', role: 'admin' };
const key = 'synthetic-jwt-key-for-invoice-recovery-tests-only';
const config = { apiKey: 'synthetic-api-key', blockId: 1 };
const fixture = () => ({
  id: orderId,
  store_id: storeId,
  user_id: buyer.userId,
  status: 'PROCESSING',
  paymentMethod: 'card',
  invoicePaymentMethod: 'online_bankcard',
  invoiceAttemptState: 'RETRYABLE',
  invoiceNumber: null,
  invoiceProviderDocumentId: null,
  invoiceDownloadUrl: null,
  total: '1000.00',
  items: [{ product_name: 'Test', unit_price: '500.00', quantity: 2 }],
  customerName: 'Synthetic name',
  customerEmail: 'test@example.invalid',
  shippingZip: '7621',
  city: 'Pécs',
  address: 'Test 1.',
});

describe('Invoice recovery API (real JWT and controller when present; real invoice service, mock persistence/provider)', () => {
  let app: INestApplication,
    jwt: JwtService,
    row: any,
    invoices: InvoiceService,
    recovery: any;
  let tail: Promise<void>, inTx: boolean, failClaim: boolean;
  const provider = { generateInvoice: jest.fn() };
  const factory = { getProvider: jest.fn() };
  const plugins = { findAllByStore: jest.fn() };
  const notify = { sendToStores: jest.fn() };
  const manager = {
    findOne: jest.fn(),
    update: jest.fn(),
    transaction: jest.fn(),
  };
  const orders = { manager, findOne: jest.fn(), update: jest.fn() };
  const team = { validateStoreAccess: jest.fn() };
  const audit = { record: jest.fn() };

  beforeAll(async () => {
    invoices = new InvoiceService(
      factory as any,
      plugins as any,
      notify as any,
      orders as any,
    );
    recovery = RecoveryService
      ? new RecoveryService(orders, team, invoices, audit)
      : undefined;
    const mod = await Test.createTestingModule({
      imports: [
        PassportModule,
        JwtModule.register({
          secret: key,
          signOptions: { algorithm: 'HS256' },
        }),
      ],
      controllers: RecoveryController ? [RecoveryController] : [],
      providers: [
        JwtStrategy,
        {
          provide: ConfigService,
          useValue: {
            get: (k: string) => (k === 'JWT_SECRET' ? key : undefined),
          },
        },
        ...(RecoveryService
          ? [{ provide: RecoveryService, useValue: recovery }]
          : []),
      ],
    }).compile();
    app = mod.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    jwt = mod.get(JwtService);
  });
  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    row = fixture();
    tail = Promise.resolve();
    inTx = false;
    failClaim = false;
    orders.findOne.mockImplementation(async (opts) =>
      row && opts.where.id === row.id ? { ...row } : null,
    );
    manager.findOne.mockImplementation(async (_e, opts) =>
      row && opts.where.id === row.id ? { ...row } : null,
    );
    manager.transaction.mockImplementation(async (fn) => {
      const prior = tail;
      let release!: () => void;
      tail = new Promise<void>((resolve) => {
        release = resolve;
      });
      await prior;
      const before = row ? { ...row } : null;
      inTx = true;
      try {
        const value = await fn(manager);
        if (failClaim) throw new Error('private db error');
        return value;
      } catch (e) {
        row = before;
        throw e;
      } finally {
        inTx = false;
        release();
      }
    });
    manager.update.mockImplementation(async (_e, _id, patch) => {
      expect(inTx).toBe(true);
      Object.assign(row, patch);
      return { affected: 1 };
    });
    orders.update.mockImplementation(async (where, patch) => {
      if (
        !row ||
        row.id !== where.id ||
        row.store_id !== where.store_id ||
        row.invoiceAttemptState !== where.invoiceAttemptState ||
        row.invoiceNumber !== null
      )
        return { affected: 0 };
      Object.assign(row, patch);
      return { affected: 1 };
    });
    provider.generateInvoice.mockImplementation(async () => {
      expect(inTx).toBe(false);
      expect(row.invoiceAttemptState).toBe('IN_FLIGHT');
      return {
        invoiceNumber: 'TEST-1',
        providerDocumentId: '42',
        downloadUrl: 'https://example.invalid/private',
      };
    });
    factory.getProvider.mockReturnValue(provider);
    plugins.findAllByStore.mockResolvedValue([
      {
        enabled: true,
        plugin: { category: 'invoice', identifier: 'billingo-invoice' },
        config,
      },
    ]);
    team.validateStoreAccess.mockImplementation(
      async (scope, actor, permission) => {
        if (
          scope === storeId &&
          [owner.userId, member.userId].includes(actor.userId) &&
          permission === 'canManageOrders'
        )
          return true;
        throw new ForbiddenException('denied');
      },
    );
    audit.record.mockResolvedValue(undefined);
    notify.sendToStores.mockResolvedValue(undefined);
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    await app?.close();
  });
  const token = (actor = owner) =>
    jwt.sign({
      sub: actor.userId,
      role: actor.role,
      email: 'synthetic@example.invalid',
    });
  const get = (actor = owner, id = orderId) =>
    request(app.getHttpServer())
      .get(`/order/${id}/invoice-status`)
      .set('Authorization', `Bearer ${token(actor)}`);
  const retry = (actor = owner, id = orderId) =>
    request(app.getHttpServer())
      .post(`/order/${id}/retry-invoice`)
      .set('Authorization', `Bearer ${token(actor)}`);
  const noDispatch = () =>
    expect(provider.generateInvoice).not.toHaveBeenCalled();

  it('IA-01 status requires JWT', async () => {
    await request(app.getHttpServer())
      .get(`/order/${orderId}/invoice-status`)
      .expect(401);
    expect(orders.findOne).not.toHaveBeenCalled();
    noDispatch();
  });
  it('IA-02 retry requires JWT', async () => {
    await request(app.getHttpServer())
      .post(`/order/${orderId}/retry-invoice`)
      .expect(401);
    noDispatch();
  });
  it('IA-03 malformed JWT cannot retry', async () => {
    await request(app.getHttpServer())
      .post(`/order/${orderId}/retry-invoice`)
      .set('Authorization', 'Bearer invalid')
      .expect(401);
    noDispatch();
  });
  it('IA-04 expired JWT cannot retry', async () => {
    const expired = jwt.sign({
      sub: owner.userId,
      role: owner.role,
      exp: Math.floor(Date.now() / 1000) - 60,
    });
    await request(app.getHttpServer())
      .post(`/order/${orderId}/retry-invoice`)
      .set('Authorization', `Bearer ${expired}`)
      .expect(401);
    noDispatch();
  });
  it('IA-05 UUID validation occurs before persistence', async () => {
    await retry(owner, 'not-uuid').expect(400);
    expect(orders.findOne).not.toHaveBeenCalled();
    noDispatch();
  });
  it('IA-06 unknown order is 404', async () => {
    row = null;
    await retry().expect(404);
    expect(orders.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: orderId } }),
    );
    noDispatch();
    expect(audit.record).not.toHaveBeenCalled();
  });
  it('IA-07 buyer cannot inspect invoice recovery state', async () => {
    await get(buyer).expect(403);
    noDispatch();
  });
  it('IA-08 buyer cannot retry even with a forged admin and store in body', async () => {
    await retry(buyer)
      .send({ role: 'admin', storeId, userId: owner.userId })
      .expect(403);
    noDispatch();
    expect(audit.record).not.toHaveBeenCalled();
  });
  it('IA-09 actual persisted tenant overrides query/body scope', async () => {
    row.store_id = otherStore;
    await retry().query({ storeId }).send({ storeId }).expect(403);
    expect(team.validateStoreAccess).toHaveBeenCalledWith(
      otherStore,
      expect.objectContaining({ userId: owner.userId }),
      'canManageOrders',
    );
    noDispatch();
  });
  it('IA-10 false permission result fails closed', async () => {
    team.validateStoreAccess.mockResolvedValue(false);
    await retry().expect(403);
    noDispatch();
  });
  it('IA-11 status is minimal and no-store, no provider call', async () => {
    await get()
      .expect(200)
      .expect('Cache-Control', 'no-store')
      .expect({
        orderId,
        state: 'RETRYABLE',
        retryAllowed: true,
        requiresReconciliation: false,
        invoiceNumber: null,
        providerDocumentId: null,
      });
    noDispatch();
    expect(audit.record).not.toHaveBeenCalled();
  });
  it('IA-12 owner retry uses persisted data and records actor, not supplied data', async () => {
    await retry()
      .send({
        total: 1,
        items: [],
        shippingZip: '9999',
        apiKey: 'forged',
        storeId: otherStore,
      })
      .expect(200)
      .expect('Cache-Control', 'no-store')
      .expect({
        orderId,
        state: 'ISSUED',
        retryAllowed: false,
        requiresReconciliation: false,
        invoiceNumber: 'TEST-1',
        providerDocumentId: '42',
      });
    expect(provider.generateInvoice).toHaveBeenCalledWith(
      expect.objectContaining({ total: '1000.00', items: fixture().items }),
      expect.objectContaining({ postCode: '7621' }),
      config,
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        user: expect.objectContaining({ userId: owner.userId }),
        storeId,
        entityId: orderId,
        action: 'INVOICE_RETRY_REQUESTED',
      }),
    );
  });
  it('IA-13 authorized member may retry', async () => {
    await retry(member).expect(200);
    expect(provider.generateInvoice).toHaveBeenCalledTimes(1);
  });
  it.each(['admin', 'ADMIN'])(
    'IA-14 platform admin (%s) may retry',
    async (role) => {
      await retry({ ...admin, role }).expect(200);
      expect(team.validateStoreAccess).not.toHaveBeenCalled();
      expect(provider.generateInvoice).toHaveBeenCalledTimes(1);
    },
  );
  it.each([null, 'IN_FLIGHT', 'RECONCILIATION_REQUIRED', 'UNKNOWN_STATE'])(
    'IA-15 blocked state %p cannot retry',
    async (state) => {
      row.invoiceAttemptState = state;
      await retry().expect(409);
      noDispatch();
      expect(manager.transaction).not.toHaveBeenCalled();
    },
  );
  it('IA-16 known document reference blocks retry even with READY state', async () => {
    row.invoiceAttemptState = 'READY';
    row.invoiceProviderDocumentId = '42';
    await retry().expect(409);
    noDispatch();
  });
  it('IA-17 inconsistent issued state requires reconciliation', async () => {
    row.invoiceAttemptState = 'ISSUED';
    const r = await get().expect(200);
    expect(r.body).toMatchObject({
      retryAllowed: false,
      requiresReconciliation: true,
    });
    await retry().expect(409);
    noDispatch();
  });
  it('IA-18 issued retry returns persisted result without new invoice', async () => {
    row.invoiceAttemptState = 'ISSUED';
    row.invoiceNumber = 'OLD-1';
    row.invoiceProviderDocumentId = '42';
    const r = await retry().expect(200);
    expect(r.body).toMatchObject({
      state: 'ISSUED',
      invoiceNumber: 'OLD-1',
      retryAllowed: false,
    });
    noDispatch();
  });
  it.each(['PENDING', 'CANCELLED'])(
    'IA-19 card order %s cannot retry',
    async (status) => {
      row.status = status;
      await retry().expect(409);
      noDispatch();
    },
  );
  it('IA-20 cash order before delivery cannot retry', async () => {
    row.paymentMethod = 'cash';
    row.invoicePaymentMethod = 'cash';
    await retry().expect(409);
    noDispatch();
  });
  it('IA-21 no active plugin remains retryable', async () => {
    plugins.findAllByStore.mockResolvedValue([]);
    const r = await retry().expect(200);
    expect(r.body).toMatchObject({ state: 'RETRYABLE', retryAllowed: true });
    noDispatch();
  });
  it('IA-22 safe provider failure remains retryable with no raw error', async () => {
    provider.generateInvoice.mockRejectedValue(
      new InvoiceAttemptError('SAFE_TO_RETRY'),
    );
    const r = await retry().expect(200);
    expect(r.body).toMatchObject({ state: 'RETRYABLE', retryAllowed: true });
    expect(provider.generateInvoice).toHaveBeenCalledTimes(1);
  });
  it('IA-23 uncertain provider result reports persisted state without raw error and blocks replay', async () => {
    provider.generateInvoice.mockRejectedValue(new Error('private detail'));
    const r = await retry().expect(200);
    expect(r.body).toMatchObject({
      state: 'RECONCILIATION_REQUIRED',
      retryAllowed: false,
      requiresReconciliation: true,
    });
    expect(JSON.stringify(r.body)).not.toContain('private detail');
    await retry().expect(409);
    expect(provider.generateInvoice).toHaveBeenCalledTimes(1);
  });
  it('IA-24 failed claim commit is 503 without external call', async () => {
    failClaim = true;
    const r = await retry().expect(503);
    expect(JSON.stringify(r.body)).not.toContain('private db error');
    expect(row.invoiceAttemptState).toBe('RETRYABLE');
    noDispatch();
  });
  it('IA-25 concurrent HTTP requests and replay issue once', async () => {
    const res = await Promise.all([retry(), retry()]);
    expect(res.map((r) => r.status).every((s) => s === 200 || s === 409)).toBe(
      true,
    );
    expect(res.some((r) => r.status === 200)).toBe(true);
    await retry().expect(200);
    expect(row.invoiceAttemptState).toBe('ISSUED');
    expect(provider.generateInvoice).toHaveBeenCalledTimes(1);
  });
  it('IA-26 missing actor at recovery service boundary fails closed', async () => {
    expect(RecoveryService).toBeDefined();
    await expect(recovery.retry(orderId, undefined)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(orders.findOne).not.toHaveBeenCalled();
    noDispatch();
  });
  // These tests exercise the pre-existing InvoiceService even before the new routes exist.
  it('IA-27 existing provider document ID blocks the locked claim', async () => {
    row.invoiceAttemptState = 'READY';
    row.invoiceProviderDocumentId = '42';
    await expect(
      invoices.processInvoicingForOrder(storeId, { id: orderId }, {}),
    ).resolves.toBeNull();
    noDispatch();
    expect(manager.update).not.toHaveBeenCalled();
  });
  it('IA-28 existing download reference blocks the locked claim', async () => {
    row.invoiceDownloadUrl = 'https://example.invalid/previous';
    await expect(
      invoices.processInvoicingForOrder(storeId, { id: orderId }, {}),
    ).resolves.toBeNull();
    noDispatch();
    expect(manager.update).not.toHaveBeenCalled();
  });
  it('IA-29 normal internal READY claim still works', async () => {
    row.invoiceAttemptState = 'READY';
    await invoices.processInvoicingForOrder(storeId, { id: orderId }, {});
    expect(provider.generateInvoice).toHaveBeenCalledTimes(1);
    expect(row.invoiceAttemptState).toBe('ISSUED');
  });
});
