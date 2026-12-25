import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CouponService } from './coupon.service';
import { Coupon } from './entities/coupon.entity';
import { OrderService } from '../order/order.service';
import { Order } from '../order/entities/order.entity';
import { Product } from '../product/entities/product.entity';
import { WebhookEventService } from '../webhook-event/webhook-event.service';
import { PaymentFactory } from '../payment/payment.factory';
import { ProductReservation } from '../product/entities/product-reservation.entity';
import { CheckoutAttempt } from '../order/entities/checkout-attempt.entity';

// This is a deterministic persistence model, not a PostgreSQL integration test.
// Reads only acquire a row lock if the real service explicitly requests one.
// Writes acquire the same lock; undo records belong to the writing transaction.
const a = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const b = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ca = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const cb = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const pa = '11111111-1111-4111-8111-111111111111';
const pb = '22222222-2222-4222-8222-222222222222';
const pc = '33333333-3333-4333-8333-333333333333';
const keyA = 'a1111111-1111-4111-8111-111111111111';
const keyB = 'b2222222-2222-4222-8222-222222222222';
const owner = { userId: 'owner-a', role: 'store_owner' };
const fixture = (id: string, storeId: string) => ({
  id,
  storeId,
  code: 'LAST',
  discountType: 'PERCENTAGE',
  discountValue: 10,
  scope: 'ALL_PRODUCTS',
  isActive: true,
  usedCount: 0,
  maxUses: 1,
});
const cart = [{ productId: pa, unitPrice: 1000, quantity: 1 }];
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
function gate() {
  let enter!: () => void, release!: () => void;
  const entered = new Promise<void>((resolve) => (enter = resolve));
  const released = new Promise<void>((resolve) => (release = resolve));
  return {
    entered,
    release,
    wait: async () => {
      enter();
      await released;
    },
  };
}

