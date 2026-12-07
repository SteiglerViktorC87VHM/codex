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
import { createHash } from 'node:crypto';
import request = require('supertest');
import { Order } from '../order/entities/order.entity';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { InvoiceService } from './invoice.service';
import { InvoiceRecoveryService } from './invoice-recovery.service';
import { InvoiceRecoveryController } from './invoice-recovery.controller';
import { BillingoProvider } from './providers/billingo.provider';

// Same tests on both versions; no actual provider, Redis or database connection.
const orderId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const storeId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const otherStore = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const owner = { userId: 'owner', role: 'store_owner' },
  member = { userId: 'member', role: 'user' },
  buyer = { userId: 'buyer', role: 'user' },
  admin = { userId: 'admin', role: 'ADMIN' };
const jwtKey = 'synthetic-jwt-invoice-reconciliation-test-key';
const config = { apiKey: 'synthetic-billingo-credential', blockId: 1 };
const binding = createHash('sha256')
  .update(
    JSON.stringify([
      'invoice-attempt-v1',
      storeId,
      'billingo-invoice',
      1,
      config.apiKey,
    ]),
  )
  .digest('hex');
const document = () => ({
  id: 42,
  invoice_number: 'TEST-42',
  type: 'invoice',
  cancelled: false,
  block_id: 1,
  currency: 'HUF',
  gross_total: 1000,
  settings: { order_number: orderId },
  payment_method: 'online_bankcard',
  download_url: 'https://example.invalid/untrusted',
});
const fixture = () => ({
  id: orderId,
  store_id: storeId,
  status: 'PROCESSING',
  paymentMethod: 'card',
  invoicePaymentMethod: 'online_bankcard',
  invoiceAttemptState: 'RECONCILIATION_REQUIRED',
  invoiceAttemptBinding: binding,
  invoiceNumber: null,
  invoiceProviderDocumentId: null,
  invoiceDownloadUrl: null,
  total: '1000.00',
  items: [{ product_name: 'Test', unit_price: 500, quantity: 2 }],
  customerName: 'Test',
  customerEmail: 'test@example.invalid',
  shippingZip: '7621',
  city: 'Pécs',
  address: 'Test utca 1.',
});
const response = (data: any, status = 200) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  }) as Response;

