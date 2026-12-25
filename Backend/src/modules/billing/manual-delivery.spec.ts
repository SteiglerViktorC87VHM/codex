import {
  INestApplication,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import { existsSync } from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { join } from 'node:path';
import request = require('supertest');
import { Order } from '../order/entities/order.entity';
import { OrderService } from '../order/order.service';
import { AuditLog } from '../audit-log/entities/audit-log.entity';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { WebhookEventService } from '../webhook-event/webhook-event.service';
import { WebhookEvent } from '../webhook-event/entities/webhook-event.entity';
import { InvoiceAttemptError } from './invoice.interface';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { LogisticsWebhookDto } from '../webhook-event/dto/logistics-webhook.dto';

const hasController = existsSync(
  join(__dirname, 'manual-delivery.controller.ts'),
);
const hasService = existsSync(join(__dirname, 'manual-delivery.service.ts'));
if (hasController !== hasService)
  throw new Error('Incomplete manual delivery patch');
const Controller = hasController
  ? require('./manual-delivery.controller').ManualDeliveryController
  : undefined;
const Delivery = hasService
  ? require('./manual-delivery.service').ManualDeliveryService
  : undefined;
const storeId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  otherStore = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  orderId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const owner = {
    userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
    role: 'store_owner',
  },
  member = { userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02', role: 'user' },
  buyer = { userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa03', role: 'user' },
  admin = { userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa04', role: 'ADMIN' };
const key = 'synthetic-jwt-secret-for-manual-delivery-tests';
const fixture = () => ({
  id: orderId,
  store_id: storeId,
  store: { id: storeId },
  user_id: buyer.userId,
  status: 'PROCESSING',
  paymentMethod: 'cash',
  invoiceAttemptState: null,
  invoicePaymentMethod: null,
  invoiceNumber: null,
  invoiceProviderDocumentId: null,
  invoiceDownloadUrl: null,
  total: 1000,
  items: [],
});
const proof = { paymentCollected: true, paymentMethod: 'bankcard' };
const signedProof = { payment_collected: true, payment_method: 'bankcard' };

describe('Manual delivery and logistics replay (real services/controller/JWT; mock persistence and invoice dispatch)', () => {
  let app: INestApplication,
    jwt: JwtService,
    row: any,
    logs: any[],
    entries: any[],
    tail: Promise<void>,
    inTx: boolean,
    failCommit: boolean,
    failAudit: boolean,
    raceStatus: string | undefined;
  const txContext = new AsyncLocalStorage<boolean>();
  let effectsInsideTx: boolean[], invoiceStates: unknown[];
  const manager = {
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    insert: jest.fn(),
    update: jest.fn(),
    transaction: jest.fn(),
  };
  const orders = { findOne: jest.fn(), update: jest.fn(), manager };
  const team = { validateStoreAccess: jest.fn() },
    invoices = { processInvoicingForOrder: jest.fn() },
    notify = { sendToUser: jest.fn(), sendToStores: jest.fn() },
    audit = { record: jest.fn() };
  const service = new OrderService(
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
    notify as any,
    {} as any,
    audit as any,
  );
  const webhook = new WebhookEventService(
    {} as any,
    orders as any,
    {} as any,
    {} as any,
    invoices as any,
    notify as any,
  );
  const delivery = Delivery
    ? new Delivery(orders, team, invoices, notify)
    : undefined;
  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      imports: [
        PassportModule,
        JwtModule.register({
          secret: key,
          signOptions: { algorithm: 'HS256' },
        }),
      ],
      controllers: Controller ? [Controller] : [],
      providers: [
        JwtStrategy,
        {
          provide: ConfigService,
          useValue: {
            get: (k: string) => (k === 'JWT_SECRET' ? key : undefined),
          },
        },
        ...(Delivery ? [{ provide: Delivery, useValue: delivery }] : []),
      ],
    }).compile();
    app = mod.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    jwt = mod.get(JwtService);
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(() => {
    jest.resetAllMocks();
    row = fixture();
    logs = [];
    entries = [];
    tail = Promise.resolve();
    inTx = false;
    failCommit = false;
    failAudit = false;
    raceStatus = undefined;
    effectsInsideTx = [];
    invoiceStates = [];
    orders.findOne.mockImplementation(async () => (row ? { ...row } : null));
    orders.update.mockImplementation(async (where, patch) => {
      if (raceStatus) {
        row.status = raceStatus;
        raceStatus = undefined;
      }
      if (
        typeof where === 'object' &&
        ((where.status !== undefined && where.status !== row.status) ||
          (where.store_id !== undefined && where.store_id !== row.store_id))
      )
        return { affected: 0 };
      Object.assign(row, patch);
      return { affected: 1 };
    });
    manager.findOne.mockImplementation(async (entity, opts) =>
      entity === Order
        ? row
          ? { ...row }
          : null
        : entity === WebhookEvent
          ? (logs.find(
              (l) =>
                l.order_id === opts.where.order_id &&
                l.event_type === opts.where.event_type &&
                l.payload?.alert_claimed === true,
            ) ?? null)
          : null,
    );
    manager.create.mockImplementation((_entity, x) => x);
    manager.save.mockImplementation(async (x) => {
      expect(inTx).toBe(true);
      const saved = { ...x, id: `event-${logs.length + 1}` };
      logs.push(saved);
      return saved;
    });
    manager.insert.mockImplementation(async (entity, x) => {
      expect(inTx).toBe(true);
      expect(entity).toBe(AuditLog);
      if (failAudit) throw new Error('synthetic audit failure');
      entries.push(x);
      return { identifiers: [] };
    });
    manager.update.mockImplementation(async (entity, _id, patch) => {
      expect(inTx).toBe(true);
      expect(entity).toBe(Order);
      Object.assign(row, patch);
      return { affected: 1 };
    });
    manager.transaction.mockImplementation(async (fn) => {
      const previous = tail;
      let release!: () => void;
      tail = new Promise<void>((r) => (release = r));
      await previous;
      const before = row ? { ...row } : null,
        oldLogs = [...logs],
        oldEntries = [...entries];
      inTx = true;
      try {
        const result = await txContext.run(true, () => fn(manager));
        if (failCommit) throw new Error('synthetic commit failure');
        return result;
      } catch (e) {
        row = before;
        logs = oldLogs;
        entries = oldEntries;
        throw e;
      } finally {
        inTx = false;
        release();
      }
    });
    team.validateStoreAccess.mockImplementation(
      async (scope, actor, permission) =>
        scope === storeId &&
        [owner.userId, member.userId].includes(actor.userId) &&
        permission === 'canManageOrders',
    );
    invoices.processInvoicingForOrder.mockImplementation(async () => {
      effectsInsideTx.push(txContext.getStore() === true);
      invoiceStates.push(row.invoiceAttemptState);
      return null;
    });
    notify.sendToUser.mockImplementation(async () => {
      effectsInsideTx.push(txContext.getStore() === true);
    });
    notify.sendToStores.mockImplementation(async () => {
      effectsInsideTx.push(txContext.getStore() === true);
    });
    audit.record.mockResolvedValue(undefined);
  });
  afterEach(() => {
    expect(effectsInsideTx).not.toContain(true);
  });
  const post = (actor = owner, id = orderId) =>
    request(app.getHttpServer())
      .post(`/order/${id}/confirm-delivery`)
      .set(
        'Authorization',
        `Bearer ${jwt.sign({ sub: actor.userId, role: actor.role })}`,
      );
  const confirm = (body: any = proof, actor = owner) => post(actor).send(body);
  const event = (status: string, extra: any = {}, scope = storeId) =>
    (webhook as any).processLogisticsWebhook(
      { order_id: orderId, event_type: status, ...extra },
      scope,
    );
  const noEffects = () => {
    expect(invoices.processInvoicingForOrder).not.toHaveBeenCalled();
    expect(notify.sendToUser).not.toHaveBeenCalled();
    expect(notify.sendToStores).not.toHaveBeenCalled();
  };
  const unchanged = () => {
    expect(row.status).toBe('PROCESSING');
    expect(row.invoiceAttemptState).toBeNull();
    expect(entries).toHaveLength(0);
    noEffects();
  };
  it('MD-01 JWT required', async () => {
    await request(app.getHttpServer())
      .post(`/order/${orderId}/confirm-delivery`)
      .send(proof)
      .expect(401);
    unchanged();
  });
  it('MD-02 buyer denied', async () => {
    await confirm(proof, buyer).expect(403);
    unchanged();
  });
  it('MD-03 actual tenant used', async () => {
    row.store_id = otherStore;
    await post().query({ storeId }).send(proof).expect(403);
    unchanged();
  });
  it('MD-04 invalid UUID rejected', async () => {
    await post(owner, 'bad').send(proof).expect(400);
    expect(orders.findOne).not.toHaveBeenCalled();
    unchanged();
  });
  it.each([
    {},
    { paymentCollected: false, paymentMethod: 'cash' },
    { paymentCollected: 'true', paymentMethod: 'cash' },
    { paymentCollected: true, paymentMethod: 'card' },
    { ...proof, total: 1 },
  ])('MD-05 invalid confirmation %p', async (body) => {
    await confirm(body).expect(400);
    unchanged();
  });
  it('MD-06 confirms collection and audits in one transaction before invoice', async () => {
    await confirm().expect(200).expect('Cache-Control', 'no-store').expect({
      orderId,
      status: 'DELIVERED',
      paymentMethod: 'bankcard',
      alreadyConfirmed: false,
    });
    expect(row).toMatchObject({
      status: 'DELIVERED',
      paymentMethod: 'cash',
      invoiceAttemptState: 'READY',
      invoicePaymentMethod: 'bankcard',
      total: 1000,
    });
    expect(manager.findOne).toHaveBeenCalledWith(Order, {
      where: { id: orderId },
      lock: { mode: 'pessimistic_write' },
    });
    expect(entries).toEqual([
      expect.objectContaining({
        actorUserId: owner.userId,
        storeId,
        action: 'ORDER_DELIVERY_CONFIRMED',
        entityId: orderId,
        metadata: {
          previousStatus: 'PROCESSING',
          newStatus: 'DELIVERED',
          paymentCollected: true,
          paymentMethod: 'bankcard',
        },
      }),
    ]);
    expect(invoices.processInvoicingForOrder).toHaveBeenCalledWith(
      storeId,
      { id: orderId },
      undefined,
    );
    expect(invoiceStates).toEqual(['READY']);
    expect(notify.sendToUser).toHaveBeenCalledTimes(1);
  });
  it('MD-07 authorized member can confirm shipped COD order', async () => {
    row.status = 'SHIPPED';
    row.paymentMethod = 'cod';
    await confirm(
      { paymentCollected: true, paymentMethod: 'cash' },
      member,
    ).expect(200);
    expect(row.invoicePaymentMethod).toBe('cash');
    expect(row.paymentMethod).toBe('cod');
  });
  it('MD-08 platform admin may confirm', async () => {
    await confirm(proof, admin).expect(200);
    expect(team.validateStoreAccess).not.toHaveBeenCalled();
  });
  it.each(['PENDING', 'CANCELLED', 'DELIVERED'])(
    'MD-09 unconfirmed state %s blocked',
    async (status) => {
      row.status = status;
      await confirm().expect(409);
      expect(row.status).toBe(status);
      noEffects();
    },
  );
  it('MD-10 card order cannot use COD confirmation', async () => {
    row.paymentMethod = 'card';
    await confirm().expect(409);
    unchanged();
  });
  it.each([
    { invoiceNumber: 'OLD' },
    { invoiceProviderDocumentId: '42' },
    { invoiceDownloadUrl: 'https://example.invalid/old' },
    { invoiceAttemptState: 'IN_FLIGHT' },
    { invoicePaymentMethod: 'cash' },
  ])('MD-11 conflicting evidence %p blocked', async (patch) => {
    Object.assign(row, patch);
    await confirm().expect(409);
    expect(row.status).toBe('PROCESSING');
    noEffects();
  });
  it('MD-12 audit insert failure rolls back', async () => {
    failAudit = true;
    await confirm().expect(503);
    unchanged();
  });
  it('MD-13 commit failure rolls back', async () => {
    failCommit = true;
    await confirm().expect(503);
    unchanged();
  });
  it('MD-14 sequential replay has no second effect; conflicting method blocked', async () => {
    await confirm().expect(200);
    await confirm().expect(200).expect({
      orderId,
      status: 'DELIVERED',
      paymentMethod: 'bankcard',
      alreadyConfirmed: true,
    });
    await confirm({ paymentCollected: true, paymentMethod: 'cash' }).expect(
      409,
    );
    expect(entries).toHaveLength(1);
    expect(invoices.processInvoicingForOrder).toHaveBeenCalledTimes(1);
    expect(notify.sendToUser).toHaveBeenCalledTimes(1);
  });
  it('MD-15 concurrent confirmations produce one state transition', async () => {
    const rs = await Promise.all([confirm(), confirm()]);
    expect(rs.map((r) => r.status)).toEqual([200, 200]);
    expect(rs.map((r) => r.body.alreadyConfirmed).sort()).toEqual([
      false,
      true,
    ]);
    expect(entries).toHaveLength(1);
    expect(invoices.processInvoicingForOrder).toHaveBeenCalledTimes(1);
  });
  it('MD-16 manual and signed webhook concurrent delivery produce one invoice dispatch', async () => {
    const [r] = await Promise.all([confirm(), event('DELIVERED', signedProof)]);
    expect(r.status).toBe(200);
    expect(row.status).toBe('DELIVERED');
    expect(invoices.processInvoicingForOrder).toHaveBeenCalledTimes(1);
    expect(notify.sendToUser).toHaveBeenCalledTimes(1);
  });
  it('MD-17 failed notification does not undo committed delivery', async () => {
    notify.sendToUser.mockRejectedValueOnce(new Error('synthetic'));
    await confirm().expect(200);
    expect(row.status).toBe('DELIVERED');
    expect(invoices.processInvoicingForOrder).toHaveBeenCalledTimes(1);
  });
  it('MD-18 invoice error leaves committed delivery and no replay dispatch', async () => {
    invoices.processInvoicingForOrder.mockImplementationOnce(async () => {
      row.invoiceAttemptState = 'RECONCILIATION_REQUIRED';
      throw new InvoiceAttemptError('RECONCILIATION_REQUIRED');
    });
    await confirm().expect(200);
    await confirm().expect(200);
    expect(row.invoiceAttemptState).toBe('RECONCILIATION_REQUIRED');
    expect(invoices.processInvoicingForOrder).toHaveBeenCalledTimes(1);
    expect(notify.sendToStores).not.toHaveBeenCalled();
  });
  it('MD-19 generic cash delivery cannot bypass confirmation', async () => {
    await expect(
      service.update(orderId, { status: 'DELIVERED' } as any, owner),
    ).rejects.toBeInstanceOf(ConflictException);
    unchanged();
    expect(orders.update).not.toHaveBeenCalled();
  });
  it('MD-20 stale generic shipped update cannot overwrite delivered', async () => {
    raceStatus = 'DELIVERED';
    await expect(
      service.update(orderId, { status: 'SHIPPED' } as any, owner),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(row.status).toBe('DELIVERED');
    noEffects();
    expect(audit.record).not.toHaveBeenCalled();
  });
  it('MD-21 stale same-status patch cannot reopen delivered order', async () => {
    raceStatus = 'DELIVERED';
    await expect(
      service.update(orderId, { status: 'PROCESSING' } as any, owner),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(row.status).toBe('DELIVERED');
    noEffects();
  });
  it('MD-22 normal generic shipped transition remains functional', async () => {
    await service.update(orderId, { status: 'SHIPPED' } as any, owner);
    expect(row.status).toBe('SHIPPED');
    expect(notify.sendToUser).toHaveBeenCalledTimes(1);
  });
  it.each([
    {},
    { payment_method: 'cash' },
    { payment_collected: true },
    { payment_collected: false, payment_method: 'cash' },
    { payment_collected: 'true', payment_method: 'cash' },
    { ...signedProof, payload: { payment_collected: false } },
  ])(
    'MD-23 signed COD delivery without valid explicit proof %p blocked',
    async (extra) => {
      await expect(event('DELIVERED', extra)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      unchanged();
      expect(logs).toHaveLength(0);
    },
  );
  it('MD-24 valid signed delivery commits readiness and invoices once', async () => {
    await event('DELIVERED', signedProof);
    await event('DELIVERED', signedProof);
    expect(row).toMatchObject({
      status: 'DELIVERED',
      paymentMethod: 'cash',
      invoiceAttemptState: 'READY',
      invoicePaymentMethod: 'bankcard',
    });
    expect(invoiceStates).toEqual(['READY']);
    expect(invoices.processInvoicingForOrder).toHaveBeenCalledTimes(1);
    expect(notify.sendToUser).toHaveBeenCalledTimes(1);
  });
  it.each([
    { invoiceProviderDocumentId: '42' },
    { invoiceDownloadUrl: 'https://example.invalid/old' },
    { invoiceAttemptState: 'RECONCILIATION_REQUIRED' },
  ])(
    'MD-25 existing evidence %p never re-arms invoice dispatch',
    async (patch) => {
      Object.assign(row, patch);
      await event('DELIVERED', signedProof);
      expect(row.status).toBe('DELIVERED');
      expect(invoices.processInvoicingForOrder).not.toHaveBeenCalled();
      expect(row.invoiceAttemptState).toBe(
        (patch as any).invoiceAttemptState ?? null,
      );
    },
  );
  it.each(['FAILED', 'RETURNING', 'CANCELLED'])(
    'MD-26 repeated issue %s generates one alert',
    async (status) => {
      await event(status, { id: 'external-1' });
      await event(status, { id: 'external-2' });
      expect(notify.sendToStores).toHaveBeenCalledTimes(1);
      expect(logs).toHaveLength(1);
      expect(row.status).toBe('PROCESSING');
    },
  );
  it('MD-27 concurrent issue events generate one alert', async () => {
    await Promise.all([event('FAILED'), event('FAILED')]);
    expect(notify.sendToStores).toHaveBeenCalledTimes(1);
    expect(logs).toHaveLength(1);
  });
  it('MD-28 different issue types may each alert', async () => {
    await event('FAILED');
    await event('RETURNING');
    expect(notify.sendToStores).toHaveBeenCalledTimes(2);
  });
  it('MD-29 failed event commit does not claim alert', async () => {
    failCommit = true;
    await expect(event('FAILED')).rejects.toThrow('synthetic commit failure');
    expect(logs).toHaveLength(0);
    noEffects();
    failCommit = false;
    await event('FAILED');
    expect(notify.sendToStores).toHaveBeenCalledTimes(1);
  });
  it('MD-30 paid card delivery does not require COD confirmation', async () => {
    row.paymentMethod = 'card';
    await event('DELIVERED');
    expect(row.status).toBe('DELIVERED');
    expect(invoices.processInvoicingForOrder).not.toHaveBeenCalled();
  });
  it('MD-31 DTO preserves explicit boolean confirmation', () => {
    const dto = plainToInstance(LogisticsWebhookDto, {
      order_id: orderId,
      status: 'DELIVERED',
      ...signedProof,
    });
    expect(validateSync(dto, { whitelist: true })).toHaveLength(0);
    expect(dto).toHaveProperty('payment_collected', true);
  });
  it('MD-32 absent actor denied at service boundary', async () => {
    expect(delivery).toBeDefined();
    await expect(
      delivery.confirm(orderId, undefined, proof),
    ).rejects.toBeInstanceOf(ForbiddenException);
    noEffects();
  });
});