describe('Coupon lifecycle (real coupon/order/webhook services; mock provider, row locks and rollback)', () => {
  let coupons: Map<string, any>,
    orders: Map<string, any>,
    attempts: Map<string, any>,
    locks: Map<string, Promise<void>>;
  let service: CouponService,
    orderService: OrderService,
    webhook: WebhookEventService,
    seq: number;
  let reservations: Map<string, any>,
    failUpdate: boolean,
    failDelete: boolean,
    failDecrement: boolean,
    decrementAffected: number | undefined;
  const decrement = jest.fn(),
    orderUpdate = jest.fn(),
    orderDelete = jest.fn();
  const audit = { record: jest.fn() },
    invoice = { processInvoicingForOrder: jest.fn() };
  const provider = {
    retrievePaymentIntent: jest.fn(),
    cancelPaymentIntent: jest.fn(),
    mapWebhookEvent: jest.fn(),
  };
  const intentId = 'pi_synthetic';
  const id = 'order-bound';
  const admin = { userId: 'admin', role: 'admin' };
  const remote = (patch: any = {}) => ({
    id: intentId,
    orderId: id,
    sessionId: id,
    status: 'canceled',
    amount: 90000,
    amountReceived: 0,
    currency: 'huf',
    ...patch,
  });
  let affected: number | undefined,
    failIncrement: boolean,
    failSave: boolean,
    failCommit: boolean,
    failInsert: boolean;
  let beforeSave: (() => Promise<void>) | undefined,
    beforeRemove: (() => Promise<void>) | undefined;
  const read = jest.fn(),
    writes = jest.fn(),
    deletes = jest.fn(),
    increment = jest.fn();
  const productRows = [
    { id: pa, storeId: a },
    { id: pb, storeId: a },
    { id: pc, storeId: b },
  ].map((p) => ({ ...p, name: 'Server product', price: 1000, stock: 10 }));
  const prodRepo = { find: jest.fn() };
  const mail = { sendOrderConfirmation: jest.fn() },
    notify = {
      sendStoreAlert: jest.fn(),
      sendToUser: jest.fn(),
      sendToStores: jest.fn(),
    };
  const stock = { validateStockAndHandle: jest.fn() };
  const store = { findOne: jest.fn() },
    team = { validateStoreAccess: jest.fn() };
  const matches = (row: any, where: any) =>
    Object.entries(where).every(([k, v]: [string, any]) =>
      v?._type === 'isNull'
        ? row[k] == null
        : v?._type === 'equal'
          ? row[k] === v._value
          : v?._type === 'or'
            ? v._value.some((x: any) => matches(row, { [k]: x }))
            : row[k] === v,
    );
  const get = (where: any) =>
    [...coupons.values()].find((row) => matches(row, where));
  function manager(active = true) {
    const held = new Map<string, () => void>();
    const undo: Array<() => void> = [];
    const runner = { isTransactionActive: active };
    const acquire = async (key: string) => {
      if (held.has(key)) return;
      const previous = locks.get(key) ?? Promise.resolve();
      let unlock!: () => void;
      const next = new Promise<void>((resolve) => (unlock = resolve));
      locks.set(key, next);
      await previous;
      held.set(key, unlock);
    };
    const remember = (map: Map<string, any>, id: string) => {
      const old = map.get(id);
      undo.push(() => {
        if (old === undefined) map.delete(id);
        else map.set(id, old);
      });
    };
    const finish = (rollback = false) => {
      if (rollback) for (const action of undo.reverse()) action();
      runner.isTransactionActive = false;
      for (const unlock of held.values()) unlock();
      held.clear();
    };
    const couponRepo = {
      findOne: async (opts: any) => {
        read(opts, runner.isTransactionActive);
        let row = get(opts.where);
        if (row && opts.lock) {
          if (!runner.isTransactionActive)
            throw new Error('lock outside transaction');
          await acquire('coupon:' + row.id);
          row = get(opts.where);
        }
        return row ? { ...row } : null;
      },
      save: async (row: any) => {
        if (beforeSave) await beforeSave();
        await acquire('coupon:' + row.id);
        remember(coupons, row.id);
        writes(row, runner.isTransactionActive);
        coupons.set(row.id, { ...row });
        if (!active) finish();
        return { ...row };
      },
      remove: async (row: any) => {
        if (beforeRemove) await beforeRemove();
        await acquire('coupon:' + row.id);
        remember(coupons, row.id);
        deletes(row, runner.isTransactionActive);
        coupons.delete(row.id);
        if (!active) finish();
        return row;
      },
    };
    const m = {
      queryRunner: runner,
      getRepository: (entity: any) =>
        entity === Coupon
          ? couponRepo
          : entity === Order
            ? {
                update: (where: unknown, patch: unknown) =>
                  m.update(Order, where, patch),
                delete: (where: unknown) => m.delete(Order, where),
              }
            : prodRepo,
      increment: async (
        entity: any,
        where: any,
        field: string,
        amount: number,
      ) => {
        increment(entity, where, field, amount);
        if (failIncrement) throw new Error('increment failed');
        await acquire('coupon:' + where.id);
        const row = get(where);
        if (!row || affected !== 1) {
          if (!active) finish();
          return { affected: row ? affected : 0 };
        }
        remember(coupons, row.id);
        coupons.set(row.id, { ...row, [field]: row[field] + amount });
        if (!active) finish();
        return { affected: 1 };
      },
      decrement: async (
        entity: any,
        where: any,
        field: string,
        amount: number,
      ) => {
        decrement(entity, where, field, amount);
        if (failDecrement) throw new Error('decrement failed');
        await acquire('coupon:' + where.id);
        const row = get(where);
        if (!row || decrementAffected !== 1)
          return { affected: row ? decrementAffected : 0 };
        remember(coupons, row.id);
        coupons.set(row.id, { ...row, [field]: row[field] - amount });
        return { affected: 1 };
      },
      update: async (entity: any, where: any, patch: any) => {
        if (entity !== Order) throw new Error('unexpected update');
        orderUpdate(where, patch, active);
        if (failUpdate) return { affected: 0 };
        const key = typeof where === 'string' ? where : where.id;
        await acquire('order:' + key);
        const row = orders.get(key);
        if (!row || (typeof where !== 'string' && !matches(row, where))) {
          if (!active) finish();
          return { affected: 0 };
        }
        remember(orders, key);
        orders.set(key, { ...row, ...patch });
        if (!active) finish();
        return { affected: 1 };
      },
      delete: async (entity: any, where: any) => {
        if (entity === ProductReservation) {
          const key = where.session_id;
          remember(reservations, key);
          reservations.delete(key);
          return { affected: 1 };
        }
        if (entity !== Order) throw new Error('unexpected delete');
        orderDelete(where, active);
        if (failDelete) return { affected: 0 };
        const key = where.id;
        await acquire('order:' + key);
        const row = orders.get(key);
        if (!row || !matches(row, where)) {
          if (!active) finish();
          return { affected: 0 };
        }
        remember(orders, key);
        orders.delete(key);
        if (!active) finish();
        return { affected: 1 };
      },
      find: async (entity: any, opts: any) =>
        entity === ProductReservation
          ? reservations.get(opts.where.session_id) || []
          : [],
      remove: async (row: any) => {
        if (row.session_id) {
          remember(reservations, row.session_id);
          reservations.delete(row.session_id);
        }
        return row;
      },
      query: async (_sql: string, params: any[]) => {
        await acquire('checkout:' + params[0]);
        return [];
      },
      findOne: async (entity: any, opts: any) => {
        if (entity === Product) {
          await acquire('product:' + opts.where.id);
          return productRows.find((p) => p.id === opts.where.id) ?? null;
        }
        if (entity === Coupon) return couponRepo.findOne(opts);
        if (entity === Order) {
          if (opts.lock) await acquire('order:' + opts.where.id);
          const row = orders.get(opts.where.id);
          return row ? { ...row } : null;
        }
        if (entity === CheckoutAttempt)
          return attempts.get(opts.where.keyHash) ?? null;
        return null;
      },
      create: (_entity: any, data: any) => ({ ...data }),
      save: async (row: any) => {
        if (row.stock !== undefined) return row;
        if (failSave) throw new Error('order save failed');
        const saved = { ...row, id: 'order-' + ++seq, created_at: new Date() };
        remember(orders, saved.id);
        orders.set(saved.id, saved);
        return saved;
      },
      insert: async (_entity: any, row: any) => {
        if (failInsert) throw new Error('attempt insert failed');
        remember(attempts, row.keyHash);
        attempts.set(row.keyHash, { ...row });
        return { identifiers: [] };
      },
      finish,
    };
    return m;
  }
  const transaction = async (fn: (m: any) => Promise<any>) => {
    const m = manager();
    try {
      const value = await fn(m);
      if (failCommit) throw new Error('commit failed');
      m.finish();
      return value;
    } catch (e) {
      m.finish(true);
      throw e;
    }
  };
  const consume = (storeId = a, code = 'LAST') =>
    transaction((m) =>
      service.consumeCouponInTransaction(
        storeId,
        code,
        1000,
        storeId === b
          ? [{ productId: pc, unitPrice: 1000, quantity: 1 }]
          : cart,
        m,
      ),
    );
  const count = (id = ca) => coupons.get(id)?.usedCount;
  const patch = (data: any, id = ca, storeId = a) =>
    service.update(storeId, id, data, owner);
  const dto = (product = pa, paymentMethod = 'cash') => ({
    store_id: a,
    customerName: 'Test',
    customerEmail: 'test@example.invalid',
    city: 'Pecs',
    address: 'Test 1',
    phone: '123456',
    paymentMethod,
    couponCode: 'LAST',
    total: 1,
    items: [
      {
        product_id: product,
        product_name: 'Client',
        unit_price: 1,
        quantity: 1,
      },
    ],
  });
  const checkout = (key = keyA, product = pa, paymentMethod = 'cash') =>
    orderService.create(dto(product, paymentMethod) as any, undefined, key);
  beforeEach(() => {
    jest.resetAllMocks();
    coupons = new Map([
      [ca, fixture(ca, a)],
      [cb, fixture(cb, b)],
    ]);
    orders = new Map();
    attempts = new Map();
    locks = new Map();
    seq = 0;
    reservations = new Map();
    decrementAffected = 1;
    failUpdate = failDelete = failDecrement = false;
    affected = 1;
    failIncrement = failSave = failCommit = failInsert = false;
    beforeSave = beforeRemove = undefined;
    prodRepo.find.mockResolvedValue(productRows);
    store.findOne.mockResolvedValue({ id: a });
    team.validateStoreAccess.mockImplementation(async (storeId, actor) => {
      if (storeId !== a || actor?.userId !== owner.userId)
        throw new ForbiddenException();
      return true;
    });
    mail.sendOrderConfirmation.mockResolvedValue(undefined);
    notify.sendStoreAlert.mockResolvedValue(undefined);
    notify.sendToUser.mockResolvedValue(undefined);
    stock.validateStockAndHandle.mockResolvedValue(undefined);
    const outside = manager(false);
    const repo = {
      ...outside.getRepository(Coupon),
      manager: { transaction, getRepository: outside.getRepository },
    };
    service = new CouponService(
      repo as any,
      prodRepo as any,
      store as any,
      team as any,
    );
    const ordersRepo = {
      findOne: (opts: any) => manager(false).findOne(Order, opts),
      update: (where: any, patch: any) =>
        manager(false).update(Order, where, patch),
      delete: (where: any) => manager(false).delete(Order, where),
    };
    orderService = new OrderService(
      ordersRepo as any,
      {} as any,
      mail as any,
      {} as any,
      {} as any,
      {} as any,
      { transaction } as any,
      stock as any,
      team as any,
      notify as any,
      service,
      audit as any,
    );
    audit.record.mockResolvedValue(undefined);
    notify.sendToStores.mockResolvedValue(undefined);
    invoice.processInvoicingForOrder.mockResolvedValue(undefined);
    provider.retrievePaymentIntent.mockResolvedValue(remote());
    provider.cancelPaymentIntent.mockResolvedValue(remote());
    provider.mapWebhookEvent.mockImplementation((raw) => raw.event);
    jest.spyOn(PaymentFactory, 'getProvider').mockReturnValue(provider as any);
    webhook = new WebhookEventService(
      { create: (v: any) => v, save: async (v: any) => v } as any,
      ordersRepo as any,
      {} as any,
      { manager: { transaction } } as any,
      invoice as any,
      notify as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  const seed = (patch: any = {}) => {
    coupons.set(ca, { ...fixture(ca, a), usedCount: 1 });
    orders.set(id, {
      id,
      store_id: a,
      user_id: null,
      store: { id: a },
      paymentMethod: 'cash',
      status: 'PROCESSING',
      total: 900,
      discountAmount: 100,
      couponCode: 'LAST',
      couponId: ca,
      couponReleaseState: null,
      invoiceNumber: null,
      invoiceAttemptState: null,
      items: [{ product_id: pa, quantity: 1, unit_price: 1000 }],
      ...patch,
    });
  };
  const card = (patch: any = {}) => {
    seed({
      paymentMethod: 'card',
      status: 'PENDING',
      stripePaymentIntentId: intentId,
      paymentAttemptExpiresAt: new Date(Date.now() - 1000),
      ...patch,
    });
    reservations.set(id, [
      { session_id: id, quantity: 1, product: { id: pa, storeId: a } },
    ]);
  };
  const cancel = (actor: any = owner) =>
    orderService.update(id, { status: 'CANCELLED' } as any, actor);
  const reconcile = () => orderService.reconcilePayment(id, owner);
  const event = (status = 'CANCELLED', patch: any = {}) =>
    webhook.processPaymentWebhook('stripe', {
      type: 'synthetic',
      event: {
        status,
        provider: 'STRIPE',
        orderId: id,
        sessionId: id,
        rawPayload: {
          data: {
            object: {
              id: intentId,
              currency: 'huf',
              amount: 90000,
              amount_received: status === 'SUCCEEDED' ? 90000 : 0,
              status: status === 'SUCCEEDED' ? 'succeeded' : 'canceled',
              ...patch,
            },
          },
        },
      },
    } as any);
  const held = () => {
    expect(count()).toBe(1);
    expect(orders.get(id).status).toBe('PENDING');
    expect(reservations.has(id)).toBe(true);
    expect(decrement).not.toHaveBeenCalled();
  };
  const released = () => {
    expect(count()).toBe(0);
    expect(orders.get(id)).toMatchObject({
      status: 'CANCELLED',
      couponId: ca,
      couponReleaseState: 'RELEASED',
      couponCode: 'LAST',
      discountAmount: 100,
      total: 900,
    });
    expect(decrement).toHaveBeenCalledTimes(1);
  };
  it('CL-01 consumption returns immutable coupon identity', async () => {
    expect(await consume()).toMatchObject({ couponId: ca, couponCode: 'LAST' });
  });
  it.each(['cash', 'card'])(
    'CL-02 %s checkout persists coupon identity',
    async (method) => {
      const r = await checkout(keyA, pa, method);
      expect(r).toMatchObject({
        couponId: ca,
        couponReleaseState: null,
        couponCode: 'LAST',
        discountAmount: 100,
        total: 900,
      });
      expect(count()).toBe(1);
    },
  );
  it('CL-03 checkout ignores forged coupon identity and release state', async () => {
    const r = await orderService.create(
      { ...dto(), couponId: cb, couponReleaseState: 'RELEASED' } as any,
      undefined,
      keyA,
    );
    expect(r).toMatchObject({ couponId: ca, couponReleaseState: null });
  });
  it('CL-04 no coupon ignores forged binding', async () => {
    const input: any = {
      ...dto(),
      couponId: cb,
      couponReleaseState: 'RELEASED',
    };
    delete input.couponCode;
    const r: any = await orderService.create(input, undefined, keyA);
    expect(r.couponId ?? null).toBe(null);
    expect(r.couponReleaseState ?? null).toBe(null);
    expect(count()).toBe(0);
  });
  it('CL-05 replay preserves identity and consumes once', async () => {
    const r = await Promise.all([checkout(), checkout()]);
    expect(r[0].id).toBe(r[1].id);
    expect(r[1]).toMatchObject({ couponId: ca });
    expect(count()).toBe(1);
  });
  it('CL-06 cash cancellation releases exactly once with scoped lock', async () => {
    seed();
    await cancel();
    released();
    expect(read).toHaveBeenCalledWith(
      { where: { id: ca, storeId: a }, lock: { mode: 'pessimistic_write' } },
      true,
    );
    expect(decrement).toHaveBeenCalledWith(
      Coupon,
      { id: ca, storeId: a },
      'usedCount',
      1,
    );
    await cancel(admin);
    released();
  });
  it('CL-07 cancelled coupon slot becomes available again', async () => {
    seed();
    await cancel();
    expect((await consume()).discountAmount).toBe(100);
    expect(count()).toBe(1);
  });
  it('CL-08 cash deletion before fulfillment releases coupon', async () => {
    seed();
    await orderService.remove(id, owner);
    expect(orders.has(id)).toBe(false);
    expect(count()).toBe(0);
    expect(decrement).toHaveBeenCalledTimes(1);
  });
  it('CL-09 deleting already cancelled order does not release twice', async () => {
    seed();
    await cancel();
    await orderService.remove(id, owner);
    expect(orders.has(id)).toBe(false);
    expect(count()).toBe(0);
    expect(decrement).toHaveBeenCalledTimes(1);
  });
  it.each(['SHIPPED', 'DELIVERED'])(
    'CL-10 completed %s deletion retains historical consumption',
    async (status) => {
      seed({ status });
      await orderService.remove(id, admin);
      expect(count()).toBe(1);
      expect(decrement).not.toHaveBeenCalled();
    },
  );
  it('CL-11 legacy coupon code alone never releases by name', async () => {
    seed({ couponId: null });
    await cancel();
    expect(count()).toBe(1);
    expect(decrement).not.toHaveBeenCalled();
  });
  it('CL-12 renamed coupon is released by original identity', async () => {
    seed();
    coupons.get(ca).code = 'RENAMED';
    await cancel();
    released();
  });
  it('CL-13 deleted coupon and reused code never decrement replacement', async () => {
    seed();
    coupons.delete(ca);
    const replacement = { ...fixture(cb, a), usedCount: 1 };
    coupons.set(cb, replacement);
    await cancel();
    expect(count(cb)).toBe(1);
    expect(decrement).not.toHaveBeenCalled();
    expect(orders.get(id).couponReleaseState).toBe('UNAVAILABLE');
  });
  it('CL-14 foreign coupon binding never mutates other tenant', async () => {
    seed({ couponId: cb });
    coupons.get(cb).usedCount = 1;
    await cancel();
    expect(count(cb)).toBe(1);
    expect(count()).toBe(1);
    expect(decrement).not.toHaveBeenCalled();
    expect(orders.get(id).couponReleaseState).toBe('UNAVAILABLE');
  });
  it('CL-15 disabled expired coupon can be released', async () => {
    seed();
    Object.assign(coupons.get(ca), { isActive: false, expiresAt: new Date(0) });
    await cancel();
    released();
  });
  it.each([0, -1, 1.5])(
    'CL-16 corrupt counter %s blocks release without underflow',
    async (n) => {
      seed();
      coupons.get(ca).usedCount = n;
      await expect(cancel()).rejects.toBeInstanceOf(ConflictException);
      expect(orders.get(id).status).toBe('PROCESSING');
      expect(count()).toBe(n);
      expect(decrement).not.toHaveBeenCalled();
    },
  );
  it.each([{ n: 0 }, { n: 2 }, { n: undefined }])(
    'CL-17 unexpected decrement result %p rolls back',
    async ({ n }) => {
      seed();
      decrementAffected = n;
      await expect(cancel()).rejects.toBeInstanceOf(ConflictException);
      expect(count()).toBe(1);
      expect(orders.get(id).status).toBe('PROCESSING');
    },
  );
  it('CL-18 decrement failure rolls back cancellation', async () => {
    seed();
    failDecrement = true;
    await expect(cancel()).rejects.toThrow('decrement failed');
    expect(orders.get(id).status).toBe('PROCESSING');
    expect(count()).toBe(1);
  });
  it('CL-19 status write failure rolls back decrement', async () => {
    seed();
    failUpdate = true;
    await expect(cancel()).rejects.toBeInstanceOf(ConflictException);
    expect(count()).toBe(1);
    expect(orders.get(id).status).toBe('PROCESSING');
    expect(audit.record).not.toHaveBeenCalled();
  });
  it('CL-20 failed cash deletion rolls back decrement', async () => {
    seed();
    failDelete = true;
    await expect(orderService.remove(id, owner)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(count()).toBe(1);
    expect(orders.has(id)).toBe(true);
  });
  it('CL-21 failed cash cancellation commit rolls back all writes', async () => {
    seed();
    failCommit = true;
    await expect(cancel()).rejects.toThrow('commit failed');
    expect(count()).toBe(1);
    expect(orders.get(id).status).toBe('PROCESSING');
    expect(audit.record).not.toHaveBeenCalled();
  });
  it('CL-22 concurrent cancel and delete release at most once', async () => {
    seed();
    await Promise.allSettled([cancel(), orderService.remove(id, owner)]);
    expect(count()).toBe(0);
    expect(decrement).toHaveBeenCalledTimes(1);
  });
  it('CL-23 foreign merchant cannot release', async () => {
    seed();
    await expect(
      cancel({ userId: 'foreign', role: 'store_owner' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(count()).toBe(1);
    expect(decrement).not.toHaveBeenCalled();
  });
  it.each([
    { invoiceAttemptState: 'READY' },
    { invoiceProviderDocumentId: '42' },
    { invoiceDownloadUrl: 'https://example.invalid/old' },
    { invoicePaymentMethod: 'cash' },
  ])('CL-24 invoice evidence %p blocks release', async (patch) => {
    seed(patch);
    await expect(cancel()).rejects.toBeInstanceOf(ConflictException);
    expect(count()).toBe(1);
    expect(orders.get(id).status).toBe('PROCESSING');
  });
  it('CL-25 retryable failed payment retains reservation', async () => {
    card();
    await event('FAILED');
    held();
  });
  it('CL-26 verified cancellation releases coupon and stock once', async () => {
    card();
    await event();
    released();
    expect(reservations.has(id)).toBe(false);
    await event();
    released();
  });
  it('CL-27 pending payment without bound intent cannot cancel new coupon order', async () => {
    card({ stripePaymentIntentId: null });
    await expect(event()).rejects.toBeInstanceOf(BadRequestException);
    held();
  });
  it.each([
    { id: 'pi_wrong' },
    { amount_received: 1 },
    { currency: 'eur' },
    { amount: 1 },
    { status: 'processing' },
  ])('CL-28 inconsistent cancellation %p retains coupon', async (patch) => {
    card();
    await expect(event('CANCELLED', patch)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    held();
  });
  it('CL-29 successful payment retains coupon', async () => {
    card();
    await event('SUCCEEDED');
    expect(count()).toBe(1);
    expect(orders.get(id).status).toBe('PROCESSING');
    expect(decrement).not.toHaveBeenCalled();
  });
  it('CL-30 confirmed reconciliation releases coupon once', async () => {
    card();
    await reconcile();
    released();
    expect(reservations.has(id)).toBe(false);
    await reconcile();
    released();
  });
  it('CL-31 unresolved remote payment retains coupon', async () => {
    card();
    provider.retrievePaymentIntent.mockResolvedValue(
      remote({ status: 'processing' }),
    );
    await reconcile();
    held();
  });
  it('CL-32 uncertain cancellation retains coupon', async () => {
    card();
    provider.retrievePaymentIntent.mockResolvedValue(
      remote({ status: 'requires_payment_method' }),
    );
    provider.cancelPaymentIntent.mockImplementation(async () => {
      throw new Error('network');
    });
    await expect(reconcile()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    held();
  });
  it('CL-33 concurrent webhook and reconciliation release exactly once', async () => {
    card();
    await Promise.all([event(), reconcile()]);
    released();
    expect(reservations.has(id)).toBe(false);
  });
  it('CL-34 failed terminal webhook commit rolls back coupon and reservation', async () => {
    card();
    failCommit = true;
    await expect(event()).rejects.toThrow('commit failed');
    expect(count()).toBe(1);
    expect(reservations.has(id)).toBe(true);
    expect(orders.get(id).status).toBe('PENDING');
    expect(notify.sendToStores).not.toHaveBeenCalled();
    failCommit = false;
    decrement.mockClear();
    await event();
    released();
  });
  it('CL-35 failed reconciliation update rolls back coupon and reservation', async () => {
    card();
    failUpdate = true;
    await expect(reconcile()).rejects.toBeInstanceOf(ConflictException);
    expect(count()).toBe(1);
    expect(reservations.has(id)).toBe(true);
    expect(orders.get(id).status).toBe('PENDING');
  });
  it('CL-36 legacy cancellation preserves historical counter', async () => {
    card({ couponId: null });
    await event();
    expect(count()).toBe(1);
    expect(orders.get(id).status).toBe('CANCELLED');
    expect(decrement).not.toHaveBeenCalled();
  });
  it('CL-37 manual cancellation of pending card is still prohibited', async () => {
    card();
    await expect(cancel()).rejects.toBeInstanceOf(BadRequestException);
    held();
  });
  it('CL-38 deletion of pending card is still prohibited', async () => {
    card();
    await expect(orderService.remove(id, owner)).rejects.toBeInstanceOf(
      ConflictException,
    );
    held();
  });
});
