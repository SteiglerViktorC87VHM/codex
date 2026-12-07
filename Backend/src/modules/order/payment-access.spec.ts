import {
  BadRequestException,
  ForbiddenException,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { createHmac } from 'node:crypto';
import request = require('supertest');
import { OrderService } from './order.service';
import { OrderController } from './order.controller';
import { Order } from './entities/order.entity';
import { Product } from '../product/entities/product.entity';
import { PaymentFactory } from '../payment/payment.factory';
import { StoreAccessService } from '../store-team/store-access.service';
import { SystemSettingsService } from '../system-settings/system-settings.service';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';

// Same test file runs against 4/B and 4/C. No production secrets, DB or Stripe calls.
const TEST_KEY = 'isolated-payment-access-test-key-not-production';
const buyer = { userId: 'b1111111-1111-4111-8111-111111111111', role: 'user' };
const other = { userId: 'b2222222-2222-4222-8222-222222222222', role: 'user' };
const storeId = 'a1111111-1111-4111-8111-111111111111';
const orderId = 'a2222222-2222-4222-8222-222222222222';
const productId = 'a3333333-3333-4333-8333-333333333333';
const config = { destinationAccountId: 'fake-test-account' };
const makeOrder = (extra: Record<string, any> = {}) => ({
  id: orderId,
  store_id: storeId,
  user_id: buyer.userId,
  total: 4000,
  status: 'PENDING',
  paymentMethod: 'card',
  items: [
    {
      product_id: productId,
      product_name: 'Test',
      quantity: 2,
      unit_price: 2000,
    },
  ],
  ...extra,
});
const dto = (extra: Record<string, any> = {}) => ({
  store_id: storeId,
  customerName: 'Test Buyer',
  customerEmail: 'buyer@example.invalid',
  address: 'Test street 1',
  city: 'Pecs',
  phone: '123456',
  total: 1,
  paymentMethod: 'card',
  items: makeOrder().items,
  ...extra,
});
// Independently construct a fixture, so the pre-fix suite needs no new helper import.
function guestProof(
  id = orderId,
  store = storeId,
  expiry = Math.floor(Date.now() / 1000) + 300,
) {
  const purpose = 'guest-checkout:v1';
  const key = createHmac('sha256', TEST_KEY).update(purpose).digest();
  const mac = createHmac('sha256', key)
    .update(JSON.stringify([purpose, id, store, expiry]))
    .digest('hex');
  return `${expiry}.${mac}`;
}
const orders = { findOne: jest.fn(), update: jest.fn() };
const checkoutKey = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const plugins = { findAllByStore: jest.fn() };
const stock = { validateStockAndHandle: jest.fn() };
const manager = {
  query: jest.fn(),
  insert: jest.fn(),
  findOne: jest.fn(),
  create: jest.fn(),
  save: jest.fn(),
  find: jest.fn(),
  update: jest.fn(),
};
let reservationRows: any[];
const db = { transaction: jest.fn() };
const mail = { sendOrderConfirmation: jest.fn() };
const notifications = { sendToUser: jest.fn(), sendStoreAlert: jest.fn() };
const team = { validateStoreAccess: jest.fn() };
const provider = { createPaymentIntent: jest.fn(), mapWebhookEvent: jest.fn() };
let service: OrderService;
let controller: OrderController;
let previousSecret: string | undefined;
function resetFixtures() {
  jest.resetAllMocks();
  reservationRows = [];
  manager.find.mockImplementation(async () => [...reservationRows]);
  manager.update.mockResolvedValue({ affected: 1 });
  orders.findOne.mockResolvedValue(makeOrder());
  orders.update.mockResolvedValue({ affected: 1 });
  plugins.findAllByStore.mockResolvedValue([
    {
      enabled: true,
      plugin: { category: 'payment', identifier: 'stripe-payment' },
      config,
    },
  ]);
  manager.findOne.mockImplementation(async (entity) =>
    entity === Order
      ? await orders.findOne.mock.results[
          orders.findOne.mock.results.length - 1
        ]?.value
      : entity === Product
        ? { id: productId, storeId, name: 'Test', price: 2000 }
        : null,
  );
  manager.create.mockImplementation((_entity, data) => ({
    ...data,
    id: orderId,
  }));
  manager.save.mockImplementation(async (data) => data);
  db.transaction.mockImplementation(async (fn) => fn(manager));
  stock.validateStockAndHandle.mockImplementation(
    async (id, quantity, _manager, cash, session) => {
      if (!cash && session)
        reservationRows.push({
          session_id: session,
          quantity,
          product: { id, storeId },
          expires_at: new Date(Date.now() + 600000),
        });
    },
  );
  mail.sendOrderConfirmation.mockResolvedValue(undefined);
  notifications.sendToUser.mockResolvedValue(undefined);
  notifications.sendStoreAlert.mockResolvedValue(undefined);
  provider.createPaymentIntent.mockResolvedValue({
    clientSecret: 'synthetic-client-secret',
    paymentIntentId: 'pi_fixture',
  });
  jest.spyOn(PaymentFactory, 'getProvider').mockReturnValue(provider);
  service = new OrderService(
    orders as any,
    {} as any,
    mail as any,
    plugins as any,
    {} as any,
    {} as any,
    db as any,
    stock as any,
    team as any,
    notifications as any,
    {} as any,
    {} as any,
  );
  controller = new OrderController(service);
}
const pay = (actor?: any, proof?: any) =>
  (service.createPaymentIntent as any)(
    1,
    orderId,
    'foreign-client-store',
    [],
    'foreign-session',
    actor,
    proof,
  );
const create = (body: any, actor?: any) => (service.create as any)(body, actor);
const noPayment = () => {
  expect(plugins.findAllByStore).not.toHaveBeenCalled();
  expect(db.transaction).not.toHaveBeenCalled();
  expect(stock.validateStockAndHandle).not.toHaveBeenCalled();
  expect(provider.createPaymentIntent).not.toHaveBeenCalled();
};
const noCreate = () => {
  expect(db.transaction).not.toHaveBeenCalled();
  expect(manager.save).not.toHaveBeenCalled();
  expect(notifications.sendToUser).not.toHaveBeenCalled();
};
beforeAll(() => {
  previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = TEST_KEY;
});
afterAll(() => {
  if (previousSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = previousSecret;
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('Payment initiation access (mock persistence)', () => {
  beforeEach(resetFixtures);
  it('PA-01: registered buyer can pay own order using persisted amount and store', async () => {
    await expect(pay(buyer)).resolves.toEqual({
      clientSecret: 'synthetic-client-secret',
    });
    expect(plugins.findAllByStore).toHaveBeenCalledWith(storeId);
    expect(provider.createPaymentIntent).toHaveBeenCalledWith(
      orderId,
      4000,
      'huf',
      config,
    );
    expect(stock.validateStockAndHandle).toHaveBeenCalledWith(
      productId,
      2,
      manager,
      false,
      orderId,
    );
  });
  it.each([
    ['PA-02 anonymous', undefined],
    ['PA-03 unrelated buyer', other],
    ['PA-04 unrelated admin', { ...other, role: 'admin' }],
    ['PA-05 malformed actor', { role: 'user' }],
  ])('%s cannot pay a registered order', async (_, actor) => {
    await expect(pay(actor)).rejects.toBeInstanceOf(ForbiddenException);
    noPayment();
  });
  it('PA-06 guest proof cannot bypass registered ownership', async () => {
    await expect(pay(other, guestProof())).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    noPayment();
  });
  it('PA-07 valid guest capability allows payment', async () => {
    orders.findOne.mockResolvedValue(makeOrder({ user_id: null }));
    await expect(pay(undefined, guestProof())).resolves.toEqual({
      clientSecret: 'synthetic-client-secret',
    });
    expect(provider.createPaymentIntent).toHaveBeenCalledWith(
      orderId,
      4000,
      'huf',
      config,
    );
  });
  it.each([
    ['PA-08 missing', () => undefined],
    ['PA-09 malformed', () => 'not-a-proof'],
    ['PA-10 different order', () => guestProof('different-order')],
    ['PA-11 different store', () => guestProof(orderId, 'different-store')],
    [
      'PA-12 expired',
      () => guestProof(orderId, storeId, Math.floor(Date.now() / 1000) - 1),
    ],
    [
      'PA-13 tampered',
      () => {
        const p = guestProof();
        return p.slice(0, -1) + (p.endsWith('0') ? '1' : '0');
      },
    ],
  ] as [string, () => string | undefined][])(
    '%s guest capability is rejected before side effects',
    async (_, getProof) => {
      orders.findOne.mockResolvedValue(makeOrder({ user_id: null }));
      await expect(pay(undefined, getProof())).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      noPayment();
    },
  );
  it('PA-14 authenticated unrelated user cannot pay guest order without proof', async () => {
    orders.findOne.mockResolvedValue(makeOrder({ user_id: null }));
    await expect(pay(other)).rejects.toBeInstanceOf(ForbiddenException);
    noPayment();
  });
  it('PA-15 anonymous order creation cannot assign another user', async () => {
    await expect(create(dto({ user_id: other.userId }))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    noCreate();
  });
  it('PA-16 authenticated checkout cannot assign another user', async () => {
    await expect(
      create(dto({ user_id: other.userId }), buyer),
    ).rejects.toBeInstanceOf(ForbiddenException);
    noCreate();
  });
  it('PA-17 registered checkout derives customer ID from actor without client user_id', async () => {
    const result = await create(dto(), buyer);
    expect(result.user_id).toBe(buyer.userId);
    expect(manager.create).toHaveBeenCalledWith(
      Order,
      expect.objectContaining({ user_id: buyer.userId }),
    );
  });
  it('PA-18 legacy matching user_id remains accepted', async () => {
    expect((await create(dto({ user_id: buyer.userId }), buyer)).user_id).toBe(
      buyer.userId,
    );
  });
  it('PA-19 guest cash checkout remains available', async () => {
    const result = await (controller.create as any)(
      dto({ paymentMethod: 'cash' }),
      {},
      checkoutKey,
    );
    expect(result).toMatchObject({
      paymentMethod: 'cash',
      status: 'PROCESSING',
      total: 4000,
    });
    expect(result.guestCheckoutToken).toBeUndefined();
  });
  it('PA-20 guest card creation issues a proof that authorizes its payment but is not persisted', async () => {
    const result = await (controller.create as any)(dto(), {}, checkoutKey);
    expect(result.guestCheckoutToken).toEqual(expect.any(String));
    expect(manager.save.mock.calls[0][0]).not.toHaveProperty(
      'guestCheckoutToken',
    );
    orders.findOne.mockResolvedValue(makeOrder({ user_id: null }));
    await expect(pay(undefined, result.guestCheckoutToken)).resolves.toEqual({
      clientSecret: 'synthetic-client-secret',
    });
  });
  it('PA-21 controller forwards JWT actor and proof and preserves forbidden response', async () => {
    const spy = jest
      .spyOn(service, 'createPaymentIntent')
      .mockRejectedValue(new ForbiddenException('denied'));
    await expect(
      (controller.createPaymentIntent as any)(
        1,
        orderId,
        storeId,
        [],
        'session',
        { user: buyer },
        'proof',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(spy).toHaveBeenCalledWith(
      1,
      orderId,
      storeId,
      [],
      'session',
      buyer,
      'proof',
    );
  });
  it('PA-22 invalid payment method still fails before writing', async () => {
    await expect(
      create(dto({ paymentMethod: 'invalid' }), buyer),
    ).rejects.toBeInstanceOf(BadRequestException);
    noCreate();
  });
});

describe('Payment access HTTP boundary (real controller and JWT strategy, mock persistence)', () => {
  let app: INestApplication;
  let jwt: JwtService;
  const settings = { getSettings: jest.fn() };
  const body = {
    amount: 1,
    orderId,
    storeId,
    cartItems: [],
    sessionId: 'synthetic-session',
  };
  beforeAll(async () => {
    resetFixtures();
    const module = await Test.createTestingModule({
      imports: [
        PassportModule,
        JwtModule.register({
          secret: TEST_KEY,
          signOptions: { algorithm: 'HS256' },
        }),
      ],
      controllers: [OrderController],
      providers: [
        JwtStrategy,
        {
          provide: ConfigService,
          useValue: {
            get: (key: string) => (key === 'JWT_SECRET' ? TEST_KEY : undefined),
          },
        },
        { provide: OrderService, useValue: service },
        { provide: StoreAccessService, useValue: team },
        { provide: SystemSettingsService, useValue: settings },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    jwt = module.get(JwtService);
  });
  beforeEach(() => {
    // Keep the same service instance bound to the HTTP controller.
    jest.clearAllMocks();
    reservationRows = [];
    orders.findOne.mockResolvedValue(makeOrder());
    orders.update.mockResolvedValue({ affected: 1 });
    settings.getSettings.mockResolvedValue({ maintenance_mode: false });
    jest.spyOn(PaymentFactory, 'getProvider').mockReturnValue(provider);
  });
  afterAll(async () => {
    if (app) await app.close();
  });
  const bearer = (who = buyer) =>
    jwt.sign({
      sub: who.userId,
      role: who.role,
      email: 'buyer@example.invalid',
    });
  it('PA-23 missing JWT cannot pay registered order (403)', async () => {
    await request(app.getHttpServer())
      .post('/order/create-payment-intent')
      .send(body)
      .expect(403);
    noPayment();
  });
  it('PA-24 malformed JWT fails before order lookup (401)', async () => {
    await request(app.getHttpServer())
      .post('/order/create-payment-intent')
      .set('Authorization', 'Bearer invalid')
      .send(body)
      .expect(401);
    expect(orders.findOne).not.toHaveBeenCalled();
    noPayment();
  });
  it('PA-25 expired JWT cannot silently downgrade to guest (401)', async () => {
    orders.findOne.mockResolvedValue(makeOrder({ user_id: null }));
    const expired = jwt.sign({
      sub: buyer.userId,
      role: 'user',
      exp: Math.floor(Date.now() / 1000) - 60,
    });
    await request(app.getHttpServer())
      .post('/order/create-payment-intent')
      .set('Authorization', `Bearer ${expired}`)
      .send({ ...body, guestCheckoutToken: guestProof() })
      .expect(401);
    expect(orders.findOne).not.toHaveBeenCalled();
    noPayment();
  });
  it('PA-26 valid buyer JWT succeeds with no-store response', async () => {
    await request(app.getHttpServer())
      .post('/order/create-payment-intent')
      .set('Authorization', `Bearer ${bearer()}`)
      .send(body)
      .expect(201)
      .expect('Cache-Control', 'no-store')
      .expect({ clientSecret: 'synthetic-client-secret' });
  });
  it('PA-27 other buyer JWT is refused (403)', async () => {
    await request(app.getHttpServer())
      .post('/order/create-payment-intent')
      .set('Authorization', `Bearer ${bearer(other)}`)
      .send(body)
      .expect(403);
    noPayment();
  });
  it('PA-28 registered create binds JWT identity', async () => {
    const response = await request(app.getHttpServer())
      .post('/order')
      .set('Idempotency-Key', checkoutKey)
      .set('Authorization', `Bearer ${bearer()}`)
      .send(dto())
      .expect(201);
    expect(response.body.user_id).toBe(buyer.userId);
    expect(response.body.guestCheckoutToken).toBeUndefined();
  });
  it('PA-29 guest create and payment capability roundtrip over HTTP', async () => {
    const response = await request(app.getHttpServer())
      .post('/order')
      .set('Idempotency-Key', checkoutKey)
      .send(dto())
      .expect(201)
      .expect('Cache-Control', 'no-store');
    expect(response.body.guestCheckoutToken).toEqual(expect.any(String));
    orders.findOne.mockResolvedValue(makeOrder({ user_id: null }));
    await request(app.getHttpServer())
      .post('/order/create-payment-intent')
      .send({ ...body, guestCheckoutToken: response.body.guestCheckoutToken })
      .expect(201);
  });
});
