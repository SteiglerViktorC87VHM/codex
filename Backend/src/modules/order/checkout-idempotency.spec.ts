import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { OrderService } from './order.service';
import { OrderController } from './order.controller';
import { Order } from './entities/order.entity';
import { Product } from '../product/entities/product.entity';
import { User } from '../user/entities/user.entity';

// Runs unchanged against 4/D/1 and 4/D/2. Serialized transactions and rollback are simulated.
const keyA = 'a1111111-1111-4111-8111-111111111111';
const keyB = 'b2222222-2222-4222-8222-222222222222';
const buyer = { userId: 'buyer-a', role: 'user' };
const other = { userId: 'buyer-b', role: 'user' };
const dto = (extra: any = {}) => ({
  store_id: 'store-a',
  customerName: 'Test Buyer',
  customerEmail: 'test@example.invalid',
  city: 'Pecs',
  address: 'Test 1',
  phone: '123456',
  paymentMethod: 'cash',
  total: 1,
  items: [
    {
      product_id: 'p-a',
      product_name: 'Client name',
      unit_price: 1,
      quantity: 2,
    },
  ],
  ...extra,
});
const manager = {
  query: jest.fn(),
  findOne: jest.fn(),
  create: jest.fn(),
  save: jest.fn(),
  insert: jest.fn(),
};
const db = { transaction: jest.fn() };
const stock = { validateStockAndHandle: jest.fn() };
const coupons = { consumeCouponInTransaction: jest.fn() };
const mail = { sendOrderConfirmation: jest.fn() };
const notification = { sendToUser: jest.fn(), sendStoreAlert: jest.fn() };
let service: OrderService, controller: OrderController;
let orders: Map<string, any>,
  attempts: Map<string, any>,
  seq: number,
  inTx: boolean,
  failCommit: boolean;
let tail: Promise<unknown>;
let oldSecret: string | undefined;
beforeAll(() => {
  oldSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'isolated-checkout-test-secret-not-production';
});
afterAll(() => {
  if (oldSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = oldSecret;
});
beforeEach(() => {
  jest.resetAllMocks();
  orders = new Map();
  attempts = new Map();
  seq = 0;
  inTx = false;
  failCommit = false;
  tail = Promise.resolve();
  manager.query.mockResolvedValue([]);
  manager.findOne.mockImplementation(async (entity, options) => {
    if (entity === Product)
      return {
        id: options.where.id,
        name: 'Server product',
        price: 2000,
        storeId: 'store-a',
      };
    if (entity === Order) return orders.get(options.where.id) ?? null;
    if (entity === User) return null;
    if (entity.name === 'CheckoutAttempt')
      return attempts.get(options.where.keyHash) ?? null;
    throw new Error('Unexpected repository');
  });
  manager.create.mockImplementation((_entity, data) => ({ ...data }));
  manager.save.mockImplementation(async (row) => {
    const saved = { ...row, id: `order-${++seq}`, created_at: new Date() };
    orders.set(saved.id, saved);
    return saved;
  });
  manager.insert.mockImplementation(async (entity, row) => {
    if (entity.name !== 'CheckoutAttempt') throw new Error('Unexpected insert');
    if (attempts.has(row.keyHash)) throw new Error('duplicate key');
    attempts.set(row.keyHash, { ...row });
    return { identifiers: [] };
  });
  db.transaction.mockImplementation((fn) => {
    const result = tail.then(async () => {
      const previousOrders = new Map(orders),
        previousAttempts = new Map(attempts);
      inTx = true;
      try {
        const value = await fn(manager);
        if (failCommit) throw new Error('synthetic commit failure');
        return value;
      } catch (err) {
        orders = previousOrders;
        attempts = previousAttempts;
        throw err;
      } finally {
        inTx = false;
      }
    });
    tail = result.catch(() => undefined);
    return result;
  });
  stock.validateStockAndHandle.mockResolvedValue(undefined);
  coupons.consumeCouponInTransaction.mockResolvedValue({
    couponId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    couponCode: 'TEST',
    discountAmount: 500,
    eligibleUnitsByItem: [2],
  });
  mail.sendOrderConfirmation.mockResolvedValue(undefined);
  notification.sendToUser.mockResolvedValue(undefined);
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
    coupons as any,
    {} as any,
  );
  controller = new OrderController(service);
});
const create = (body = dto(), actor: any = undefined, key: unknown = keyA) =>
  (service.create as any)(body, actor, key);
