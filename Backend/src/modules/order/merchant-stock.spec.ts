import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { ProductService } from '../product/product.service';
import { Product } from '../product/entities/product.entity';
import { ProductReservation } from '../product/entities/product-reservation.entity';
import { OrderService } from './order.service';

// SQL is inspected, not executed; commit/rollback and row snapshots are simulated.
describe('Merchant stock mutations (mock persistence)', () => {
  const id = 'p-a',
    storeId = 'store-a',
    actor = { userId: 'owner-a', role: 'store_owner' },
    admin = { userId: 'admin-a', role: 'admin' };
  let service: ProductService,
    row: any,
    holds: any[],
    pending: boolean,
    inTx: boolean,
    failCommit: boolean;
  const manager = {
    transaction: jest.fn(),
    findOne: jest.fn(),
    save: jest.fn(),
    remove: jest.fn(),
    query: jest.fn(),
  };
  const repo = {
    manager,
    findOne: jest.fn(),
    save: jest.fn(),
    remove: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
  };
  const stores = { findOne: jest.fn() },
    cats = { create: jest.fn(), remove: jest.fn() },
    cache = { del: jest.fn() },
    audit = { record: jest.fn() };
  const update = (
    body: any,
    who: any = actor,
    scope: string | undefined = storeId,
  ) => service.update(id, body, who, scope);
  const remove = (who: any = actor, scope: string | undefined = storeId) =>
    service.remove(id, who, scope);
  const noMutation = () => {
    expect(manager.save).not.toHaveBeenCalled();
    expect(manager.remove).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.remove).not.toHaveBeenCalled();
    expect(cache.del).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  };
  const hold = (
    quantity: number,
    expired = false,
    pendingCard = false,
    productId = id,
  ) => ({ quantity, expired, pendingCard, productId });
  beforeEach(() => {
    jest.resetAllMocks();
    row = {
      id,
      name: 'Product A',
      price: 2000,
      stock: 10,
      storeId,
      store: { id: storeId, owner: { id: actor.userId } },
      category: { id: 'cat-a', name: 'Category A' },
      categoryId: 'cat-a',
      images: [],
    };
    holds = [];
    pending = false;
    inTx = false;
    failCommit = false;
    const read = async () => (row ? { ...row } : null);
    const save = async (p: any) => {
      row = { ...p };
      return { ...row };
    };
    const del = async (p: any) => {
      row = null;
      return p;
    };
    repo.findOne.mockImplementation(read);
    manager.findOne.mockImplementation(read);
    repo.save.mockImplementation(save);
    manager.save.mockImplementation(save);
    repo.remove.mockImplementation(del);
    manager.remove.mockImplementation(del);
    repo.create.mockImplementation((p) => ({ ...p, id }));
    repo.count.mockResolvedValue(1);
    stores.findOne.mockResolvedValue({ id: storeId });
    cats.create.mockResolvedValue({ id: 'cat-b', name: 'New category' });
    manager.transaction.mockImplementation(async (fn) => {
      const previous = row ? { ...row } : null;
      const writesBefore =
        manager.save.mock.calls.length + manager.remove.mock.calls.length;
      inTx = true;
      try {
        const value = await fn(manager);
        if (failCommit) throw new Error('synthetic commit failure');
        return value;
      } catch (e) {
        // A read-only rejected transaction must not undo another transaction's commit.
        const writesAfter =
          manager.save.mock.calls.length + manager.remove.mock.calls.length;
        if (writesAfter > writesBefore) row = previous;
        throw e;
      } finally {
        inTx = false;
      }
    });
    manager.query.mockImplementation(async (sql, params) => {
      if (sql.includes('INSERT INTO audit_pending')) return [];
      if (sql.includes('FROM product_reservations')) {
        const protectedRows = holds.filter(
          (h) =>
            h.productId === params[0] &&
            (!h.expired ||
              (sql.includes("o.status = 'PENDING'") && h.pendingCard)),
        );
        return [
          {
            reserved: String(
              protectedRows.reduce((sum, h) => sum + h.quantity, 0),
            ),
            holds: String(protectedRows.length),
            min_quantity: String(
              protectedRows.length
                ? Math.min(...protectedRows.map((h) => h.quantity))
                : 1,
            ),
          },
        ];
      }
      if (sql.includes('FROM order_items')) return pending ? [{ one: 1 }] : [];
      throw new Error('Unexpected SQL');
    });
    service = new ProductService(
      cache as any,
      repo as any,
      stores as any,
      cats as any,
      {} as any,
      {} as any,
      audit as any,
    );
  });
  it('MS-01 update locks real row before loading relations and writes within transaction', async () => {
    manager.save.mockImplementation(async (p) => {
      expect(inTx).toBe(true);
      row = { ...p };
      return p;
    });
    await update({ name: 'Updated' });
    expect(manager.findOne).toHaveBeenNthCalledWith(1, Product, {
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    expect(manager.findOne).toHaveBeenNthCalledWith(2, Product, {
      where: { id },
      relations: ['store', 'store.owner', 'category'],
    });
    expect(manager.save).toHaveBeenCalledTimes(1);
    expect(repo.save).not.toHaveBeenCalled();
  });
  it('MS-02 rejects reduction below active reserved stock', async () => {
    holds = [hold(6)];
    await expect(
      update({ stock: 5, expectedStock: 10 }),
    ).rejects.toBeInstanceOf(ConflictException);
    noMutation();
  });
  it('MS-03 rejects reduction below expired unresolved card hold', async () => {
    holds = [hold(6, true, true)];
    await expect(
      update({ stock: 5, expectedStock: 10 }),
    ).rejects.toBeInstanceOf(ConflictException);
    noMutation();
  });
  it('MS-04 permits stock equal to reserved quantity', async () => {
    holds = [hold(6)];
    expect(await update({ stock: 6, expectedStock: 10 })).toMatchObject({
      stock: 6,
    });
  });
  it('MS-05 unrelated or expired orphan holds do not block valid edit', async () => {
    holds = [hold(100, true), hold(100, false, false, 'p-b')];
    expect(await update({ stock: 2, expectedStock: 10 })).toMatchObject({
      stock: 2,
    });
  });
  it('MS-06 uses parameterized product scope and protects pending card holds in SQL', async () => {
    await update({ stock: 9, expectedStock: 10 });
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('r.product_id = $1'),
      [id],
    );
    const sql = manager.query.mock.calls[0][0];
    expect(sql).toContain('o.id::text = r.session_id');
    expect(sql).toContain(
      `o."paymentMethod" = 'card' AND o.status = 'PENDING'`,
    );
  });
  it('MS-07 rejects stale absolute stock after a purchase', async () => {
    row.stock = 7;
    await expect(
      update({ stock: 12, expectedStock: 10 }),
    ).rejects.toBeInstanceOf(ConflictException);
    noMutation();
    expect(row.stock).toBe(7);
  });
  it('MS-08 stock update without expected value fails closed', async () => {
    await expect(update({ stock: 12 })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    noMutation();
  });
  it('MS-09 non-stock edit uses latest row instead of stale repository snapshot', async () => {
    row.stock = 7;
    repo.findOne.mockResolvedValue({ ...row, stock: 10 });
    await update({ name: 'New name' });
    expect(row.stock).toBe(7);
    expect(row.name).toBe('New name');
  });
  it.each([-1, 1.5, NaN, Infinity, 2147483648, null, '4'])(
    'MS-10 invalid update stock %p rejected',
    async (stock) => {
      await expect(update({ stock, expectedStock: 10 })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      noMutation();
    },
  );
  it.each([-1, 1.5, 2147483648])(
    'MS-11 invalid initial stock %p rejected before persistence',
    async (stock) => {
      await expect(
        service.create(
          storeId,
          { name: 'New', price: 1, stock, categoryName: 'New category' },
          actor,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repo.create).not.toHaveBeenCalled();
      expect(cats.create).not.toHaveBeenCalled();
    },
  );
  it('MS-12 invalid persisted reservation amount fails closed', async () => {
    holds = [hold(-1)];
    await expect(
      update({ stock: 9, expectedStock: 10 }),
    ).rejects.toBeInstanceOf(ConflictException);
    noMutation();
  });
  it('MS-13 deletes unencumbered product with lock, cache invalidation and audit', async () => {
    await remove();
    expect(manager.findOne).toHaveBeenNthCalledWith(1, Product, {
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    expect(manager.remove).toHaveBeenCalledTimes(1);
    expect(row).toBeNull();
    expect(cache.del).toHaveBeenCalledWith(`/product/store/${storeId}`);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'PRODUCT_DELETED', entityId: id }),
    );
  });
  it('MS-14 refuses deletion with active hold even for admin', async () => {
    holds = [hold(1)];
    await expect(remove(admin)).rejects.toBeInstanceOf(ConflictException);
    noMutation();
  });
  it('MS-15 refuses deletion with expired unresolved card hold', async () => {
    holds = [hold(1, true, true)];
    await expect(remove()).rejects.toBeInstanceOf(ConflictException);
    noMutation();
  });
  it('MS-16 refuses deletion before payment reservation if pending card order exists', async () => {
    pending = true;
    await expect(remove()).rejects.toBeInstanceOf(ConflictException);
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('FROM order_items'),
      [id],
    );
    noMutation();
  });
  it('MS-17 expired orphan holds do not block deletion', async () => {
    holds = [hold(1, true)];
    await expect(remove()).resolves.toMatchObject({
      message: expect.any(String),
    });
    expect(row).toBeNull();
  });
  it('MS-18 foreign tenant update and deletion still forbidden', async () => {
    await expect(
      update({ name: 'Foreign' }, actor, 'other'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(remove(actor, 'other')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    noMutation();
  });
  it('MS-19 explicit reassignment rejected rather than silently ignored', async () => {
    await expect(update({ storeId: 'other' }, admin)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    noMutation();
  });
  it('MS-20 rollback of update prevents cache invalidation and audit', async () => {
    failCommit = true;
    await expect(update({ name: 'New' })).rejects.toThrow(
      'synthetic commit failure',
    );
    expect(row.name).toBe('Product A');
    expect(cache.del).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
  it('MS-21 rollback of deletion prevents cache invalidation and audit', async () => {
    failCommit = true;
    await expect(remove()).rejects.toThrow('synthetic commit failure');
    expect(row.id).toBe(id);
    expect(cache.del).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
  it('MS-22 category cleanup runs after commit and failure does not undo deletion', async () => {
    repo.count.mockResolvedValue(0);
    cats.remove.mockImplementation(async () => {
      expect(inTx).toBe(false);
      throw new ConflictException('category reused');
    });
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(remove()).resolves.toMatchObject({
        message: expect.any(String),
      });
      expect(row).toBeNull();
      expect(audit.record).toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });
  it('MS-26 waits for simulated competing purchase lock and rejects outdated stock edit', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    manager.findOne.mockImplementation(async (_entity, options) => {
      if (options.lock?.mode === 'pessimistic_write') await gate;
      return { ...row };
    });
    const result = update({ stock: 12, expectedStock: 10 });
    // Attach the rejection handler immediately, then simulate the competing transaction committing.
    const assertion = expect(result).rejects.toBeInstanceOf(ConflictException);
    await Promise.resolve();
    row.stock = 7;
    release();
    await assertion;
    expect(row.stock).toBe(7);
    expect(manager.save).not.toHaveBeenCalled();
  });
  it('MS-27 waits for simulated purchase lock and protects newly committed reservation', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    manager.findOne.mockImplementation(async (_entity, options) => {
      if (options.lock?.mode === 'pessimistic_write') await gate;
      return { ...row };
    });
    const result = remove();
    const assertion = expect(result).rejects.toBeInstanceOf(ConflictException);
    await Promise.resolve();
    holds.push(hold(2));
    release();
    await assertion;
    expect(row.id).toBe(id);
    expect(manager.remove).not.toHaveBeenCalled();
  });
  it.each([{ price: 2500 }, { compareAtPrice: 3000 }])(
    'MS-24 rollback on required audit failure %j',
    async (patch) => {
      audit.record.mockImplementationOnce((_event, tx) => {
        expect(tx).toBe(manager);
        expect(inTx).toBe(true);
        return Promise.reject(new Error('audit rejected'));
      });
      await expect(update({ ...patch, name: 'Pending' })).rejects.toThrow(
        'audit rejected',
      );
      expect(row).toMatchObject({ name: 'Product A', price: 2000 });
      expect(cache.del).not.toHaveBeenCalled();
      expect(audit.record).toHaveBeenCalledTimes(1);
    },
  );
  it('MS-23 category reassignment within store and other edits still work', async () => {
    const updated = await update({
      categoryName: 'New category',
      price: 3000,
      description: 'Description',
    });
    expect(cats.create).toHaveBeenCalledWith(
      { name: 'New category', storeId },
      manager,
    );
    expect(updated).toMatchObject({
      price: 3000,
      description: 'Description',
      category: { id: 'cat-b' },
    });
  });
});

describe('Low-stock alerts after cash order commit (real services, mock database)', () => {
  let service: OrderService, product: any, inTx: boolean, failCommit: boolean;
  const notify = { sendStoreAlert: jest.fn(), sendToUser: jest.fn() },
    mail = { sendOrderConfirmation: jest.fn() };
  const cleanup = {
    delete: jest.fn(),
    from: jest.fn(),
    where: jest.fn(),
    execute: jest.fn(),
  };
  const sum = { select: jest.fn(), where: jest.fn(), getRawOne: jest.fn() };
  const manager = {
      findOne: jest.fn(),
      createQueryBuilder: jest.fn(),
      create: jest.fn(),
      save: jest.fn(),
    },
    db = { transaction: jest.fn() };
  const dto = {
    store_id: 'store-a',
    paymentMethod: 'cash',
    total: 1,
    customerName: 'Test',
    customerEmail: 'test@example.invalid',
    phone: '123456',
    city: 'Pecs',
    address: 'Test',
    items: [
      { product_id: 'p-a', quantity: 1, unit_price: 1, product_name: 'client' },
    ],
  };
  beforeEach(() => {
    jest.resetAllMocks();
    product = {
      id: 'p-a',
      name: 'Product A',
      stock: 1,
      price: 2000,
      storeId: 'store-a',
      store: { id: 'store-a' },
    };
    inTx = false;
    failCommit = false;
    cleanup.delete.mockReturnValue(cleanup);
    cleanup.from.mockReturnValue(cleanup);
    cleanup.where.mockReturnValue(cleanup);
    cleanup.execute.mockResolvedValue({ affected: 0 });
    sum.select.mockReturnValue(sum);
    sum.where.mockReturnValue(sum);
    sum.getRawOne.mockResolvedValue({ totalReserved: '0' });
    manager.createQueryBuilder.mockImplementation((entity) =>
      entity === ProductReservation ? sum : cleanup,
    );
    manager.findOne.mockImplementation(async (entity) =>
      entity === Product ? { ...product } : null,
    );
    manager.create.mockImplementation((_entity, data) => ({
      ...data,
      id: 'order-a',
    }));
    manager.save.mockImplementation(async (row) => {
      if (row.id === 'p-a') product = { ...row };
      return row;
    });
    db.transaction.mockImplementation(async (fn) => {
      const snapshot = { ...product };
      inTx = true;
      try {
        const result = await fn(manager);
        if (failCommit) throw new Error('synthetic commit failure');
        return result;
      } catch (e) {
        product = snapshot;
        throw e;
      } finally {
        inTx = false;
      }
    });
    mail.sendOrderConfirmation.mockResolvedValue(undefined);
    notify.sendStoreAlert.mockResolvedValue(undefined);
    const stock = new ProductService(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      notify as any,
      {} as any,
      {} as any,
    );
    service = new OrderService(
      {} as any,
      {} as any,
      mail as any,
      {} as any,
      {} as any,
      {} as any,
      db as any,
      stock,
      {} as any,
      notify as any,
      {} as any,
      {} as any,
    );
  });
  it('MS-24 low-stock notification is emitted only after commit', async () => {
    const phases: boolean[] = [];
    notify.sendStoreAlert.mockImplementation(async (...args: any[]) => {
      if (args[3] === 'LOW_STOCK') phases.push(inTx);
    });
    await service.create(dto as any);
    expect(phases).toEqual([false]);
    expect(product.stock).toBe(0);
  });
  it('MS-25 failed commit restores simulated stock and emits no low-stock notification', async () => {
    failCommit = true;
    await expect(service.create(dto as any)).rejects.toThrow(
      'synthetic commit failure',
    );
    expect(product.stock).toBe(1);
    expect(notify.sendStoreAlert).not.toHaveBeenCalled();
  });
});
