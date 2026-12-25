import { IsNull } from 'typeorm';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { OrderService } from './order.service';
import { OrderController } from './order.controller';

// The service is real; only persistence, the store authorization dependency,
// and external side effects are replaced. No app bootstrap or database needed.
describe('Order access control (mock persistence)', () => {
  const owner = { userId: 'owner-a', role: 'store_owner' };
  const member = { userId: 'member-a', role: 'user' };
  const customer = { userId: 'customer-a', role: 'user' };
  const other = { userId: 'other', role: 'user' };
  const admin = { userId: 'admin-a', role: 'admin' };
  const makeOrder = (overrides: Record<string, any> = {}) => ({
    id: 'order-a',
    store_id: 'store-a',
    user_id: customer.userId,
    status: 'PENDING',
    total: 7000,
    items: [{ product_name: 'Test product', quantity: 1, unit_price: 7000 }],
    store: {
      id: 'store-a',
      name: 'Test store',
      owner: {
        id: owner.userId,
        username: 'Owner',
        password: 'synthetic-test-hash',
      },
    },
    ...overrides,
  });
  const orders = {
    find: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const team = { validateStoreAccess: jest.fn() };
  const audit = { record: jest.fn() };
  const notification = { sendToUser: jest.fn() };
  let service: OrderService;
  let controller: OrderController;
  beforeEach(() => {
    jest.resetAllMocks();
    orders.find.mockResolvedValue([makeOrder()]);
    orders.findOne.mockResolvedValue(makeOrder());
    orders.update.mockResolvedValue({ affected: 1 });
    orders.delete.mockResolvedValue({ affected: 1 });
    team.validateStoreAccess.mockImplementation(
      async (storeId, actor, permission) => {
        if (
          storeId === 'store-a' &&
          [owner.userId, member.userId].includes(actor?.userId) &&
          permission === 'canManageOrders'
        )
          return true;
        throw new ForbiddenException('No order management permission');
      },
    );
    audit.record.mockResolvedValue(undefined);
    notification.sendToUser.mockResolvedValue(undefined);
    service = new OrderService(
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
      notification as any,
      {} as any,
      audit as any,
    );
    controller = new OrderController(service);
  });
  const noWrites = () => {
    expect(orders.update).not.toHaveBeenCalled();
    expect(orders.delete).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
    expect(notification.sendToUser).not.toHaveBeenCalled();
  };
  // Casts allow running the very same tests against the previous signature.
  const globalList = (actor: any) => (service.findAll as any)(actor);
  it('OA-01: customer can read own order, without owner password or source mutation', async () => {
    const source = makeOrder();
    orders.findOne.mockResolvedValue(source);
    const result = await service.findOne(source.id, customer);
    expect(result.id).toBe(source.id);
    expect(result.items).toEqual(source.items);
    expect(result.store).toEqual({ id: 'store-a', name: 'Test store' });
    expect(source.store.owner.password).toBe('synthetic-test-hash');
    expect(team.validateStoreAccess).not.toHaveBeenCalled();
  });
  it('OA-02: customer read access does not authorize changing an order', async () => {
    await expect(
      service.update('order-a', { status: 'PROCESSING' } as any, customer),
    ).rejects.toBeInstanceOf(ForbiddenException);
    noWrites();
  });
  it('OA-03: customer read access does not authorize deleting an order', async () => {
    await expect(service.remove('order-a', customer)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    noWrites();
  });
  it('OA-04: owner may edit own store order; audit remains', async () => {
    await service.update('order-a', { phone: 'test-phone' }, owner);
    expect(orders.update).toHaveBeenCalledWith('order-a', {
      phone: 'test-phone',
    });
    expect(team.validateStoreAccess).toHaveBeenCalledWith(
      'store-a',
      owner,
      'canManageOrders',
    );
    expect(audit.record).toHaveBeenCalled();
  });
  it('OA-05: permitted member may remove a pending order; audit remains', async () => {
    await service.remove('order-a', member);
    expect(orders.delete).toHaveBeenCalledWith({
      id: 'order-a',
      store_id: 'store-a',
      status: 'PENDING',
      invoiceAttemptState: IsNull(),
      invoiceNumber: IsNull(),
    });
    expect(audit.record).toHaveBeenCalled();
  });
  it('OA-06: permission is checked against actual stored tenant, not actor context', async () => {
    orders.findOne.mockResolvedValue(
      makeOrder({ store_id: 'store-b', store: { id: 'store-b' } }),
    );
    const actorWithForgedStore = { ...owner, storeId: 'store-a' };
    await expect(
      service.update('order-a', { phone: 'changed' }, actorWithForgedStore),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(team.validateStoreAccess).toHaveBeenCalledWith(
      'store-b',
      expect.anything(),
      'canManageOrders',
    );
    noWrites();
  });
  it('OA-07: unrelated user cannot read another customer order', async () => {
    await expect(service.findOne('order-a', other)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
  it('OA-08: missing actor fails closed before repository access', async () => {
    await expect(service.findOne('order-a', undefined)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(orders.findOne).not.toHaveBeenCalled();
  });
  it('OA-09: guest order with absent customer ID is not an anonymous match', async () => {
    orders.findOne.mockResolvedValue(makeOrder({ user_id: undefined }));
    await expect(
      service.findOne('order-a', { role: 'user' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('OA-10: owner can manage a guest order', async () => {
    orders.findOne.mockResolvedValue(makeOrder({ user_id: null }));
    await service.update('order-a', { phone: 'test-phone' }, owner);
    expect(orders.update).toHaveBeenCalled();
  });
  it('OA-11: admin can edit a delivered order', async () => {
    orders.findOne.mockResolvedValue(makeOrder({ status: 'DELIVERED' }));
    await service.update('order-a', { phone: 'test-phone' }, admin);
    expect(orders.update).toHaveBeenCalled();
  });
  it('OA-12: owner cannot edit a delivered order', async () => {
    orders.findOne.mockResolvedValue(makeOrder({ status: 'DELIVERED' }));
    await expect(
      service.update('order-a', { phone: 'test-phone' }, owner),
    ).rejects.toBeInstanceOf(BadRequestException);
    noWrites();
  });
  it('OA-13: absent order remains 404', async () => {
    orders.findOne.mockResolvedValue(null);
    await expect(service.findOne('missing', owner)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
  it('OA-14: global list rejects non-admin before data access', async () => {
    await expect(globalList(owner)).rejects.toBeInstanceOf(ForbiddenException);
    expect(orders.find).not.toHaveBeenCalled();
  });
  it('OA-15: global list rejects missing actor', async () => {
    await expect(globalList(undefined)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(orders.find).not.toHaveBeenCalled();
  });
  it('OA-16: global admin list preserves data but hides owner password', async () => {
    const rows = await globalList(admin);
    expect(rows).toHaveLength(1);
    expect(rows[0].store.name).toBe('Test store');
    expect(rows[0].store.owner).not.toHaveProperty('password');
  });
  it('OA-17: controller forwards authenticated actor for global list', async () => {
    const spy = jest.spyOn(service, 'findAll').mockResolvedValue([]);
    await (controller.findAll as any)({ user: admin });
    expect(spy).toHaveBeenCalledWith(admin);
  });
  it('OA-18: store list denies foreign tenant before querying', async () => {
    await expect(
      service.findOrdersByStore('store-b', owner),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(orders.find).not.toHaveBeenCalled();
  });
  it('OA-19: permitted store member list remains scoped and hides password', async () => {
    const rows = await service.findOrdersByStore('store-a', member);
    expect(team.validateStoreAccess).toHaveBeenCalledWith(
      'store-a',
      member,
      'canManageOrders',
    );
    expect(orders.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { store: { id: 'store-a' } } }),
    );
    expect(rows[0].store.owner).not.toHaveProperty('password');
  });
  it('OA-20: customer list remains scoped to customer ID', async () => {
    const rows = await service.findOrdersByCustomer(customer.userId);
    expect(orders.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { user_id: customer.userId } }),
    );
    expect(rows[0].user_id).toBe(customer.userId);
  });
  it('OA-21: store list rejects missing identity even with admin role', async () => {
    await expect(
      service.findOrdersByStore('store-a', { role: 'admin' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(orders.find).not.toHaveBeenCalled();
  });
  it('OA-22: management of own order is still possible when customer is also store owner', async () => {
    orders.findOne.mockResolvedValue(makeOrder({ user_id: owner.userId }));
    await service.update('order-a', { phone: 'test-phone' }, owner);
    expect(team.validateStoreAccess).toHaveBeenCalledWith(
      'store-a',
      owner,
      'canManageOrders',
    );
    expect(orders.update).toHaveBeenCalled();
  });
});
