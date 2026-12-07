import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
  ValidationPipe,
} from '@nestjs/common';
import { CouponService } from './coupon.service';
import { CouponController } from './coupon.controller';
import { ValidateCouponDto } from './dto/validate-coupon.dto';
import { CreateOrderDto } from '../order/dto/create-order.dto';
import { In } from 'typeorm';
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

describe('Coupon preview and checkout consistency (real controller/coupon/order services; simulated persistence)', () => {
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
  const catA = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    catB = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  let productRows: any[];
  let controller: CouponController;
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
        entity === Coupon ? couponRepo : prodRepo,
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
    productRows = [
      { id: pa, storeId: a, categoryId: catA },
      { id: pb, storeId: a, categoryId: catB },
      { id: pc, storeId: b, categoryId: catB },
    ].map((p) => ({ ...p, name: 'Server product', price: 1000, stock: 10 }));
    prodRepo.find.mockImplementation(async ({ where }: any) =>
      productRows.filter(
        (p) =>
          where.id.value.includes(p.id) &&
          (where.storeId === undefined || where.storeId === p.storeId),
      ),
    );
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
    controller = new CouponController(service);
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
  const item = (productId = pa, quantity = 1, extra: any = {}) => ({
    productId,
    quantity,
    unitPrice: 1000,
    ...extra,
  });
  const preview = (items: any = [item()], extra: any = {}) =>
    controller.validate({
      storeId: a,
      code: 'LAST',
      subtotal: 1000,
      items,
      ...extra,
    } as any);
  const noWrites = () => {
    expect(increment).not.toHaveBeenCalled();
    expect(count()).toBe(0);
    expect(orders.size).toBe(0);
  };
  const order = (extra: any = {}, key: string | undefined = keyA) =>
    orderService.create({ ...dto(), ...extra } as any, undefined, key);
  const pipe = (data: any, metatype: any = ValidateCouponDto) =>
    new ValidationPipe({ whitelist: true, transform: true }).transform(data, {
      type: 'body',
      metatype,
    });
  it('CP-01 forged unit price and subtotal do not set preview amount', async () => {
    expect(
      await preview([item(pa, 1, { unitPrice: 1 })], { subtotal: 1 }),
    ).toMatchObject({ subtotal: 1000, discountAmount: 100, finalTotal: 900 });
    noWrites();
  });
  it('CP-02 forged subtotal cannot satisfy minimum order amount', async () => {
    coupons.get(ca).minOrderAmount = 1500;
    await expect(preview([item()], { subtotal: 5000 })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    noWrites();
  });
  it('CP-03 forged subtotal cannot reject otherwise eligible cart', async () => {
    coupons.get(ca).minOrderAmount = 500;
    expect(await preview([item()], { subtotal: 1 })).toMatchObject({
      subtotal: 1000,
      discountAmount: 100,
      finalTotal: 900,
    });
  });
  it('CP-04 forged category cannot grant eligibility', async () => {
    Object.assign(coupons.get(ca), { scope: 'CATEGORY', categoryId: catA });
    await expect(
      preview([item(pb, 1, { categoryId: catA })]),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
  it('CP-05 real category works even with forged client category', async () => {
    Object.assign(coupons.get(ca), { scope: 'CATEGORY', categoryId: catA });
    expect(await preview([item(pa, 1, { categoryId: catB })])).toMatchObject({
      discountAmount: 100,
      finalTotal: 900,
    });
  });
  it.each([pc, '44444444-4444-4444-8444-444444444444'])(
    'CP-06 missing or foreign product %s rejected',
    async (id) => {
      await expect(preview([item(id)])).rejects.toBeInstanceOf(
        BadRequestException,
      );
      noWrites();
    },
  );
  it('CP-07 even ineligible foreign product invalidates entire cart', async () => {
    Object.assign(coupons.get(ca), {
      scope: 'SPECIFIC_PRODUCTS',
      productIds: [pa],
    });
    await expect(
      preview([item(pa), item(pc)], { subtotal: 2000 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
  it.each([
    { label: 'missing', items: undefined },
    { label: 'null', items: null },
    { label: 'empty', items: [] },
    { label: 'null line', items: [null] },
    { label: 'malformed id', items: [item('bad')] },
    { label: 'fractional quantity', items: [item(pa, 1.5)] },
    { label: 'zero quantity', items: [item(pa, 0)] },
    { label: 'string quantity', items: [item(pa, '1' as any)] },
    { label: 'integer overflow', items: [item(pa, 2147483648)] },
    { label: '201 lines', items: Array.from({ length: 201 }, () => item()) },
    { label: 'aggregate overflow', items: [item(pa, 2147483647), item(pa, 1)] },
  ])('CP-08 invalid cart $label rejected', async ({ items }) => {
    await expect(
      controller.validate({
        storeId: a,
        code: 'LAST',
        subtotal: 1000,
        items,
      } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
    noWrites();
  });
  it.each([-1, 'NaN', null, 1.001, 100000000])(
    'CP-09 corrupt persisted product price %p rejected',
    async (price) => {
      productRows[0].price = price;
      await expect(preview()).rejects.toBeInstanceOf(BadRequestException);
    },
  );
  it('CP-10 lookup is scoped and selects only authoritative fields', async () => {
    await preview();
    expect(prodRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: In([pa]), storeId: a },
        select: { id: true, storeId: true, price: true, categoryId: true },
      }),
    );
    expect(prodRepo.find).toHaveBeenCalledTimes(1);
  });
  it('CP-11 preview is read-only and does not acquire a coupon lock', async () => {
    expect(await preview()).toMatchObject({
      valid: true,
      code: 'LAST',
      discountAmount: 100,
      finalTotal: 900,
    });
    expect(read).toHaveBeenCalledWith(
      { where: { storeId: a, code: 'LAST' } },
      false,
    );
    noWrites();
  });
  it('CP-12 decimals and nth order match actual checkout', async () => {
    productRows[0].price = '1200.50';
    productRows[1].price = '200.50';
    Object.assign(coupons.get(ca), { everyNthItem: 2 });
    const lines = [item(pa, 1), item(pb, 2), item(pa, 1)];
    const q = await preview(lines, { subtotal: 1 });
    const r = await order({
      items: lines.map((i) => ({
        product_id: i.productId,
        product_name: 'Client',
        unit_price: 1,
        quantity: i.quantity,
      })),
      expectedTotal: q.finalTotal,
    });
    expect(r).toMatchObject({
      total: q.finalTotal,
      discountAmount: q.discountAmount,
    });
    expect(r.items.map((i: any) => i.invoiceEligibleUnits)).toEqual([0, 1, 1]);
    expect(count()).toBe(1);
  });
  it('CP-13 stored price increase rejects stale expected total and rolls back usage', async () => {
    const q = await preview();
    productRows[0].price = 2000;
    await expect(order({ expectedTotal: q.finalTotal })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(count()).toBe(0);
    expect(orders.size).toBe(0);
    expect(attempts.size).toBe(0);
    expect(notify.sendStoreAlert).not.toHaveBeenCalled();
    const fresh = await preview();
    expect(await order({ expectedTotal: fresh.finalTotal })).toMatchObject({
      total: 1800,
    });
  });
  it('CP-14 discount change rejects stale expectation without creating order', async () => {
    const q = await preview();
    coupons.get(ca).discountValue = 20;
    await expect(order({ expectedTotal: q.finalTotal })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(count()).toBe(0);
    expect(orders.size).toBe(0);
  });
  it('CP-15 equal expectation succeeds with server total', async () => {
    expect(await order({ expectedTotal: 900, total: 1 })).toMatchObject({
      total: 900,
      discountAmount: 100,
    });
    expect(count()).toBe(1);
  });
  it.each([null, -1, 1.5, '900', NaN, 100000000])(
    'CP-16 malformed expected total %p rejected',
    async (expectedTotal) => {
      await expect(order({ expectedTotal })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      noWrites();
    },
  );
  it('CP-17 replay returns original total despite exhausted coupon and changed expectation', async () => {
    const first = await order({ expectedTotal: 900 });
    productRows[0].price = 5000;
    const second = await order({ expectedTotal: 4500 });
    expect(second.id).toBe(first.id);
    expect(second.total).toBe(900);
    expect(count()).toBe(1);
  });
  it('CP-18 resume-only without persisted order must never create one', async () => {
    await expect(order({ resumeOnly: true })).rejects.toBeInstanceOf(
      ConflictException,
    );
    noWrites();
    expect(attempts.size).toBe(0);
  });
  it('CP-19 resume-only recovers existing order without another redemption', async () => {
    const first = await order({ expectedTotal: 900 });
    const second = await order({ resumeOnly: true });
    expect(second.id).toBe(first.id);
    expect(count()).toBe(1);
  });
  it('CP-20 resume-only cannot recover with changed coupon or customer', async () => {
    await order();
    await expect(
      order({ resumeOnly: true, customerName: 'Different' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(count()).toBe(1);
  });
  it('CP-21 resume-only without key is rejected', async () => {
    await expect(
      orderService.create({ ...dto(), resumeOnly: true } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
    noWrites();
  });
  it('CP-22 malformed resume-only flag is rejected', async () => {
    await expect(order({ resumeOnly: 'true' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    noWrites();
  });
  it('CP-23 DTO accepts minimal authoritative-preview payload', async () => {
    const body = await pipe({
      storeId: a,
      code: 'LAST',
      items: [{ productId: pa, quantity: 1 }],
    });
    expect(await controller.validate(body)).toMatchObject({
      subtotal: 1000,
      finalTotal: 900,
    });
  });
  it('CP-24 DTO strips untrusted pricing/category fields', async () => {
    const body: any = await pipe({
      storeId: a,
      code: 'LAST',
      subtotal: 1,
      items: [item(pa, 1, { unitPrice: 1, categoryId: catB })],
    });
    expect(body.subtotal).toBeUndefined();
    expect(body.items[0].unitPrice).toBeUndefined();
    expect(body.items[0].categoryId).toBeUndefined();
    expect(await controller.validate(body)).toMatchObject({ finalTotal: 900 });
  });
  it('CP-25 DTO rejects fractional quantity', async () => {
    await expect(
      pipe({
        storeId: a,
        code: 'LAST',
        subtotal: 1000,
        items: [item(pa, 1.5)],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
  it('CP-26 DTO preserves valid expectedTotal and resumeOnly', async () => {
    const body: any = await pipe(
      { ...dto(), expectedTotal: 900, resumeOnly: true },
      CreateOrderDto,
    );
    expect(body).toMatchObject({ expectedTotal: 900, resumeOnly: true });
  });
  it('CP-27 DTO rejects null expectedTotal', async () => {
    await expect(
      pipe({ ...dto(), expectedTotal: null }, CreateOrderDto),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
  it('CP-28 expired or exhausted coupon still rejects preview', async () => {
    coupons.get(ca).usedCount = 1;
    await expect(preview()).rejects.toBeInstanceOf(BadRequestException);
    coupons.get(ca).usedCount = 0;
    coupons.get(ca).expiresAt = new Date(0);
    await expect(preview()).rejects.toBeInstanceOf(BadRequestException);
  });
});
