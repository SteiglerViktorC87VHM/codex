import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ProductService } from '../product/product.service';
import { Product } from '../product/entities/product.entity';
import { ProductReservation } from '../product/entities/product-reservation.entity';
import { OrderService } from './order.service';
import { Order } from './entities/order.entity';

// This model is not PostgreSQL. Independent simulated transactions serialize ONLY
// if the application requests a row lock. SQL predicates are inspected, not executed.
describe('Stock concurrency (mock persistence and explicit simulated row locks)', () => {
  let service: ProductService;
  let products: Map<string, any>;
  let holds: any[];
  let tails: Map<string, Promise<void>>;
  let sumOverride: string | undefined;
  const notify = { sendStoreAlert: jest.fn() };
  const settings = { getSettings: jest.fn() };
  beforeEach(() => {
    jest.resetAllMocks();
    products = new Map(
      ['p-a', 'p-b'].map((id) => [
        id,
        {
          id,
          name: id,
          stock: 1,
          storeId: 'store-a',
          store: { id: 'store-a' },
        },
      ]),
    );
    holds = [];
    tails = new Map();
    sumOverride = undefined;
    settings.getSettings.mockResolvedValue({ cart_reservation_minutes: 20 });
    notify.sendStoreAlert.mockResolvedValue(undefined);
    service = new ProductService(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      notify as any,
      settings as any,
      {} as any,
    );
  });
  function transaction() {
    const releases: (() => void)[] = [];
    const owned = new Set<string>();
    let cleanupSql = '',
      cleanupParams: any,
      sumId: string;
    const cleanup = {
      delete: jest.fn(),
      from: jest.fn(),
      where: jest.fn(),
      execute: jest.fn(),
    };
    cleanup.delete.mockReturnValue(cleanup);
    cleanup.from.mockReturnValue(cleanup);
    cleanup.where.mockImplementation((sql, params) => {
      cleanupSql = sql;
      cleanupParams = params;
      return cleanup;
    });
    cleanup.execute.mockImplementation(async () => {
      holds = holds.filter(
        (h) =>
          !h.expired ||
          h.pendingCard ||
          (cleanupSql.includes('product_id = :productId') &&
            h.product.id !== cleanupParams?.productId),
      );
      return { affected: 0 };
    });
    const sum = { select: jest.fn(), where: jest.fn(), getRawOne: jest.fn() };
    sum.select.mockReturnValue(sum);
    sum.where.mockImplementation((_sql, params) => {
      sumId = params.productId;
      return sum;
    });
    sum.getRawOne.mockImplementation(async () => ({
      totalReserved:
        sumOverride ??
        String(
          holds
            .filter((h) => h.product.id === sumId)
            .reduce((n, h) => n + h.quantity, 0),
        ),
    }));
    const manager = {
      findOne: jest.fn(),
      createQueryBuilder: jest.fn(),
      create: jest.fn(),
      save: jest.fn(),
    };
    manager.findOne.mockImplementation(async (_entity, options) => {
      const id = options.where.id;
      if (options.lock?.mode === 'pessimistic_write' && !owned.has(id)) {
        const previous = tails.get(id) ?? Promise.resolve();
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        tails.set(
          id,
          previous.then(() => gate),
        );
        await previous;
        owned.add(id);
        releases.push(release);
      }
      const product = products.get(id);
      return product ? { ...product } : null;
    });
    manager.createQueryBuilder.mockImplementation((entity) =>
      entity === ProductReservation ? sum : cleanup,
    );
    manager.create.mockImplementation((_entity, data) => ({ ...data }));
    manager.save.mockImplementation(async (row) => {
      if (row.session_id) holds.push({ ...row });
      else products.set(row.id, { ...row });
      return row;
    });
    const run = async (
      id = 'p-a',
      quantity = 1,
      cash = true,
      session?: string,
    ) => {
      try {
        return await service.validateStockAndHandle(
          id,
          quantity,
          manager as any,
          cash,
          session,
        );
      } finally {
        for (const release of releases.reverse()) release();
      }
    };
    return { run, manager, cleanup, sum };
  }
  const assertOne = (results: PromiseSettledResult<any>[]) => {
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const failures = results.filter(
      (r) => r.status === 'rejected',
    ) as PromiseRejectedResult[];
    expect(failures).toHaveLength(1);
    expect(failures[0].reason).toBeInstanceOf(BadRequestException);
  };
  it('SC-01 locks product before cleanup and reserved stock SUM, without a joined row lock', async () => {
    const tx = transaction();
    await tx.run();
    expect(tx.manager.findOne).toHaveBeenCalledWith(Product, {
      where: { id: 'p-a' },
      lock: { mode: 'pessimistic_write' },
    });
    expect(tx.manager.findOne.mock.invocationCallOrder[0]).toBeLessThan(
      tx.cleanup.execute.mock.invocationCallOrder[0],
    );
    expect(tx.cleanup.execute.mock.invocationCallOrder[0]).toBeLessThan(
      tx.sum.getRawOne.mock.invocationCallOrder[0],
    );
  });
  it('SC-02 cash vs cash: only one transaction can buy the final item', async () => {
    const results = await Promise.allSettled([
      transaction().run(),
      transaction().run(),
    ]);
    assertOne(results);
    expect(products.get('p-a').stock).toBe(0);
    expect(holds).toHaveLength(0);
  });
  it('SC-03 card vs card: only one order can reserve the final item', async () => {
    const results = await Promise.allSettled([
      transaction().run('p-a', 1, false, 'order-a'),
      transaction().run('p-a', 1, false, 'order-b'),
    ]);
    assertOne(results);
    expect(products.get('p-a').stock).toBe(1);
    expect(holds).toHaveLength(1);
  });
  it.each([true, false])(
    'SC-04 mixed cash/card, cash first = %s: final item cannot be sold twice',
    async (cashFirst) => {
      const a = transaction(),
        b = transaction();
      const results = await Promise.allSettled([
        a.run('p-a', 1, cashFirst, cashFirst ? undefined : 'order-a'),
        b.run('p-a', 1, !cashFirst, cashFirst ? 'order-b' : undefined),
      ]);
      assertOne(results);
      expect(
        products.get('p-a').stock - holds.reduce((n, h) => n + h.quantity, 0),
      ).toBe(0);
    },
  );
  it('SC-05 separate products can both be purchased', async () => {
    await expect(
      Promise.all([transaction().run('p-a'), transaction().run('p-b')]),
    ).resolves.toHaveLength(2);
    expect(products.get('p-a').stock).toBe(0);
    expect(products.get('p-b').stock).toBe(0);
  });
  it('SC-06 cleanup is scoped to locked product, leaves another product untouched', async () => {
    holds = [{ product: { id: 'p-b' }, quantity: 1, expired: true }];
    const tx = transaction();
    await tx.run();
    expect(tx.cleanup.where).toHaveBeenCalledWith(
      expect.stringContaining('product_id = :productId'),
      { productId: 'p-a' },
    );
    expect(holds).toHaveLength(1);
  });
  it('SC-07 preserves expired unresolved pending card reservation', async () => {
    holds = [
      { product: { id: 'p-a' }, quantity: 1, expired: true, pendingCard: true },
    ];
    const tx = transaction();
    await expect(tx.run()).rejects.toBeInstanceOf(BadRequestException);
    expect(holds).toHaveLength(1);
    expect(tx.manager.save).not.toHaveBeenCalled();
  });
  it('SC-08 missing product fails before any cleanup', async () => {
    const tx = transaction();
    await expect(tx.run('missing')).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.cleanup.execute).not.toHaveBeenCalled();
  });
  it.each(['NaN', '-1', '1.5', '9007199254740992'])(
    'SC-09 rejects corrupt reserved count %s',
    async (value) => {
      sumOverride = value;
      const tx = transaction();
      await expect(tx.run()).rejects.toBeInstanceOf(BadRequestException);
      expect(tx.manager.save).not.toHaveBeenCalled();
    },
  );
  it('SC-10 unsafe quantity is rejected before any database access', async () => {
    const tx = transaction();
    await expect(
      tx.run('p-a', Number.MAX_SAFE_INTEGER + 1),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.manager.findOne).not.toHaveBeenCalled();
    expect(tx.manager.createQueryBuilder).not.toHaveBeenCalled();
  });
  it('SC-11 invalid stored stock fails closed', async () => {
    products.get('p-a').stock = NaN;
    const tx = transaction();
    await expect(tx.run()).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.manager.save).not.toHaveBeenCalled();
  });
  it('SC-12 low-stock notification still uses persisted store ID without relation', async () => {
    delete products.get('p-a').store;
    await transaction().run();
    expect(notify.sendStoreAlert).toHaveBeenCalledWith(
      ['store-a'],
      expect.any(String),
      undefined,
      'LOW_STOCK',
    );
  });
});

