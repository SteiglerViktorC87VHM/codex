import {
  INestApplication,
  ForbiddenException,
  ConflictException,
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
import { OrderService } from '../order/order.service';
import { Product } from '../product/entities/product.entity';
import { AuditLog } from '../audit-log/entities/audit-log.entity';
import { BillingoProvider } from './providers/billingo.provider';
import { IsNull, Or, Equal } from 'typeorm';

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
const owner = {
  userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
  role: 'store_owner',
};
const member = { userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02', role: 'user' };
const buyer = { userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa03', role: 'user' };
const admin = { userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa04', role: 'admin' };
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
  shippingZip: null,
  city: 'Pécs',
  address: 'Test 1.',
});

describe('Billing data corrections (real JWT/controller/services; mock persistence/provider)', () => {
  let app: INestApplication,
    jwt: JwtService,
    row: any,
    invoices: InvoiceService,
    recovery: any;
  let tail: Promise<void>,
    inTx: boolean,
    failClaim: boolean,
    failAudit: boolean,
    claimBeforeGenericUpdate: boolean;
  let orderService: OrderService, entries: any[];
  const provider = { generateInvoice: jest.fn() };
  const factory = { getProvider: jest.fn() };
  const plugins = { findAllByStore: jest.fn() };
  const notify = { sendToStores: jest.fn() };
  const manager = {
    findOne: jest.fn(),
    update: jest.fn(),
    transaction: jest.fn(),
    insert: jest.fn(),
  };
  const orders = { manager, findOne: jest.fn(), update: jest.fn() };
  const team = { validateStoreAccess: jest.fn() };
  const audit = { record: jest.fn() };
  const orderNotify = { sendToUser: jest.fn() };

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
    orderService = new OrderService(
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
      orderNotify as any,
      {} as any,
      audit as any,
    );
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
    failAudit = false;
    claimBeforeGenericUpdate = false;
    entries = [];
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
      const before = row ? structuredClone(row) : null;
      const oldEntries = [...entries];
      inTx = true;
      try {
        const value = await fn(manager);
        if (failClaim) throw new Error('private db error');
        return value;
      } catch (e) {
        row = before;
        entries = oldEntries;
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
    manager.insert.mockImplementation(async (entity, entry) => {
      expect(inTx).toBe(true);
      expect(entity).toBe(AuditLog);
      if (failAudit) throw new Error('private audit failure');
      entries.push(entry);
      return { identifiers: [{ id: 'audit' }] };
    });
    orders.update.mockImplementation(async (where, patch) => {
      if (claimBeforeGenericUpdate) {
        row.invoiceAttemptState = 'IN_FLIGHT';
        claimBeforeGenericUpdate = false;
      }
      if (!row) return { affected: 0 };
      if (typeof where === 'string') {
        if (where !== row.id) return { affected: 0 };
      } else {
        if (row.id !== where.id || row.store_id !== where.store_id)
          return { affected: 0 };
        if (
          typeof where.invoiceAttemptState === 'string' &&
          (row.invoiceAttemptState !== where.invoiceAttemptState ||
            row.invoiceNumber !== null)
        )
          return { affected: 0 };
        if (
          where.invoiceAttemptState?.type === 'isNull' &&
          (row.invoiceAttemptState != null ||
            row.invoiceNumber != null ||
            row.invoiceProviderDocumentId != null ||
            !!row.invoiceDownloadUrl ||
            row.invoiceBillingDetails != null ||
            row.status !== where.status ||
            row.paymentMethod !== where.paymentMethod)
        )
          return { affected: 0 };
      }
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
      .get(`/order/${id}/invoice-billing-details`)
      .set('Authorization', `Bearer ${token(actor)}`);
  const correct = (actor = owner, id = orderId) =>
    request(app.getHttpServer())
      .patch(`/order/${id}/invoice-billing-details`)
      .set('Authorization', `Bearer ${token(actor)}`);
  const noDispatch = () =>
    expect(provider.generateInvoice).not.toHaveBeenCalled();

  const old = () => ({
    name: 'Synthetic name',
    email: 'test@example.invalid',
    postCode: null,
    city: 'Pécs',
    address: 'Test 1.',
  });
  const fixed = () => ({ ...old(), postCode: '7621' });
  const body = () => ({
    expected: old(),
    details: fixed(),
    reason: 'MISSING_DATA',
  });
  const unchanged = () => {
    expect(row.invoiceBillingDetails).toBeUndefined();
    expect(row.shippingZip).toBeNull();
    expect(entries).toHaveLength(0);
    noDispatch();
  };
  it('BD-01 read requires JWT', async () => {
    await request(app.getHttpServer())
      .get(`/order/${orderId}/invoice-billing-details`)
      .expect(401);
    expect(orders.findOne).not.toHaveBeenCalled();
  });
  it('BD-02 correction requires JWT', async () => {
    await request(app.getHttpServer())
      .patch(`/order/${orderId}/invoice-billing-details`)
      .send(body())
      .expect(401);
    unchanged();
  });
  it('BD-03 buyer denied', async () => {
    await get(buyer).expect(403);
    await correct(buyer).send(body()).expect(403);
    unchanged();
  });
  it('BD-04 actual tenant checked', async () => {
    row.store_id = otherStore;
    await correct().query({ storeId }).send(body()).expect(403);
    unchanged();
  });
  it('BD-05 false permission denied', async () => {
    team.validateStoreAccess.mockResolvedValue(false);
    await correct().send(body()).expect(403);
    unchanged();
  });
  it('BD-06 invalid UUID rejected', async () => {
    await correct(owner, 'invalid').send(body()).expect(400);
    expect(orders.findOne).not.toHaveBeenCalled();
  });
  it('BD-07 missing order returns 404', async () => {
    row = null;
    await correct().send(body()).expect(404);
    expect(orders.findOne).toHaveBeenCalled();
  });
  it('BD-08 read returns minimal no-store data', async () => {
    await get()
      .expect(200)
      .expect('Cache-Control', 'no-store')
      .expect({ orderId, canEdit: true, details: old() });
    noDispatch();
  });
  it('BD-09 correction stores separate snapshot and mandatory audit atomically', async () => {
    await correct()
      .send(body())
      .expect(200)
      .expect('Cache-Control', 'no-store')
      .expect({ orderId, canEdit: true, details: fixed() });
    expect(row.shippingZip).toBeNull();
    expect(row.invoiceBillingDetails).toEqual(fixed());
    expect(row.total).toBe('1000.00');
    expect(row.invoiceAttemptState).toBe('RETRYABLE');
    expect(manager.findOne).toHaveBeenCalledWith(Order, {
      where: { id: orderId },
      lock: { mode: 'pessimistic_write' },
    });
    expect(entries).toEqual([
      expect.objectContaining({
        actorUserId: owner.userId,
        storeId,
        entityId: orderId,
        action: 'INVOICE_BILLING_DETAILS_CORRECTED',
        metadata: {
          fields: ['postCode'],
          reason: 'MISSING_DATA',
          previousState: 'RETRYABLE',
        },
      }),
    ]);
    expect(JSON.stringify(entries)).not.toContain('7621');
    noDispatch();
  });
  it('BD-10 authorized member and admin may correct', async () => {
    await correct(member).send(body()).expect(200);
    const next = { ...fixed(), city: 'Budapest' };
    await correct(admin)
      .send({ expected: fixed(), details: next, reason: 'CUSTOMER_CORRECTION' })
      .expect(200);
    expect(row.invoiceBillingDetails).toEqual(next);
    expect(entries.map((e) => e.actorUserId)).toEqual([
      member.userId,
      admin.userId,
    ]);
  });
  it.each([
    null,
    'IN_FLIGHT',
    'RECONCILIATION_REQUIRED',
    'ISSUED',
    'UNKNOWN_STATE',
  ])('BD-11 blocked state %p', async (state) => {
    row.invoiceAttemptState = state;
    await correct().send(body()).expect(409);
    unchanged();
  });
  it.each([
    { invoiceNumber: 'OLD' },
    { invoiceProviderDocumentId: '42' },
    { invoiceDownloadUrl: 'https://example.invalid/old' },
  ])('BD-12 known invoice evidence %p blocks correction', async (patch) => {
    Object.assign(row, patch);
    await correct(admin).send(body()).expect(409);
    unchanged();
  });
  it('BD-13 unpaid order blocked', async () => {
    row.status = 'PENDING';
    await correct().send(body()).expect(409);
    unchanged();
  });
  it.each([
    { postCode: '12345' },
    { email: 'invalid' },
    { name: ' ' },
    { city: null },
    { address: 'A\nB' },
    { name: 'x'.repeat(256) },
  ])('BD-14 invalid data %p rejected', async (patch) => {
    await correct()
      .send({ ...body(), details: { ...fixed(), ...patch } })
      .expect(400);
    unchanged();
  });
  it('BD-15 protected fields cannot be injected', async () => {
    await correct()
      .send({ ...body(), details: { ...fixed(), total: 1 } })
      .expect(400);
    await correct()
      .send({ ...body(), invoiceAttemptState: 'READY' })
      .expect(400);
    unchanged();
  });
  it('BD-16 invalid reason rejected', async () => {
    await correct()
      .send({ ...body(), reason: 'arbitrary text' })
      .expect(400);
    unchanged();
  });
  it('BD-17 stale expected data rejected', async () => {
    await correct()
      .send({ ...body(), expected: { ...old(), name: 'stale' } })
      .expect(409);
    unchanged();
  });
  it('BD-18 no-op with valid data creates no audit entry', async () => {
    row.shippingZip = '7621';
    await correct()
      .send({
        expected: fixed(),
        details: fixed(),
        reason: 'CUSTOMER_CORRECTION',
      })
      .expect(200);
    expect(entries).toHaveLength(0);
    expect(manager.update).not.toHaveBeenCalled();
  });
  it('BD-19 audit insert failure rolls back correction', async () => {
    failAudit = true;
    const r = await correct().send(body()).expect(503);
    expect(JSON.stringify(r.body)).not.toContain('private audit failure');
    unchanged();
  });
  it('BD-20 commit failure rolls back correction and audit', async () => {
    failClaim = true;
    await correct().send(body()).expect(503);
    unchanged();
  });
  it('BD-21 two concurrent corrections with same expected value cannot overwrite each other', async () => {
    const a = correct().send(body()),
      b = correct().send({
        ...body(),
        details: { ...fixed(), postCode: '1111' },
      });
    const results = await Promise.all([a, b]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(entries).toHaveLength(1);
    expect(['7621', '1111']).toContain(row.invoiceBillingDetails.postCode);
  });
  it('BD-22 state changed after authorization is rechecked under lock', async () => {
    const tx = manager.transaction.getMockImplementation()!;
    manager.transaction.mockImplementation(async (cb) => {
      row.invoiceAttemptState = 'IN_FLIGHT';
      return tx(cb);
    });
    await correct().send(body()).expect(409);
    expect(row.invoiceAttemptState).toBe('IN_FLIGHT');
    unchanged();
  });
  it('BD-23 persisted correction used for actual Billingo partner payload without changing shipping', async () => {
    row.invoiceBillingDetails = {
      ...fixed(),
      name: 'Corrected name',
      address: 'New 2.',
    };
    factory.getProvider.mockReturnValue(new BillingoProvider());
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 11 }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 42, invoice_number: 'TEST-42' }),
      } as any);
    await invoices.processInvoicingForOrder(
      storeId,
      { id: orderId },
      undefined,
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({
      name: 'Corrected name',
      address: { post_code: '7621', address: 'New 2.' },
    });
    expect(row.shippingZip).toBeNull();
    expect(row.address).toBe('Test 1.');
    expect(row.invoiceAttemptState).toBe('ISSUED');
  });
  it('BD-24 corrupt persisted snapshot fails before provider dispatch', async () => {
    row.invoiceBillingDetails = { ...fixed(), postCode: 'wrong' };
    await expect(
      invoices.processInvoicingForOrder(storeId, { id: orderId }, undefined),
    ).rejects.toMatchObject({ disposition: 'SAFE_TO_RETRY' });
    noDispatch();
    expect(row.invoiceAttemptState).toBe('RETRYABLE');
  });
  it('BD-25 valid legacy input still reaches provider', async () => {
    row.shippingZip = '7621';
    await invoices.processInvoicingForOrder(
      storeId,
      { id: orderId },
      undefined,
    );
    expect(provider.generateInvoice).toHaveBeenCalledWith(
      expect.anything(),
      fixed(),
      config,
    );
  });
  it.each(['READY', 'IN_FLIGHT', 'RECONCILIATION_REQUIRED', 'ISSUED'])(
    'BD-26 generic order update cannot edit invoice input in %s',
    async (state) => {
      row.invoiceAttemptState = state;
      await expect(
        orderService.update(orderId, { customerName: 'forged' } as any, admin),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(orders.update).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    },
  );
  it('BD-27 legacy issued order generic admin edit blocked', async () => {
    row.invoiceAttemptState = null;
    row.invoiceNumber = 'OLD';
    row.status = 'DELIVERED';
    await expect(
      orderService.update(orderId, { address: 'forged' } as any, admin),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(orders.update).not.toHaveBeenCalled();
  });
  it('BD-28 generic pre-invoice edit still works with atomic state guard', async () => {
    row.invoiceAttemptState = null;
    row.status = 'PENDING';
    await orderService.update(
      orderId,
      { address: 'New address' } as any,
      owner,
    );
    expect(orders.update).toHaveBeenCalledWith(
      {
        id: orderId,
        store_id: storeId,
        status: 'PENDING',
        paymentMethod: 'card',
        invoiceAttemptState: IsNull(),
        invoiceNumber: IsNull(),
        invoiceProviderDocumentId: IsNull(),
        invoiceDownloadUrl: Or(IsNull(), Equal('')),
        invoiceBillingDetails: IsNull(),
      },
      { address: 'New address' },
    );
    expect(row.address).toBe('New address');
  });
  it('BD-29 generic edit racing claim cannot overwrite invoice input', async () => {
    row.invoiceAttemptState = null;
    row.status = 'PENDING';
    claimBeforeGenericUpdate = true;
    await expect(
      orderService.update(orderId, { address: 'forged' } as any, owner),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(row.address).toBe('Test 1.');
    expect(audit.record).not.toHaveBeenCalled();
  });
  it('BD-30 phone-only edit remains compatible', async () => {
    row.invoiceAttemptState = 'ISSUED';
    await orderService.update(orderId, { phone: '123456' } as any, admin);
    expect(row.phone).toBe('123456');
  });
});

describe('Checkout server-owned billing fields', () => {
  it('BD-31 direct service checkout does not persist injected invoice state, reference or billing data', async () => {
    const manager = {
      findOne: jest.fn(async (e: any) =>
        e === Product
          ? { id: 'p-a', name: 'Test', price: 1000, storeId }
          : null,
      ),
      create: jest.fn((_e: any, data: any) => data),
      save: jest.fn(async (data: any) => ({ ...data, id: orderId })),
    };
    const db = { transaction: jest.fn(async (cb: any) => cb(manager)) };
    const mail = {
        sendOrderConfirmation: jest.fn().mockResolvedValue(undefined),
      },
      notify = { sendStoreAlert: jest.fn().mockResolvedValue(undefined) },
      stock = {
        validateStockAndHandle: jest.fn().mockResolvedValue(undefined),
      };
    const service = new OrderService(
      {} as any,
      {} as any,
      mail as any,
      {} as any,
      {} as any,
      {} as any,
      db as any,
      stock as any,
      {} as any,
      notify as any,
      {} as any,
      {} as any,
    );
    const result = await service.create({
      store_id: storeId,
      customerName: 'Test',
      customerEmail: 'test@example.invalid',
      city: 'Pécs',
      address: 'Test 1.',
      phone: '123456',
      shippingZip: '7621',
      total: 1,
      paymentMethod: 'cash',
      items: [
        {
          product_id: 'p-a',
          product_name: 'forged',
          quantity: 1,
          unit_price: 1,
        },
      ],
      invoiceBillingDetails: { name: 'forged' },
      invoiceAttemptState: 'ISSUED',
      invoiceNumber: 'FAKE',
      invoiceProviderDocumentId: '42',
    } as any);
    for (const field of [
      'invoiceBillingDetails',
      'invoiceAttemptState',
      'invoiceNumber',
      'invoiceProviderDocumentId',
    ])
      expect(result).not.toHaveProperty(field);
    expect(result.total).toBe(1000);
  });
});