const submit = (body = dto(), actor: any = undefined, key: unknown = keyA) =>
  (controller.create as any)(body, { user: actor }, key);
const oneOrder = () => {
  expect(orders.size).toBe(1);
  expect(manager.save).toHaveBeenCalledTimes(1);
  expect(stock.validateStockAndHandle).toHaveBeenCalledTimes(1);
};

describe('Checkout submission idempotency (mock persistence)', () => {
  it('CI-01 first cash order still uses authoritative pricing and deducts stock', async () => {
    expect(await create()).toMatchObject({
      total: 4000,
      paymentMethod: 'cash',
      status: 'PROCESSING',
    });
    expect(stock.validateStockAndHandle).toHaveBeenCalledWith(
      'p-a',
      2,
      manager,
      true,
      undefined,
      expect.any(Function),
    );
  });
  it('CI-02 persists hashed key and fingerprint after acquiring transaction lock', async () => {
    const order = await create();
    expect(manager.query).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
      [expect.stringMatching(/^[a-f0-9]{64}$/)],
    );
    expect(manager.query.mock.invocationCallOrder[0]).toBeLessThan(
      stock.validateStockAndHandle.mock.invocationCallOrder[0],
    );
    expect([...attempts.values()]).toEqual([
      expect.objectContaining({
        keyHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        requestHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        orderId: order.id,
      }),
    ]);
    expect(JSON.stringify([...attempts.values()])).not.toContain(keyA);
    expect(order).not.toHaveProperty('keyHash');
  });
  it('CI-03 repeated cash submission returns original order and does not repeat side effects', async () => {
    const first = await create();
    expect((await create()).id).toBe(first.id);
    oneOrder();
    expect(mail.sendOrderConfirmation).toHaveBeenCalledTimes(1);
    expect(notification.sendStoreAlert).toHaveBeenCalledTimes(1);
  });
  it('CI-04 parallel submissions with same key produce one order in serialized mock transactions', async () => {
    const [a, b] = await Promise.all([create(), create()]);
    expect(a.id).toBe(b.id);
    oneOrder();
  });
  it('CI-05 distinct keys allow a legitimate second identical purchase', async () => {
    const a = await create();
    const b = await create(dto(), undefined, keyB);
    expect(a.id).not.toBe(b.id);
    expect(orders.size).toBe(2);
  });
  it.each([
    [
      'CI-06 changed quantity',
      dto({ items: [{ ...dto().items[0], quantity: 3 }] }),
      undefined,
    ],
    ['CI-07 changed payment method', dto({ paymentMethod: 'card' }), undefined],
    ['CI-08 changed store', dto({ store_id: 'store-b' }), undefined],
    [
      'CI-09 changed customer email',
      dto({ customerEmail: 'other@example.invalid' }),
      undefined,
    ],
    ['CI-10 changed coupon', dto({ couponCode: 'OTHER' }), undefined],
    [
      'CI-11 changed newsletter choice',
      dto({ subscribeToNewsletter: true }),
      undefined,
    ],
    ['CI-12 changed identity', dto(), other],
  ] as [string, any, any][])(
    '%s rejects key reuse with changed request',
    async (_name, changed, actor) => {
      await create();
      await expect(create(changed, actor)).rejects.toBeInstanceOf(
        ConflictException,
      );
      oneOrder();
    },
  );
  it('CI-13 ignores untrusted price and status on retry', async () => {
    const a = await create();
    const b = await create(
      dto({
        total: 99999,
        status: 'DELIVERED',
        items: [
          {
            ...dto().items[0],
            unit_price: 99999,
            product_name: 'Other client name',
          },
        ],
      }),
    );
    expect(b.id).toBe(a.id);
    expect(b.total).toBe(4000);
    oneOrder();
  });
  it('CI-14 registered buyer retry does not consume coupon twice or duplicate notifications', async () => {
    const body = dto({ couponCode: 'TEST' });
    const a = await create(body, buyer);
    const b = await create(body, buyer);
    expect(a.id).toBe(b.id);
    expect(b.total).toBe(3500);
    oneOrder();
    expect(coupons.consumeCouponInTransaction).toHaveBeenCalledTimes(1);
    expect(notification.sendToUser).toHaveBeenCalledTimes(1);
  });
  it('CI-15 guest card retry reuses pending order and issues usable capability', async () => {
    const a = await submit(dto({ paymentMethod: 'card' }));
    const b = await submit(dto({ paymentMethod: 'card' }));
    expect(a.id).toBe(b.id);
    expect(a.guestCheckoutToken).toEqual(expect.any(String));
    expect(b.guestCheckoutToken).toBe(a.guestCheckoutToken);
    oneOrder();
  });
  it('CI-16 replay returns latest status of already paid card order, without guest token', async () => {
    const body = dto({ paymentMethod: 'card' });
    const a = await submit(body);
    orders.get(a.id).status = 'PROCESSING';
    const b = await submit(body);
    expect(b.id).toBe(a.id);
    expect(b.status).toBe('PROCESSING');
    expect(b.guestCheckoutToken).toBeUndefined();
    oneOrder();
  });
  it('CI-17 deleted order does not allow recreation with same key', async () => {
    const a = await create();
    orders.delete(a.id);
    await expect(create()).rejects.toBeInstanceOf(ConflictException);
    expect(manager.save).toHaveBeenCalledTimes(1);
    expect(orders.size).toBe(0);
  });
  it.each(['bad-key', '', null, ['a', 'b']])(
    'CI-18 rejects malformed key %p before transaction',
    async (key) => {
      await expect(create(dto(), undefined, key)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(db.transaction).not.toHaveBeenCalled();
    },
  );
  it('CI-19 public controller requires key', async () => {
    await expect((controller.create as any)(dto(), {})).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(db.transaction).not.toHaveBeenCalled();
  });
  it('CI-20 public controller passes authenticated buyer and key', async () => {
    const spy = jest.spyOn(service, 'create');
    await submit(dto(), buyer);
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ store_id: 'store-a' }),
      buyer,
      keyA,
    );
  });
  it('CI-21 insert failure rolls back order and does not notify; retry can succeed', async () => {
    manager.insert.mockRejectedValueOnce(new Error('synthetic insert failure'));
    await expect(create()).rejects.toThrow('synthetic insert failure');
    expect(orders.size).toBe(0);
    expect(attempts.size).toBe(0);
    expect(mail.sendOrderConfirmation).not.toHaveBeenCalled();
    await expect(create()).resolves.toMatchObject({ status: 'PROCESSING' });
    expect(orders.size).toBe(1);
  });
  it('CI-22 no notification before successful transaction commit', async () => {
    failCommit = true;
    await expect(create()).rejects.toThrow('synthetic commit failure');
    expect(orders.size).toBe(0);
    expect(attempts.size).toBe(0);
    expect(mail.sendOrderConfirmation).not.toHaveBeenCalled();
    expect(notification.sendStoreAlert).not.toHaveBeenCalled();
    failCommit = false;
    mail.sendOrderConfirmation.mockImplementation(async () => {
      expect(inTx).toBe(false);
    });
    await create();
    expect(mail.sendOrderConfirmation).toHaveBeenCalledTimes(1);
  });
  it('CI-23 foreign user_id remains forbidden before transaction', async () => {
    await expect(
      create(dto({ user_id: other.userId }), buyer),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.transaction).not.toHaveBeenCalled();
  });
  it('CI-24 replay cannot extend original guest capability expiry', async () => {
    const body = dto({ paymentMethod: 'card' });
    const a = await submit(body);
    const original = orders.get(a.id);
    original.created_at = new Date(Date.now() - 29 * 60 * 1000);
    const b = await submit(body);
    const exp = Number(b.guestCheckoutToken.split('.')[0]);
    expect(exp).toBe(Math.floor(original.created_at.getTime() / 1000) + 1800);
    expect(exp).toBeLessThan(Number(a.guestCheckoutToken.split('.')[0]));
  });
  it('CI-25 expired guest capability is not reissued on replay', async () => {
    const body = dto({ paymentMethod: 'card' });
    const a = await submit(body);
    orders.get(a.id).created_at = new Date(Date.now() - 31 * 60 * 1000);
    const b = await submit(body);
    expect(b.id).toBe(a.id);
    expect(b.guestCheckoutToken).toBeUndefined();
    oneOrder();
  });
});
