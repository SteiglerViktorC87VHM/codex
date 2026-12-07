import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { UserService } from './user.service';
import { Role } from './enum/role.enum';
import { Store } from '../store/entities/store.entity';

// Real service, mocked repository/query builder. Checks query construction and response filtering,
// not the actual PostgreSQL SQL execution. No database or module startup.
describe('User listing tenant isolation (mock persistence)', () => {
  const owner = { userId: 'owner-a', role: Role.STORE_OWNER };
  const admin = { userId: 'admin-a', role: Role.ADMIN };
  let service: UserService;
  let qb: any;
  let users: any;
  let stores: any;
  beforeEach(() => {
    qb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
    };
    stores = { find: jest.fn().mockResolvedValue([{ id: 'a' }, { id: 'b' }]) };
    users = {
      createQueryBuilder: jest.fn().mockReturnValue(qb),
      manager: { getRepository: jest.fn().mockReturnValue(stores) },
    };
    service = new UserService(users, {} as any);
  });
  const expectScope = (ids: string[]) => {
    expect(qb.leftJoinAndSelect).toHaveBeenCalledWith(
      'user.stores',
      'ownedStore',
      'ownedStore.id IN (:...allowedStoreIds)',
      { allowedStoreIds: ids },
    );
    expect(qb.leftJoinAndSelect).toHaveBeenCalledWith(
      'membership.store',
      'memberStore',
      'memberStore.id IN (:...allowedStoreIds)',
      { allowedStoreIds: ids },
    );
    expect(qb.leftJoinAndSelect).toHaveBeenCalledWith(
      'membership.role',
      'storeRole',
      'memberStore.id IS NOT NULL',
    );
    expect(qb.andWhere).toHaveBeenCalledWith(
      '(ownedStore.id IS NOT NULL OR memberStore.id IS NOT NULL)',
    );
  };
  it('UL-TEN-01: admin global list remains available', async () => {
    qb.getMany.mockResolvedValue([
      { id: 'u', email: 'test@example.invalid', stores: [], storeMembers: [] },
    ]);
    expect(await service.findAll(admin)).toEqual([
      { id: 'u', email: 'test@example.invalid', stores: [], storeMembers: [] },
    ]);
    expect(stores.find).not.toHaveBeenCalled();
    expect(qb.andWhere).not.toHaveBeenCalled();
  });
  it('UL-TEN-02: admin store filter remains available', async () => {
    await service.findAll(admin, { storeId: 'a' });
    expect(qb.andWhere).toHaveBeenCalledWith(
      '(ownedStore.id = :storeId OR memberStore.id = :storeId)',
      { storeId: 'a' },
    );
    expect(stores.find).not.toHaveBeenCalled();
  });
  it('UL-TEN-03: admin search remains parameterized', async () => {
    await service.findAll(admin, { search: "test'" });
    expect(qb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('ILIKE :search'),
      { search: "%test'%" },
    );
    expect(qb.select.mock.calls[0][0]).not.toContain('user.password');
  });
  it('UL-TEN-04: owner scope uses real owned stores, not user ID', async () => {
    await service.findAll(owner);
    expect(users.manager.getRepository).toHaveBeenCalledWith(Store);
    expect(stores.find).toHaveBeenCalledWith({
      select: { id: true },
      where: { owner: { id: owner.userId } },
    });
    expectScope(['a', 'b']);
  });
  it('UL-TEN-05: owner can narrow list to one own store', async () => {
    await service.findAll(owner, { storeId: 'b' });
    expectScope(['b']);
  });
  it('UL-TEN-06: owner cannot list a foreign store', async () => {
    await expect(
      service.findAll(owner, { storeId: 'foreign' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(qb.getMany).not.toHaveBeenCalled();
  });
  it('UL-TEN-07: forged actor storeId does not alter scope', async () => {
    await service.findAll({ ...owner, storeId: 'foreign' });
    expectScope(['a', 'b']);
  });
  it('UL-TEN-08: owner without stores receives empty list', async () => {
    stores.find.mockResolvedValue([]);
    expect(await service.findAll(owner)).toEqual([]);
    expect(users.createQueryBuilder).not.toHaveBeenCalled();
  });
  it('UL-TEN-09: ordinary user cannot access protected list directly', async () => {
    await expect(
      service.findAll({ userId: 'u', role: Role.USER }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(qb.getMany).not.toHaveBeenCalled();
  });
  it('UL-TEN-10: missing actor fails closed', async () => {
    await expect(service.findAll(undefined)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(qb.getMany).not.toHaveBeenCalled();
  });
  it('UL-TEN-11: missing actor identity fails closed', async () => {
    await expect(service.findAll({ role: Role.ADMIN })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(qb.getMany).not.toHaveBeenCalled();
  });
  it('UL-TEN-12: mixed relations cannot expose foreign stores or orphan memberships', async () => {
    const ownStore = { id: 'a', name: 'Own' };
    const ownMember = { id: 'm-a', store: ownStore, role: { name: 'Allowed' } };
    const foreignStore = { id: 'foreign', name: 'Foreign' };
    const source = {
      id: 'u',
      password: 'test-hash',
      stores: [ownStore, foreignStore],
      storeMembers: [
        ownMember,
        { id: 'm-f', store: foreignStore },
        { id: 'm-orphan', store: null },
      ],
    };
    qb.getMany.mockResolvedValue([source]);
    expect(await service.findAll(owner)).toEqual([
      { id: 'u', stores: [ownStore], storeMembers: [ownMember] },
    ]);
    expect(source.storeMembers).toHaveLength(3);
  });
  it('UL-TEN-13: records with no scoped relations are not returned', async () => {
    qb.getMany.mockResolvedValue([
      { id: 'other', stores: [{ id: 'foreign' }], storeMembers: [] },
    ]);
    expect(await service.findAll(owner)).toEqual([]);
  });
  it('UL-TEN-14: owner search remains constrained and parameterized', async () => {
    await service.findAll(owner, { search: 'Test' });
    expectScope(['a', 'b']);
    expect(qb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('ILIKE :search'),
      { search: '%Test%' },
    );
  });
  it('UL-TEN-15: multiple storeId values are rejected before lookup', async () => {
    await expect(
      service.findAll(owner, { storeId: ['a', 'foreign'] as any }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(stores.find).not.toHaveBeenCalled();
  });
  it('UL-TEN-16: uppercase admin role remains supported', async () => {
    await service.findAll({ ...admin, role: 'ADMIN' });
    expect(stores.find).not.toHaveBeenCalled();
    expect(qb.getMany).toHaveBeenCalledTimes(1);
  });
});
