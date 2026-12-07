import { BadRequestException, ConflictException } from '@nestjs/common';
import { CouponService } from './coupon.service';
import { Coupon } from './entities/coupon.entity';
import { OrderService } from '../order/order.service';
import { Order } from '../order/entities/order.entity';
import { Product } from '../product/entities/product.entity';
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

describe('Coupon consumption concurrency (real coupon/order services; simulated row locks, transactions and rollback)', () => {
  let coupons: Map<string, any>,
    orders: Map<string, any>,
    attempts: Map<string, any>,
    locks: Map<string, Promise<void>>;
  let service: CouponService, orderService: OrderService, seq: number;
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
  ].map((p) => ({ ...p, name: 'Server product', price: 1000 }));
  const prodRepo = { find: jest.fn() };
  const mail = { sendOrderConfirmation: jest.fn() },
    notify = { sendStoreAlert: jest.fn(), sendToUser: jest.fn() };
  const stock = { validateStockAndHandle: jest.fn() };
  const store = { findOne: jest.fn() },
    team = { validateStoreAccess: jest.fn() };
  const matches = (row: any, where: any) =>
    Object.entries(where).every(([k, v]) => row[k] === v);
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
      query: async (_sql: string, params: any[]) => {
        await acquire('checkout:' + params[0]);
        return [];
      },
      findOne: async (entity: any, opts: any) => {
        if (entity === Product) {
          await acquire('product:' + opts.where.id);
          return productRows.find((p) => p.id === opts.where.id) ?? null;
        }
        if (entity === Order) return orders.get(opts.where.id) ?? null;
        if (entity === CheckoutAttempt)
          return attempts.get(opts.where.keyHash) ?? null;
        return null;
      },
      create: (_entity: any, data: any) => ({ ...data }),
      save: async (row: any) => {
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
    affected = 1;
    failIncrement = failSave = failCommit = failInsert = false;
    beforeSave = beforeRemove = undefined;
    prodRepo.find.mockResolvedValue(productRows);
    store.findOne.mockResolvedValue({ id: a });
    team.validateStoreAccess.mockResolvedValue(true);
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
    orderService = new OrderService(
      {} as any,
      {} as any,
      mail as any,
      {} as any,
      {} as any,
      {} as any,
      { transaction } as any,
      stock as any,
      {} as any,
      notify as any,
      service,
      {} as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  it('CC-01 preview does not lock or consume', async () => {
    expect(
      (await service.evaluateCoupon(a, 'LAST', 1000, cart)).discountAmount,
    ).toBe(100);
    expect(read).toHaveBeenCalledWith(
      { where: { storeId: a, code: 'LAST' } },
      false,
    );
    expect(increment).not.toHaveBeenCalled();
    expect(count()).toBe(0);
  });
  it('CC-02 inactive transaction is rejected before reading', async () => {
    await expect(
      service.consumeCouponInTransaction(
        a,
        'LAST',
        1000,
        cart,
        manager(false) as any,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(read).not.toHaveBeenCalled();
    expect(count()).toBe(0);
  });
  it('CC-03 missing transaction manager is rejected', async () => {
    await expect(
      service.consumeCouponInTransaction(
        a,
        'LAST',
        1000,
        cart,
        undefined as any,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(read).not.toHaveBeenCalled();
  });
  it('CC-04 consumption requests scoped write lock before increment', async () => {
    await consume();
    expect(read).toHaveBeenCalledWith(
      {
        where: { storeId: a, code: 'LAST' },
        lock: { mode: 'pessimistic_write' },
      },
      true,
    );
    expect(read.mock.invocationCallOrder[0]).toBeLessThan(
      increment.mock.invocationCallOrder[0],
    );
  });
  it('CC-05 increment is tenant scoped', async () => {
    await consume();
    expect(increment).toHaveBeenCalledWith(
      Coupon,
      { id: ca, storeId: a },
      'usedCount',
      1,
    );
    expect(count()).toBe(1);
    expect(count(cb)).toBe(0);
  });
  it.each([{ n: 0 }, { n: undefined }, { n: 2 }])(
    'CC-06 unexpected affected count %p rejects',
    async ({ n }) => {
      affected = n;
      await expect(consume()).rejects.toBeInstanceOf(ConflictException);
      expect(count()).toBe(0);
    },
  );
  it('CC-07 sequential limit remains enforced', async () => {
    await consume();
    await expect(consume()).rejects.toBeInstanceOf(BadRequestException);
    expect(count()).toBe(1);
  });
  it('CC-08 last slot may only be consumed once by concurrent transactions', async () => {
    const r = await Promise.allSettled([consume(), consume()]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(count()).toBe(1);
  });
  it('CC-09 five concurrent requests cannot exceed two slots', async () => {
    coupons.get(ca).maxUses = 2;
    const r = await Promise.allSettled(
      Array.from({ length: 5 }, () => consume()),
    );
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(2);
    expect(count()).toBe(2);
  });
  it('CC-10 unlimited coupon counts every successful consumption', async () => {
    coupons.get(ca).maxUses = null;
    await Promise.all(Array.from({ length: 5 }, () => consume()));
    expect(count()).toBe(5);
  });
  it('CC-11 integer counter limit is rechecked under lock', async () => {
    Object.assign(coupons.get(ca), { maxUses: null, usedCount: 2147483646 });
    const r = await Promise.allSettled([consume(), consume()]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(count()).toBe(2147483647);
  });
  it('CC-12 identical codes in different tenants have independent limits', async () => {
    await Promise.all([consume(a), consume(b)]);
    expect(count()).toBe(1);
    expect(count(cb)).toBe(1);
  });
  it('CC-13 expiry during calculation is rechecked before mutation', async () => {
    const start = Date.now();
    const now = jest.spyOn(Date, 'now').mockReturnValue(start);
    coupons.get(ca).expiresAt = new Date(start + 1000);
    prodRepo.find.mockImplementation(async () => {
      now.mockReturnValue(start + 1000);
      return productRows;
    });
    await expect(consume()).rejects.toBeInstanceOf(BadRequestException);
    expect(increment).not.toHaveBeenCalled();
  });
  it('CC-14 increment failure aborts', async () => {
    failIncrement = true;
    await expect(consume()).rejects.toThrow('increment failed');
    expect(count()).toBe(0);
  });
  it('CC-15 management update uses same row lock and transaction repository', async () => {
    await patch({ discountValue: 20 });
    expect(read).toHaveBeenCalledWith(
      { where: { id: ca, storeId: a }, lock: { mode: 'pessimistic_write' } },
      true,
    );
    expect(writes).toHaveBeenCalledWith(
      expect.objectContaining({ discountValue: 20 }),
      true,
    );
  });
  it('CC-16 management delete uses same row lock and transaction repository', async () => {
    await service.remove(a, ca, owner);
    expect(read).toHaveBeenCalledWith(
      { where: { id: ca, storeId: a }, lock: { mode: 'pessimistic_write' } },
      true,
    );
    expect(deletes).toHaveBeenCalledWith(
      expect.objectContaining({ id: ca, storeId: a }),
      true,
    );
  });
  async function raceEdit(data: any) {
    const g = gate();
    beforeSave = g.wait;
    const edit = patch(data);
    await g.entered;
    const redemption = consume();
    const observed = Promise.allSettled([edit, redemption]);
    try {
      await tick();
    } finally {
      g.release();
    }
    return observed;
  }
  it('CC-17 concurrent merchant update cannot reset incremented counter', async () => {
    const r = await raceEdit({ discountValue: 20 });
    expect(r.every((x) => x.status === 'fulfilled')).toBe(true);
    expect(count()).toBe(1);
  });
  it('CC-18 disable holding row lock is visible to later redemption', async () => {
    const r = await raceEdit({ isActive: false });
    expect(r[0].status).toBe('fulfilled');
    expect(r[1].status).toBe('rejected');
    expect(count()).toBe(0);
  });
  it('CC-19 new discount holding lock is used by later redemption', async () => {
    const r = await raceEdit({ discountValue: 20 });
    expect(r[1]).toMatchObject({
      status: 'fulfilled',
      value: { discountAmount: 200 },
    });
  });
  it('CC-20 deletion holding lock prevents later redemption', async () => {
    const g = gate();
    beforeRemove = g.wait;
    const deletion = service.remove(a, ca, owner);
    await g.entered;
    const redemption = consume();
    const observed = Promise.allSettled([deletion, redemption]);
    try {
      await tick();
    } finally {
      g.release();
    }
    const r = await observed;
    expect(r[0].status).toBe('fulfilled');
    expect(r[1].status).toBe('rejected');
    expect(coupons.has(ca)).toBe(false);
  });
  it('CC-21 consumption holding lock uses original discount and edit preserves count', async () => {
    const g = gate();
    prodRepo.find.mockImplementation(async () => {
      await g.wait();
      return productRows;
    });
    const redemption = consume();
    await g.entered;
    const edit = patch({ discountValue: 20 });
    const observed = Promise.all([redemption, edit]);
    try {
      await tick();
    } finally {
      g.release();
    }
    const [result] = await observed;
    expect(result.discountAmount).toBe(100);
    expect(count()).toBe(1);
    expect(coupons.get(ca).discountValue).toBe(20);
  });
  it('CC-22 two real checkouts with different products compete for last slot', async () => {
    const r = await Promise.allSettled([
      checkout(keyA, pa),
      checkout(keyB, pb),
    ]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(orders.size).toBe(1);
    expect(attempts.size).toBe(1);
    expect(count()).toBe(1);
    expect(notify.sendStoreAlert).toHaveBeenCalledTimes(1);
  });
  it('CC-23 same checkout key consumes once and returns original order', async () => {
    const r = await Promise.all([checkout(), checkout()]);
    expect(r[0].id).toBe(r[1].id);
    expect(count()).toBe(1);
    expect(orders.size).toBe(1);
    expect(notify.sendStoreAlert).toHaveBeenCalledTimes(1);
  });
  it.each(['save', 'commit', 'insert'])(
    'CC-24 failed checkout %s rolls back coupon and order',
    async (kind) => {
      failSave = kind === 'save';
      failCommit = kind === 'commit';
      failInsert = kind === 'insert';
      await expect(checkout()).rejects.toThrow();
      expect(count()).toBe(0);
      expect(orders.size).toBe(0);
      expect(attempts.size).toBe(0);
      expect(notify.sendStoreAlert).not.toHaveBeenCalled();
      failSave = failCommit = failInsert = false;
      await checkout();
      expect(count()).toBe(1);
    },
  );
  it.each(['cash', 'card'])(
    'CC-25 normal %s checkout preserves authoritative amounts and invoice eligibility',
    async (method) => {
      const r = await checkout(keyA, pa, method);
      expect(r).toMatchObject({
        total: 900,
        discountAmount: 100,
        couponCode: 'LAST',
        status: method === 'cash' ? 'PROCESSING' : 'PENDING',
        items: [{ unit_price: 1000, quantity: 1, invoiceEligibleUnits: 1 }],
      });
      expect(count()).toBe(1);
    },
  );
});
