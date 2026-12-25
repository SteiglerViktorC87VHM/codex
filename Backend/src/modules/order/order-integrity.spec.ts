import { IsNull, Or, Equal } from 'typeorm';
import { BadRequestException } from '@nestjs/common';
import { OrderService } from './order.service';
import { Order } from './entities/order.entity';
import { Product } from '../product/entities/product.entity';

// Real service; database, authorization dependency and side effects are mocked.
// This file intentionally runs against both the 4/A baseline and the 4/B fix.
describe('Order field and status integrity (mock persistence)', () => {
  const owner = { userId: 'owner-a', role: 'store_owner' };
  const admin = { userId: 'admin-a', role: 'admin' };
  const orders = { findOne: jest.fn(), update: jest.fn() };
  const team = { validateStoreAccess: jest.fn() };
  const audit = { record: jest.fn() };
  const notification = { sendToUser: jest.fn(), sendStoreAlert: jest.fn() };
  const mail = { sendOrderConfirmation: jest.fn() };
  const stock = { validateStockAndHandle: jest.fn() };
  const manager = {
    query: jest.fn(),
    getRepository: () => orders,
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  };
  const db = { transaction: jest.fn() };
  let service: OrderService;
  let row: any;
  const makeDto = (extra: Record<string, any> = {}) => ({
    store_id: 'store-a',
    customerName: 'Test Customer',
    customerEmail: 'test@example.com',
    city: 'Pecs',
    address: 'Test address',
    phone: '123456',
    paymentMethod: 'cash',
    total: 1,
    items: [
      {
        product_id: 'product-a',
        product_name: 'Client name',
        quantity: 2,
        unit_price: 1,
      },
    ],
    ...extra,
  });
  beforeEach(() => {
    jest.resetAllMocks();
    row = {
      id: 'order-a',
      store_id: 'store-a',
      user_id: 'customer-a',
      status: 'PENDING',
      paymentMethod: 'cash',
      total: 4000,
      items: [],
      store: { id: 'store-a', owner: { id: owner.userId } },
    };
    orders.findOne.mockImplementation(async () => ({ ...row }));
    orders.update.mockImplementation(async (_id, changes) => {
      row = { ...row, ...changes };
      return { affected: 1 };
    });
    team.validateStoreAccess.mockResolvedValue(true);
    audit.record.mockResolvedValue(undefined);
    notification.sendToUser.mockResolvedValue(undefined);
    notification.sendStoreAlert.mockResolvedValue(undefined);
    mail.sendOrderConfirmation.mockResolvedValue(undefined);
    stock.validateStockAndHandle.mockResolvedValue(undefined);
    manager.findOne.mockImplementation(async (entity) =>
      entity === Product
        ? {
            id: 'product-a',
            name: 'Real name',
            price: 2000,
            storeId: 'store-a',
          }
        : null,
    );
    manager.create.mockImplementation((_entity, data) => ({
      ...data,
      id: 'new-order',
    }));
    manager.save.mockImplementation(async (data) => data);
    db.transaction.mockImplementation(async (callback) => callback(manager));
    service = new OrderService(
      orders as any,
      {} as any,
      mail as any,
      {} as any,
      {} as any,
      {} as any,
      db as any,
      stock as any,
      team as any,
      notification as any,
      {} as any,
      audit as any,
    );
  });
  const noUpdate = () => {
    expect(orders.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
    expect(notification.sendToUser).not.toHaveBeenCalled();
  };
  const noCreate = () => {
    expect(manager.create).not.toHaveBeenCalled();
    expect(manager.save).not.toHaveBeenCalled();
    expect(stock.validateStockAndHandle).not.toHaveBeenCalled();
  };
  it.each([
    ['OI-01', 'total', 1],
    ['OI-02', 'store_id', 'store-b'],
    ['OI-03', 'user_id', 'other'],
    ['OI-04', 'paymentMethod', 'card'],
    ['OI-05', 'items', []],
    ['OI-06', 'discountAmount', 4000],
    ['OI-07', 'couponCode', 'OTHER'],
    ['OI-08', 'invoiceNumber', 'fake'],
    ['OI-09', 'id', 'other'],
    ['OI-10', 'store', { id: 'store-b' }],
  ])('%s: rejects protected field %s before writing', async (_, key, value) => {
    await expect(
      service.update(row.id, { [String(key)]: value } as any, owner),
    ).rejects.toBeInstanceOf(BadRequestException);
    noUpdate();
  });
  it('OI-11: even admin cannot rewrite the financial snapshot', async () => {
    await expect(
      service.update(row.id, { total: 1 }, admin),
    ).rejects.toBeInstanceOf(BadRequestException);
    noUpdate();
  });
  it('OI-12: mixed valid and protected fields fail atomically before update', async () => {
    await expect(
      service.update(row.id, { phone: 'new', total: 1 }, owner),
    ).rejects.toBeInstanceOf(BadRequestException);
    noUpdate();
  });
  it('OI-13: contact edits still work and are audited', async () => {
    const contact = {
      customerName: 'New name',
      customerEmail: 'new@example.com',
      city: 'Pecs',
      address: 'New address',
      phone: 'new',
    };
    const result = await service.update(row.id, contact, owner);
    expect(orders.update).toHaveBeenCalledWith(
      {
        id: row.id,
        store_id: row.store_id,
        status: 'PENDING',
        paymentMethod: 'cash',
        invoiceAttemptState: IsNull(),
        invoiceNumber: IsNull(),
        invoiceProviderDocumentId: IsNull(),
        invoiceDownloadUrl: Or(IsNull(), Equal('')),
        invoiceBillingDetails: IsNull(),
      },
      contact,
    );
    expect(result).toMatchObject(contact);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ORDER_UPDATED' }),
    );
  });
  it('OI-14: cash order can move to processing with notification and audit', async () => {
    const result = await service.update(
      row.id,
      { status: 'PROCESSING' } as any,
      owner,
    );
    expect(result.status).toBe('PROCESSING');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ORDER_STATUS_CHANGED' }),
    );
    expect(notification.sendToUser).toHaveBeenCalled();
  });
  it('OI-15: processed order can be shipped', async () => {
    row.status = 'PROCESSING';
    expect(
      (await service.update(row.id, { status: 'SHIPPED' } as any, owner))
        .status,
    ).toBe('SHIPPED');
  });
  it('OI-16: admin can finish shipped paid card order', async () => {
    row.status = 'SHIPPED';
    row.paymentMethod = 'card';
    expect(
      (await service.update(row.id, { status: 'DELIVERED' } as any, admin))
        .status,
    ).toBe('DELIVERED');
  });
  it('OI-17: existing restriction on owner editing a shipped order remains', async () => {
    row.status = 'SHIPPED';
    await expect(
      service.update(row.id, { phone: 'new' }, owner),
    ).rejects.toBeInstanceOf(BadRequestException);
    noUpdate();
  });
  it('OI-18: admin may correct contact data of delivered order', async () => {
    row.status = 'DELIVERED';
    expect((await service.update(row.id, { phone: 'new' }, admin)).phone).toBe(
      'new',
    );
  });
  it.each([
    ['OI-19', 'UNKNOWN'],
    ['OI-20', null],
    ['OI-21', ''],
  ])('%s: rejects invalid status %s', async (_, status) => {
    await expect(
      service.update(row.id, { status } as any, owner),
    ).rejects.toBeInstanceOf(BadRequestException);
    noUpdate();
  });
  it('OI-22: legacy Hungarian status is normalized before persistence', async () => {
    expect(
      (
        await service.update(
          row.id,
          { status: 'FELDOLGOZAS_ALATT' } as any,
          owner,
        )
      ).status,
    ).toBe('PROCESSING');
    expect(orders.update).toHaveBeenCalledWith(
      {
        id: row.id,
        store_id: row.store_id,
        status: 'PENDING',
        paymentMethod: 'cash',
      },
      { status: 'PROCESSING' },
    );
  });
  it.each([
    ['OI-23', 'PROCESSING', 'PENDING'],
    ['OI-24', 'DELIVERED', 'PROCESSING'],
    ['OI-25', 'CANCELLED', 'PENDING'],
  ])(
    '%s: blocks backward/reopening transition %s to %s',
    async (_, from, to) => {
      row.status = from;
      await expect(
        service.update(row.id, { status: to } as any, admin),
      ).rejects.toBeInstanceOf(BadRequestException);
      noUpdate();
    },
  );
  it.each(['PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED'])(
    'OI-26: pending card order cannot be manually moved to %s',
    async (status) => {
      row.paymentMethod = 'card';
      await expect(
        service.update(row.id, { status } as any, owner),
      ).rejects.toBeInstanceOf(BadRequestException);
      noUpdate();
    },
  );
  it('OI-27: pending card order contact edit is still permitted', async () => {
    row.paymentMethod = 'card';
    expect((await service.update(row.id, { phone: 'new' }, owner)).phone).toBe(
      'new',
    );
  });
  it('OI-28: processed card order may be shipped', async () => {
    row.paymentMethod = 'card';
    row.status = 'PROCESSING';
    expect(
      (await service.update(row.id, { status: 'SHIPPED' } as any, owner))
        .status,
    ).toBe('SHIPPED');
  });
  it('OI-29: processed card order cannot be cancelled through generic PATCH', async () => {
    row.paymentMethod = 'card';
    row.status = 'PROCESSING';
    await expect(
      service.update(row.id, { status: 'CANCELLED' } as any, owner),
    ).rejects.toBeInstanceOf(BadRequestException);
    noUpdate();
  });
  it('OI-30: existing cash cancellation remains available', async () => {
    expect(
      (await service.update(row.id, { status: 'CANCELLED' } as any, owner))
        .status,
    ).toBe('CANCELLED');
  });
  it('OI-31: empty patch is rejected before writing', async () => {
    await expect(service.update(row.id, {}, owner)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    noUpdate();
  });
  it('OI-32: legacy checkout cash status maps to actual database enum and authoritative price remains', async () => {
    const result = await service.create(
      makeDto({ status: 'FELDOLGOZAS_ALATT' }) as any,
    );
    expect(result).toMatchObject({
      status: 'PROCESSING',
      paymentMethod: 'cash',
      total: 4000,
    });
    expect(manager.create).toHaveBeenCalledWith(
      Order,
      expect.objectContaining({ status: 'PROCESSING' }),
    );
    expect(stock.validateStockAndHandle).toHaveBeenCalledWith(
      'product-a',
      2,
      manager,
      true,
      undefined,
      expect.any(Function),
    );
  });
  it('OI-33: public create cannot choose completed cash status', async () => {
    expect(
      (await service.create(makeDto({ status: 'DELIVERED' }) as any)).status,
    ).toBe('PROCESSING');
  });
  it('OI-34: public create cannot choose a paid/processing card status', async () => {
    const result = await service.create(
      makeDto({ paymentMethod: 'card', status: 'PROCESSING' }) as any,
    );
    expect(result).toMatchObject({
      status: 'PENDING',
      paymentMethod: 'card',
      total: 4000,
    });
    expect(stock.validateStockAndHandle).toHaveBeenCalledWith(
      'product-a',
      2,
      manager,
      false,
    );
  });
  it('OI-35: regular card checkout remains pending', async () => {
    expect(
      (
        await service.create(
          makeDto({ paymentMethod: 'card', status: 'PENDING' }) as any,
        )
      ).status,
    ).toBe('PENDING');
  });
  it('OI-36: omitted payment method follows cash default consistently', async () => {
    const result = await service.create(
      makeDto({ paymentMethod: undefined }) as any,
    );
    expect(result).toMatchObject({
      paymentMethod: 'cash',
      status: 'PROCESSING',
    });
    expect(stock.validateStockAndHandle).toHaveBeenCalledWith(
      'product-a',
      2,
      manager,
      true,
      undefined,
      expect.any(Function),
    );
  });
  it.each(['unsupported', '', null])(
    'OI-37: unsupported payment method %s fails before transaction',
    async (paymentMethod) => {
      await expect(
        service.create(makeDto({ paymentMethod }) as any),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(db.transaction).not.toHaveBeenCalled();
      noCreate();
    },
  );
});