describe('Billingo invoice reconciliation (real controller, JWT, services and adapter; mock persistence/fetch)', () => {
  let app: INestApplication,
    jwt: JwtService,
    row: any,
    inTx: boolean,
    failCommit: boolean,
    tail: Promise<void>,
    fetchMock: jest.SpyInstance;
  let invoices: InvoiceService;
  const manager = {
    findOne: jest.fn(),
    update: jest.fn(),
    transaction: jest.fn(),
  };
  const orders = { manager, findOne: jest.fn(), update: jest.fn() };
  const team = { validateStoreAccess: jest.fn() },
    audit = { record: jest.fn() },
    notify = { sendToStores: jest.fn() };
  const plugins = { findAllByStore: jest.fn() },
    factory = { getProvider: jest.fn() };
  const provider = new BillingoProvider();
  const plugin = (cfg: any = config) => ({
    enabled: true,
    plugin: { category: 'invoice', identifier: 'billingo-invoice' },
    config: cfg,
  });
  beforeAll(async () => {
    invoices = new InvoiceService(
      factory as any,
      plugins as any,
      notify as any,
      orders as any,
    );
    const recovery = new InvoiceRecoveryService(
      orders as any,
      team as any,
      invoices,
      audit as any,
    );
    const mod = await Test.createTestingModule({
      imports: [
        PassportModule,
        JwtModule.register({
          secret: jwtKey,
          signOptions: { algorithm: 'HS256' },
        }),
      ],
      controllers: [InvoiceRecoveryController],
      providers: [
        JwtStrategy,
        {
          provide: ConfigService,
          useValue: {
            get: (k: string) => (k === 'JWT_SECRET' ? jwtKey : undefined),
          },
        },
        { provide: InvoiceRecoveryService, useValue: recovery },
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
    inTx = false;
    failCommit = false;
    tail = Promise.resolve();
    orders.findOne.mockImplementation(async (opts) =>
      row && opts.where.id === row.id ? { ...row } : null,
    );
    manager.findOne.mockImplementation(async (_e, opts) =>
      row && opts.where.id === row.id ? { ...row } : null,
    );
    manager.transaction.mockImplementation(async (cb) => {
      const prior = tail;
      let release!: () => void;
      tail = new Promise<void>((r) => {
        release = r;
      });
      await prior;
      const before = row ? { ...row } : null;
      inTx = true;
      try {
        const v = await cb(manager);
        if (failCommit) throw new Error('private commit detail');
        return v;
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
    orders.update.mockImplementation(async (w, patch) => {
      if (
        row.id !== w.id ||
        row.store_id !== w.store_id ||
        row.invoiceAttemptState !== w.invoiceAttemptState ||
        row.invoiceNumber !== null
      )
        return { affected: 0 };
      Object.assign(row, patch);
      return { affected: 1 };
    });
    team.validateStoreAccess.mockImplementation(async (s, a, p) => {
      if (
        s === storeId &&
        [owner.userId, member.userId].includes(a.userId) &&
        p === 'canManageOrders'
      )
        return true;
      throw new ForbiddenException();
    });
    plugins.findAllByStore.mockResolvedValue([plugin()]);
    factory.getProvider.mockReturnValue(provider);
    audit.record.mockResolvedValue(undefined);
    notify.sendToStores.mockResolvedValue(undefined);
    fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (_url, opts) => {
        expect(opts?.method).toBe('GET');
        expect(inTx).toBe(false);
        return response(document());
      });
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    await app?.close();
  });
  const token = (a = owner) =>
    jwt.sign({ sub: a.userId, role: a.role, email: 'test@example.invalid' });
  const post = (a = owner, id = orderId) =>
    request(app.getHttpServer())
      .post(`/order/${id}/reconcile-invoice`)
      .set('Authorization', `Bearer ${token(a)}`);
  const reconcile = (body: any = { documentId: '42' }) => post().send(body);
  const blocked = () => {
    expect(row.invoiceAttemptState).toBe('RECONCILIATION_REQUIRED');
    expect(row.invoiceNumber).toBeNull();
    expect(manager.update).not.toHaveBeenCalled();
  };
  const readOnly = () => {
    expect(fetchMock.mock.calls.every((c: any) => c[1]?.method === 'GET')).toBe(
      true,
    );
  };
  it('IC-01 new attempt persists exact configuration binding before provider invocation', async () => {
    row.invoiceAttemptState = 'READY';
    row.invoiceAttemptBinding = null;
    factory.getProvider.mockReturnValue({
      generateInvoice: async () => {
        expect(inTx).toBe(false);
        expect(row.invoiceAttemptBinding).toBe(binding);
        return { invoiceNumber: 'TEST-42', providerDocumentId: '42' };
      },
    });
    await invoices.processInvoicingForOrder(
      storeId,
      { id: orderId },
      undefined,
    );
    expect(row.invoiceAttemptBinding).toBe(binding);
    expect(row.invoiceAttemptState).toBe('ISSUED');
  });
  it('IC-02 binding commit failure prevents external dispatch', async () => {
    row.invoiceAttemptState = 'READY';
    row.invoiceAttemptBinding = null;
    const issue = jest.fn();
    factory.getProvider.mockReturnValue({ generateInvoice: issue });
    const tx = manager.transaction.getMockImplementation()!;
    let count = 0;
    manager.transaction.mockImplementation(async (cb) => {
      count++;
      if (count === 2) failCommit = true;
      try {
        return await tx(cb);
      } finally {
        failCommit = false;
      }
    });
    await expect(
      invoices.processInvoicingForOrder(storeId, { id: orderId }, undefined),
    ).rejects.toMatchObject({ disposition: 'SAFE_TO_RETRY' });
    expect(issue).not.toHaveBeenCalled();
    expect(row.invoiceAttemptBinding).toBeNull();
    expect(row.invoiceAttemptState).toBe('RETRYABLE');
  });
  it('IC-03 authentication required', async () => {
    await request(app.getHttpServer())
      .post(`/order/${orderId}/reconcile-invoice`)
      .send({ documentId: '42' })
      .expect(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('IC-04 buyer denied despite forged body', async () => {
    await post(buyer)
      .send({ documentId: '42', role: 'admin', storeId })
      .expect(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('IC-05 actual tenant checked', async () => {
    row.store_id = otherStore;
    await reconcile({ documentId: '42', storeId }).expect(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('IC-06 invalid order UUID rejected', async () => {
    await post(owner, 'bad').send({ documentId: '42' }).expect(400);
    expect(orders.findOne).not.toHaveBeenCalled();
  });
  it('IC-07 confirmed document recovered atomically without issuing', async () => {
    await reconcile({
      documentId: '42',
      invoiceNumber: 'FORGED',
      total: 1,
      apiKey: 'forged',
    })
      .expect(200)
      .expect('Cache-Control', 'no-store')
      .expect({
        orderId,
        state: 'ISSUED',
        retryAllowed: false,
        requiresReconciliation: false,
        invoiceNumber: 'TEST-42',
        providerDocumentId: '42',
      });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.billingo.hu/v3/documents/42',
      expect.objectContaining({
        method: 'GET',
        redirect: 'error',
        signal: expect.anything(),
        headers: expect.objectContaining({ 'X-API-KEY': config.apiKey }),
      }),
    );
    expect(manager.findOne).toHaveBeenCalledWith(
      Order,
      expect.objectContaining({
        where: { id: orderId },
        lock: { mode: 'pessimistic_write' },
      }),
    );
    expect(row).toMatchObject({
      invoiceAttemptState: 'ISSUED',
      invoiceNumber: 'TEST-42',
      invoiceProviderDocumentId: '42',
      invoiceDownloadUrl: '',
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'INVOICE_RECONCILIATION_REQUESTED',
        storeId,
        entityId: orderId,
        user: expect.objectContaining({ userId: owner.userId }),
      }),
    );
    readOnly();
  });
  it('IC-08 stored document ID can be used without request candidate', async () => {
    row.invoiceProviderDocumentId = '42';
    await reconcile({}).expect(200);
    expect(row.invoiceNumber).toBe('TEST-42');
  });
  it('IC-09 conflicting document ID blocked before lookup', async () => {
    row.invoiceProviderDocumentId = '43';
    await reconcile().expect(409);
    expect(fetchMock).not.toHaveBeenCalled();
    blocked();
  });
  it.each([null, '../42', '0', '9007199254740992', 42])(
    'IC-10 invalid document ID %p rejected',
    async (documentId) => {
      await reconcile({ documentId }).expect(400);
      expect(fetchMock).not.toHaveBeenCalled();
      blocked();
    },
  );
  it('IC-11 missing candidate and stored ID rejected', async () => {
    await reconcile({}).expect(400);
    expect(fetchMock).not.toHaveBeenCalled();
    blocked();
  });
  it.each([null, 'READY', 'RETRYABLE', 'IN_FLIGHT'])(
    'IC-12 state %p cannot be reconciled',
    async (state) => {
      row.invoiceAttemptState = state;
      await reconcile().expect(409);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(row.invoiceAttemptState).toBe(state);
    },
  );
  it('IC-13 legacy attempt without binding blocked', async () => {
    row.invoiceAttemptBinding = null;
    await reconcile().expect(409);
    expect(fetchMock).not.toHaveBeenCalled();
    blocked();
  });
  it.each([
    { apiKey: 'changed', blockId: 1 },
    { apiKey: config.apiKey, blockId: 2 },
  ])('IC-14 changed provider configuration blocked', async (cfg) => {
    plugins.findAllByStore.mockResolvedValue([plugin(cfg)]);
    await reconcile().expect(409);
    expect(fetchMock).not.toHaveBeenCalled();
    blocked();
  });
  it('IC-15 multiple active invoice plugins blocked', async () => {
    plugins.findAllByStore.mockResolvedValue([plugin(), plugin()]);
    await reconcile().expect(409);
    expect(fetchMock).not.toHaveBeenCalled();
    blocked();
  });
  it.each([
    { id: 43 },
    { settings: { order_number: otherStore } },
    { gross_total: 999 },
    { currency: 'EUR' },
    { type: 'proforma' },
    { cancelled: true },
    { block_id: 2 },
    { payment_method: 'cash' },
    { invoice_number: '' },
    { settings: undefined },
  ])('IC-16 inconsistent document %p rejected', async (patch) => {
    fetchMock.mockResolvedValue(response({ ...document(), ...patch }));
    await reconcile().expect(409);
    blocked();
    readOnly();
  });
  it('IC-17 missing document does not authorize reissue', async () => {
    fetchMock.mockResolvedValue(response({}, 404));
    await reconcile().expect(409);
    blocked();
    readOnly();
  });
  it('IC-18 timeout does not authorize reissue or leak details', async () => {
    fetchMock.mockRejectedValue(new Error('private service error'));
    const r = await reconcile().expect(503);
    expect(JSON.stringify(r.body)).not.toContain('private service error');
    blocked();
  });
  it('IC-19 inconsistent existing invoice number is retained', async () => {
    row.invoiceNumber = 'OTHER';
    await reconcile().expect(409);
    expect(row.invoiceNumber).toBe('OTHER');
    expect(manager.update).not.toHaveBeenCalled();
  });
  it('IC-20 successful lookup with failed commit preserves uncertain state', async () => {
    failCommit = true;
    await reconcile().expect(503);
    expect(row.invoiceNumber).toBeNull();
    expect(row.invoiceAttemptState).toBe('RECONCILIATION_REQUIRED');
    readOnly();
  });
  it('IC-21 changed local total while provider reads blocks write', async () => {
    fetchMock.mockImplementation(async () => {
      row.total = '2000.00';
      return response(document());
    });
    await reconcile().expect(409);
    expect(row.total).toBe('2000.00');
    blocked();
  });
  it('IC-22 already reconciled request is idempotent', async () => {
    await reconcile().expect(200);
    await reconcile().expect(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(manager.update).toHaveBeenCalledTimes(1);
  });
  it('IC-23 authorized member and platform administrator can reconcile', async () => {
    await post(member).send({ documentId: '42' }).expect(200);
    await post(admin).send({ documentId: '42' }).expect(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('IC-24 unpaid order stays blocked', async () => {
    row.status = 'PENDING';
    await reconcile().expect(409);
    expect(fetchMock).not.toHaveBeenCalled();
    blocked();
  });
  it('IC-25 concurrent matching lookups persist one verified reference', async () => {
    const results = await Promise.all([reconcile(), reconcile()]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(row.invoiceNumber).toBe('TEST-42');
    expect(manager.update).toHaveBeenCalledTimes(1);
    readOnly();
  });
  it('IC-26 ordinary READY order continues to invoice', async () => {
    row.invoiceAttemptState = 'READY';
    const issue = jest
      .fn()
      .mockResolvedValue({
        invoiceNumber: 'TEST-42',
        providerDocumentId: '42',
      });
    factory.getProvider.mockReturnValue({ generateInvoice: issue });
    await invoices.processInvoicingForOrder(
      storeId,
      { id: orderId },
      undefined,
    );
    expect(issue).toHaveBeenCalledTimes(1);
    expect(row.invoiceAttemptState).toBe('ISSUED');
  });
});