describe('Order stock acquisition order (mock persistence)', () => {
  let service: OrderService;
  const manager = { findOne: jest.fn(), create: jest.fn(), save: jest.fn() };
  const db = { transaction: jest.fn() };
  const stock = { validateStockAndHandle: jest.fn() };
  const mail = { sendOrderConfirmation: jest.fn() },
    notify = { sendStoreAlert: jest.fn(), sendToUser: jest.fn() };
  const body = (ids: string[], paymentMethod = 'cash') => ({
    store_id: 'store-a',
    paymentMethod,
    total: 1,
    customerName: 'Test',
    customerEmail: 'test@example.invalid',
    phone: '123456',
    city: 'Pecs',
    address: 'Test',
    items: ids.map((id) => ({
      product_id: id,
      quantity: 1,
      unit_price: 1,
      product_name: 'client',
    })),
  });
  beforeEach(() => {
    jest.resetAllMocks();
    manager.findOne.mockImplementation(async (entity, opts) =>
      entity === Product
        ? {
            id: opts.where.id,
            storeId: 'store-a',
            name: opts.where.id,
            price: 2000,
          }
        : null,
    );
    manager.create.mockImplementation((_e, row) => ({ ...row, id: 'order-a' }));
    manager.save.mockImplementation(async (row) => row);
    db.transaction.mockImplementation((fn) => fn(manager));
    stock.validateStockAndHandle.mockResolvedValue(undefined);
    mail.sendOrderConfirmation.mockResolvedValue(undefined);
    notify.sendStoreAlert.mockResolvedValue(undefined);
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
      notify as any,
      {} as any,
      {} as any,
    );
  });
  it.each(['cash', 'card'])(
    'SC-13 %s creation acquires product locks in consistent order before stock checks',
    async (method) => {
      const order = await service.create(body(['p-b', 'p-a'], method) as any);
      expect(manager.findOne.mock.calls).toEqual([
        [
          Product,
          { where: { id: 'p-a' }, lock: { mode: 'pessimistic_write' } },
        ],
        [
          Product,
          { where: { id: 'p-b' }, lock: { mode: 'pessimistic_write' } },
        ],
      ]);
      expect(manager.findOne.mock.invocationCallOrder[1]).toBeLessThan(
        stock.validateStockAndHandle.mock.invocationCallOrder[0],
      );
      expect(
        stock.validateStockAndHandle.mock.calls.map((c) => [c[0], c[1], c[3]]),
      ).toEqual([
        ['p-a', 1, method === 'cash'],
        ['p-b', 1, method === 'cash'],
      ]);
      expect(order.items.map((x) => x.product_id)).toEqual(['p-b', 'p-a']);
      expect(order.total).toBe(4000);
    },
  );
  it.each(['cash', 'card'])(
    'SC-14 %s duplicate product rows aggregate stock checks while preserving order lines',
    async (method) => {
      const order = await service.create(
        body(['p-a', 'p-b', 'p-a'], method) as any,
      );
      expect(
        stock.validateStockAndHandle.mock.calls.map((c) => [c[0], c[1], c[3]]),
      ).toEqual([
        ['p-a', 2, method === 'cash'],
        ['p-b', 1, method === 'cash'],
      ]);
      expect(manager.findOne).toHaveBeenCalledTimes(2);
      expect(order.items).toHaveLength(3);
      expect(order.total).toBe(6000);
    },
  );
  it('SC-15 all products verified before mutation, including foreign tenant', async () => {
    manager.findOne.mockImplementation(async (_entity, opts) => ({
      id: opts.where.id,
      storeId: opts.where.id === 'p-b' ? 'foreign' : 'store-a',
      price: 2000,
    }));
    await expect(
      service.create(body(['p-b', 'p-a']) as any),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(stock.validateStockAndHandle).not.toHaveBeenCalled();
    expect(manager.save).not.toHaveBeenCalled();
  });
  it('SC-16 stock rejection prevents order save and notifications', async () => {
    stock.validateStockAndHandle.mockRejectedValueOnce(
      new BadRequestException('no stock'),
    );
    await expect(
      service.create(body(['p-b', 'p-a']) as any),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(manager.save).not.toHaveBeenCalled();
    expect(mail.sendOrderConfirmation).not.toHaveBeenCalled();
    expect(notify.sendStoreAlert).not.toHaveBeenCalled();
  });
  it('SC-17 empty internal order fails before stock mutation', async () => {
    await expect(service.create(body([]) as any)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(stock.validateStockAndHandle).not.toHaveBeenCalled();
    expect(manager.save).not.toHaveBeenCalled();
  });
});
