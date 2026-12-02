import { IsNull } from 'typeorm';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';

import { OrderService } from './order.service';
import { Order } from './entities/order.entity';
import { User } from '../user/entities/user.entity';
import { Product } from '../product/entities/product.entity';
import { ProductReservation } from '../product/entities/product-reservation.entity';

import { MailService } from '../mail/mail.service';
import { InstalledPluginService } from '../installed-plugin/installed-plugin.service';
import { ProductService } from '../product/product.service';
import { StoreAccessService } from '../store-team/store-access.service';
import { NotificationService } from '../notification/notification.service';
import { CouponService } from '../coupon/coupon.service';
import { AuditLogService } from '../audit-log/audit-log.service';

import {
  CreateOrderDto,
  OrderStatus,
} from './dto/create-order.dto';

import { Role } from '../user/enum/role.enum';

describe('OrderService', () => {
  let service: OrderService;

  const storeId = 'store-1';
  const orderId = 'order-1';

  const owner = {
    userId: 'owner-1',
    role: Role.STORE_OWNER,
  };

  const customer = {
    userId: 'customer-1',
    role: Role.USER,
  };

  const foreignUser = {
    userId: 'foreign-1',
    role: Role.USER,
  };

  const admin = {
    userId: 'admin-1',
    role: Role.ADMIN,
  };

  const orderRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };

  const mailMock = {
    sendOrderConfirmation: jest.fn(),
  };

  const productMock = {
    validateStockAndHandle: jest.fn(),
  };

  const storeTeamMock = {
    validateStoreAccess: jest.fn(),
  };

  const notificationMock = {
    sendToUser: jest.fn(),
    sendStoreAlert: jest.fn(),
  };

  const couponMock = {
    consumeCouponInTransaction: jest.fn(),
  };

  const auditMock = {
    record: jest.fn(),
  };

  const manager = {
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
  };

  const dataSourceMock = {
    transaction: jest.fn(),
  };

  const createProduct = (
    id: string,
    price: number,
    productStoreId = storeId,
  ) => ({
    id,
    name: id === 'product-1' ? 'Product A' : 'Product B',
    price,
    stock: 10,
    storeId: productStoreId,
    store: { id: productStoreId },
  });

  const createDto = (): CreateOrderDto => ({
    store_id: storeId,
    customerName: 'Test Customer',
    customerEmail: 'test@example.com',
    city: 'Pecs',
    address: 'Test address 1.',
    phone: '06301234567',
    paymentMethod: 'cash',
    total: 7000,
    items: [
      {
        product_id: 'product-1',
        product_name: 'Product A',
        quantity: 2,
        unit_price: 2000,
      },
      {
        product_id: 'product-2',
        product_name: 'Product B',
        quantity: 1,
        unit_price: 3000,
      },
    ],
  });

  const createOrder = (
    status = OrderStatus.PENDING,
  ) => ({
    id: orderId,
    store_id: storeId,
    user_id: customer.userId,
    status,
    paymentMethod: 'cash',
    total: 7000,
    customerName: 'Test Customer',
    customerEmail: 'test@example.com',
    couponCode: null,
    store: {
      id: storeId,
      owner: {
        id: owner.userId,
      },
    },
    items: createDto().items,
  });

  beforeEach(async () => {
    jest.resetAllMocks();

    // Az új szerveroldali terméklekérdezés mockja.
    manager.findOne.mockImplementation(async (entity, options) => {
      if (entity !== Product) return null;

      const id = options.where.id;
      if (id === 'product-1') return createProduct(id, 2000);
      if (id === 'product-2') return createProduct(id, 3000);
      return null;
    });

    dataSourceMock.transaction.mockImplementation(
      async (callback) => callback(manager),
    );

    manager.create.mockImplementation(
      (_entity, data) => ({
        ...data,
        id: orderId,
      }),
    );

    manager.save.mockImplementation(
      async (data) => data,
    );

    productMock.validateStockAndHandle.mockImplementation(
      async (id) => createProduct(
        id,
        id === 'product-1' ? 2000 : 3000,
      ),
    );

    mailMock.sendOrderConfirmation
      .mockResolvedValue(undefined);

    storeTeamMock.validateStoreAccess
      .mockResolvedValue(true);

    notificationMock.sendToUser
      .mockResolvedValue(undefined);

    notificationMock.sendStoreAlert
      .mockResolvedValue(undefined);

    auditMock.record.mockResolvedValue(undefined);

    orderRepo.findOne.mockResolvedValue(
      createOrder(),
    );

    orderRepo.update.mockResolvedValue({
      affected: 1,
    });

    orderRepo.delete.mockResolvedValue({
      affected: 1,
    });

    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          OrderService,
          {
            provide: getRepositoryToken(Order),
            useValue: orderRepo,
          },
          {
            provide: getRepositoryToken(User),
            useValue: {},
          },
          {
            provide: getRepositoryToken(Product),
            useValue: {},
          },
          {
            provide: getRepositoryToken(ProductReservation),
            useValue: {},
          },
          {
            provide: MailService,
            useValue: mailMock,
          },
          {
            provide: InstalledPluginService,
            useValue: {},
          },
          {
            provide: DataSource,
            useValue: dataSourceMock,
          },
          {
            provide: ProductService,
            useValue: productMock,
          },
          {
            provide: StoreAccessService,
            useValue: storeTeamMock,
          },
          {
            provide: NotificationService,
            useValue: notificationMock,
          },
          {
            provide: CouponService,
            useValue: couponMock,
          },
          {
            provide: AuditLogService,
            useValue: auditMock,
          },
        ],
      }).compile();

    service = module.get<OrderService>(OrderService);
  });

  it('UT-ORD-01: should calculate the order total and preserve order item snapshots', async () => {
    const dto = createDto();

    // Hibás kliensoldali végösszeg.
    dto.total = 1;

    const result = await service.create(dto);

    expect(dataSourceMock.transaction)
      .toHaveBeenCalledTimes(1);

    expect(productMock.validateStockAndHandle)
      .toHaveBeenCalledWith(
        'product-1',
        2,
        manager,
        true,
        undefined,
        expect.any(Function),
      );

    expect(productMock.validateStockAndHandle)
      .toHaveBeenCalledWith(
        'product-2',
        1,
        manager,
        true,
        undefined,
        expect.any(Function),
      );

    expect(manager.create).toHaveBeenCalledWith(
      Order,
      expect.objectContaining({
        total: 7000,
        discountAmount: 0,
        couponCode: null,
        items: dto.items,
      }),
    );

    expect(manager.save).toHaveBeenCalledTimes(1);

    expect(result.total).toBe(7000);
    expect(result.items).toEqual(dto.items);
  });

  it('UT-ORD-02: should validate online orders without immediate stock deduction', async () => {
    const dto = {
      ...createDto(),
      paymentMethod: 'card',
    };

    const result = await service.create(dto);

    expect(productMock.validateStockAndHandle)
      .toHaveBeenCalledWith(
        'product-1',
        2,
        manager,
        false,
      );

    expect(productMock.validateStockAndHandle)
      .toHaveBeenCalledWith(
        'product-2',
        1,
        manager,
        false,
      );

    expect(result.total).toBe(7000);
  });

  it('UT-ORD-03: should apply a coupon using the same transaction manager', async () => {
    couponMock.consumeCouponInTransaction
      .mockResolvedValue({
        couponId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        couponCode: 'TEST10',
        discountAmount: 700,
        finalTotal: 6300,
        eligibleUnitsByItem: [2, 1],
      });

    const dto = {
      ...createDto(),
      couponCode: 'TEST10',
    };

    const result = await service.create(dto);

    expect(couponMock.consumeCouponInTransaction)
      .toHaveBeenCalledWith(
        storeId,
        'TEST10',
        7000,
        [
          {
            productId: 'product-1',
            unitPrice: 2000,
            quantity: 2,
            categoryId: null,
          },
          {
            productId: 'product-2',
            unitPrice: 3000,
            quantity: 1,
            categoryId: null,
          },
        ],
        manager,
      );

    expect(result.total).toBe(6300);
    expect(result.discountAmount).toBe(700);
    expect(result.couponCode).toBe('TEST10');
  });

  it('UT-ORD-04: should stop order creation when stock validation fails', async () => {
    productMock.validateStockAndHandle
      .mockRejectedValue(
        new BadRequestException('Insufficient stock'),
      );

    await expect(
      service.create(createDto()),
    ).rejects.toThrow(BadRequestException);

    expect(manager.create).not.toHaveBeenCalled();
    expect(manager.save).not.toHaveBeenCalled();

    expect(mailMock.sendOrderConfirmation)
      .not.toHaveBeenCalled();

    expect(notificationMock.sendStoreAlert)
      .not.toHaveBeenCalled();
  });

  it('UT-ORD-05: should stop order creation when coupon validation fails', async () => {
    couponMock.consumeCouponInTransaction
      .mockRejectedValue(
        new BadRequestException('Invalid coupon'),
      );

    const dto = {
      ...createDto(),
      couponCode: 'INVALID',
    };

    await expect(
      service.create(dto),
    ).rejects.toThrow(BadRequestException);

    expect(manager.create).not.toHaveBeenCalled();
    expect(manager.save).not.toHaveBeenCalled();

    expect(mailMock.sendOrderConfirmation)
      .not.toHaveBeenCalled();
  });

  it('UT-ORD-06: should allow a customer to access their own order', async () => {
    const order = createOrder();

    orderRepo.findOne.mockResolvedValue(order);

    const result = await service.findOne(
      orderId,
      customer,
    );

    expect(result).toEqual({ ...order, store: { id: order.store.id } });

    expect(storeTeamMock.validateStoreAccess)
      .not.toHaveBeenCalled();
  });

  it('UT-ORD-07: should reject unauthorized order access', async () => {
    storeTeamMock.validateStoreAccess
      .mockRejectedValue(
        new ForbiddenException(),
      );

    await expect(
      service.findOne(orderId, foreignUser),
    ).rejects.toThrow(ForbiddenException);
  });

  it('UT-ORD-08: should check permissions against the actual store of the order', async () => {
    const result = await service.findOne(
      orderId,
      owner,
    );

    expect(storeTeamMock.validateStoreAccess)
      .toHaveBeenCalledWith(
        storeId,
        owner,
        'canManageOrders',
      );

    expect(result.id).toBe(orderId);
  });

  it('UT-ORD-09: should reject a nonexistent order', async () => {
    orderRepo.findOne.mockResolvedValue(null);

    await expect(
      service.findOne('unknown-order', customer),
    ).rejects.toThrow(NotFoundException);
  });

  it('UT-ORD-10: should prevent a store owner from modifying a delivered order', async () => {
    orderRepo.findOne.mockResolvedValue(
      createOrder(OrderStatus.DELIVERED),
    );

    await expect(
      service.update(
        orderId,
        { status: OrderStatus.PROCESSING },
        owner,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(orderRepo.update)
      .not.toHaveBeenCalled();

    expect(auditMock.record)
      .not.toHaveBeenCalled();
  });

  it('UT-ORD-11: should record status changes and notify the customer', async () => {
    const before = createOrder(
      OrderStatus.PENDING,
    );

    const after = createOrder(
      OrderStatus.PROCESSING,
    );

    orderRepo.findOne
      .mockResolvedValueOnce(before)
      .mockResolvedValueOnce(after);

    const result = await service.update(
      orderId,
      { status: OrderStatus.PROCESSING },
      owner,
    );

    expect(orderRepo.update).toHaveBeenCalledWith(
      {id:orderId,store_id:storeId,status:OrderStatus.PENDING,paymentMethod:'cash'},
      { status: OrderStatus.PROCESSING },
    );

    expect(auditMock.record).toHaveBeenCalledWith(
      expect.objectContaining({
        user: owner,
        storeId,
        action: 'ORDER_STATUS_CHANGED',
        entityType: 'order',
        entityId: orderId,
        metadata: expect.objectContaining({
          previousStatus: OrderStatus.PENDING,
          newStatus: OrderStatus.PROCESSING,
          changes: expect.objectContaining({
            status: {
              before: OrderStatus.PENDING,
              after: OrderStatus.PROCESSING,
            },
          }),
        }),
      }),
    );

    expect(notificationMock.sendToUser)
      .toHaveBeenCalledWith(
        customer.userId,
        expect.stringContaining('Feldolgozás alatt'),
        storeId,
        'ORDER_STATUS',
      );

    expect(result.status)
      .toBe(OrderStatus.PROCESSING);
  });

  it('UT-ORD-12: should prevent deletion of a delivered order by a store owner', async () => {
    orderRepo.findOne.mockResolvedValue(
      createOrder(OrderStatus.DELIVERED),
    );

    await expect(
      service.remove(orderId, owner),
    ).rejects.toThrow(BadRequestException);

    expect(orderRepo.delete)
      .not.toHaveBeenCalled();

    expect(auditMock.record)
      .not.toHaveBeenCalled();
  });

  it('UT-ORD-13: should allow an administrator to modify a delivered order', async () => {
    orderRepo.findOne
      .mockResolvedValueOnce(
        createOrder(OrderStatus.DELIVERED),
      )
      .mockResolvedValueOnce({
        ...createOrder(OrderStatus.DELIVERED),
        phone: '06309999999',
      });

    const result = await service.update(
      orderId,
      { phone: '06309999999' },
      admin,
    );

    expect(orderRepo.update).toHaveBeenCalledWith(
      orderId,
      { phone: '06309999999' },
    );

    expect(result).toHaveProperty(
      'phone',
      '06309999999',
    );
  });

  it('UT-ORD-14: should use authoritative product prices instead of client-supplied prices', async () => {
    const dto = createDto();

    // A kliens 2000 Ft helyett 1 Ft-os árat küld.
    dto.items[0].unit_price = 1;

    const result = await service.create(dto);

    expect(result.total).toBe(7000);

    expect(result.items[0].unit_price)
      .toBe(2000);
  });

  it('UT-ORD-15: should reject products belonging to another store', async () => {
    manager.findOne.mockResolvedValueOnce(
      createProduct('product-1', 2000, 'foreign-store'),
    );

    await expect(
      service.create(createDto()),
    ).rejects.toThrow(BadRequestException);

    expect(productMock.validateStockAndHandle)
      .not.toHaveBeenCalled();
    expect(manager.create).not.toHaveBeenCalled();
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('UT-ORD-16: should record successful order deletion in the audit log', async () => {
    await service.remove(orderId, owner);

    expect(orderRepo.delete)
      .toHaveBeenCalledWith({ id: orderId, store_id: storeId, status: OrderStatus.PENDING, invoiceAttemptState: IsNull(), invoiceNumber: IsNull() });

    expect(auditMock.record).toHaveBeenCalledWith(
      expect.objectContaining({
        user: owner,
        storeId,
        action: 'ORDER_DELETED',
        entityType: 'order',
        entityId: orderId,
        metadata: expect.objectContaining({
          deletedSnapshot: expect.objectContaining({
            id: orderId,
            status: OrderStatus.PENDING,
            total: 7000,
          }),
        }),
      }),
    );
  });
});
