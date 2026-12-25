import { StoreAccessService } from './store-access.service';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { StoreTeamService } from './store-team.service';

// Real service, mocked repositories. No database or external notification calls.
describe('Team permission delegation (mock persistence)', () => {
  const storeId = 'store-a';
  const owner = { userId: 'owner-a', role: 'store_owner' };
  const admin = { userId: 'admin-a', role: 'admin' };
  const manager = { userId: 'manager-a', role: 'user' };
  const outsider = { userId: 'outsider-a', role: 'user' };
  const invitee = {
    id: 'invitee-a',
    email: 'invitee@example.invalid',
    username: 'Invitee',
  };
  const store = { id: storeId, owner: { id: owner.userId } };
  let ownRole: any;
  let assignedRole: any;
  let roles: any;
  let members: any;
  let stores: any;
  let users: any;
  let notifications: any;
  let audit: any;
  let service: StoreTeamService;

  beforeEach(() => {
    ownRole = {
      id: 'manager-role',
      canManageTeam: true,
      canManageProducts: true,
    };
    assignedRole = {
      id: 'target-role',
      name: 'Products',
      canManageProducts: true,
    };
    roles = {
      findOne: jest.fn(async ({ where }) =>
        where.id === assignedRole.id && where.store.id === storeId
          ? assignedRole
          : null,
      ),
      create: jest.fn((data) => ({ id: 'new-role', ...data })),
      save: jest.fn(async (data) => data),
    };
    members = {
      findOne: jest.fn(async ({ where }) =>
        where.store?.id === storeId && where.user?.id === manager.userId
          ? { id: 'manager-member', role: ownRole }
          : null,
      ),
      create: jest.fn((data) => ({ id: 'new-member', ...data })),
      save: jest.fn(async (data) => data),
    };
    stores = {
      findOne: jest.fn(async ({ where }) =>
        where.id === storeId ? store : null,
      ),
    };
    users = { findOne: jest.fn().mockResolvedValue(invitee) };
    notifications = { sendToStores: jest.fn().mockResolvedValue(undefined) };
    audit = { record: jest.fn().mockResolvedValue(undefined) };
    for (const repo of [roles, members])
      Object.assign(repo, {
        manager: {
          transaction: async (work: (tx: unknown) => Promise<unknown>) =>
            work({ query: jest.fn(), getRepository: () => repo }),
        },
      });
    service = new StoreTeamService(
      roles,
      members,
      stores,
      users,
      notifications,
      audit,
      new StoreAccessService(stores, members),
    );
  });

  const dto = () => ({ name: 'Products', canManageProducts: true });
  const invitation = () => ({ email: invitee.email, roleId: assignedRole.id });
  function noRoleWrite() {
    expect(roles.create).not.toHaveBeenCalled();
    expect(roles.save).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  }
  function noMemberWrite() {
    expect(members.create).not.toHaveBeenCalled();
    expect(members.save).not.toHaveBeenCalled();
    expect(notifications.sendToStores).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  }

  it('TEAM-01: owner can create any store role', async () => {
    const result = await service.createRole(
      storeId,
      { name: 'Full', canManageTeam: true, canManageStore: true },
      owner,
    );
    expect(result).toMatchObject({
      name: 'Full',
      canManageStore: true,
      store: { id: storeId },
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'STORE_ROLE_CREATED', storeId }),
    );
  });
  it('TEAM-02: platform admin can create any store role', async () => {
    await expect(
      service.createRole(
        storeId,
        { name: 'Full', canManagePlugins: true },
        admin,
      ),
    ).resolves.toMatchObject({ canManagePlugins: true });
  });
  it('TEAM-03: manager can create a role with a subset of own permissions', async () => {
    await expect(
      service.createRole(storeId, { ...dto(), canManageStore: false }, manager),
    ).resolves.toMatchObject(dto());
    expect(roles.save).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledTimes(1);
  });
  it.each([
    'canManageOrders',
    'canEditBuilder',
    'canManageAnalytics',
    'canManagePlugins',
    'canManageStore',
    'canManageCustomers',
    'canManageReviews',
  ] as const)(
    'TEAM-04: manager cannot create a role granting missing %s',
    async (permission) => {
      await expect(
        service.createRole(storeId, { ...dto(), [permission]: true }, manager),
      ).rejects.toBeInstanceOf(ForbiddenException);
      noRoleWrite();
    },
  );
  it('TEAM-05: member without team management cannot create roles', async () => {
    ownRole.canManageTeam = false;
    await expect(
      service.createRole(storeId, dto(), manager),
    ).rejects.toBeInstanceOf(ForbiddenException);
    noRoleWrite();
  });
  it('TEAM-06: nonmember cannot create roles', async () => {
    await expect(
      service.createRole(storeId, dto(), outsider),
    ).rejects.toBeInstanceOf(ForbiddenException);
    noRoleWrite();
  });
  it('TEAM-07: no actor cannot create roles', async () => {
    await expect(service.createRole(storeId, dto())).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    noRoleWrite();
  });
  it('TEAM-08: role creation rejects nonboolean permission before saving', async () => {
    await expect(
      service.createRole(
        storeId,
        { ...dto(), canManageStore: 'true' } as any,
        owner,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    noRoleWrite();
  });
  it('TEAM-09: role creation ignores caller-supplied entity fields', async () => {
    await service.createRole(
      storeId,
      {
        ...dto(),
        id: 'existing-role',
        store: { id: 'foreign' },
        members: [{ id: 'other' }],
      } as any,
      owner,
    );
    expect(roles.create).toHaveBeenCalledWith(
      expect.objectContaining({ store: { id: storeId } }),
    );
    const input = roles.create.mock.calls[0][0];
    expect(input).not.toHaveProperty('id');
    expect(input).not.toHaveProperty('members');
  });
  it('TEAM-10: owner can invite with a stronger role and notifications/audit remain', async () => {
    assignedRole.canManageStore = true;
    await expect(
      service.inviteMember(storeId, invitation(), owner),
    ).resolves.toMatchObject({ role: { id: assignedRole.id } });
    expect(notifications.sendToStores).toHaveBeenCalledWith(
      [storeId],
      expect.any(String),
      owner.userId,
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'STORE_MEMBER_INVITED', storeId }),
    );
  });
  it('TEAM-11: platform admin can invite with any same-store role', async () => {
    assignedRole.canManagePlugins = true;
    await expect(
      service.inviteMember(storeId, invitation(), admin),
    ).resolves.toMatchObject({ role: { id: assignedRole.id } });
  });
  it('audits a committed invitation when notification delivery fails', async () => {
    notifications.sendToStores.mockRejectedValueOnce(
      new Error('Synthetic enqueue failure'),
    );
    await expect(
      service.inviteMember(storeId, invitation(), owner),
    ).resolves.toMatchObject({ id: 'new-member' });
    expect(members.save).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        storeId,
        entityId: 'new-member',
        action: 'STORE_MEMBER_INVITED',
      }),
    );
  });
  it('has no invitation side effects if saving the membership fails', async () => {
    const failure = new Error('Synthetic write failure');
    members.save.mockRejectedValueOnce(failure);
    await expect(
      service.inviteMember(storeId, invitation(), owner),
    ).rejects.toBe(failure);
    expect(notifications.sendToStores).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
  it('TEAM-12: manager can invite with a subset role', async () => {
    await expect(
      service.inviteMember(storeId, invitation(), manager),
    ).resolves.toMatchObject({ role: { id: assignedRole.id } });
    expect(members.save).toHaveBeenCalledTimes(1);
  });
  it('TEAM-13: manager cannot assign a stronger existing role', async () => {
    assignedRole.canManageStore = true;
    await expect(
      service.inviteMember(storeId, invitation(), manager),
    ).rejects.toBeInstanceOf(ForbiddenException);
    noMemberWrite();
  });
  it('TEAM-14: manager can still invite without a role', async () => {
    await service.inviteMember(storeId, { email: invitee.email }, manager);
    expect(members.create).toHaveBeenCalledWith(
      expect.objectContaining({ role: undefined }),
    );
    expect(members.save).toHaveBeenCalledTimes(1);
  });
  it('TEAM-15: manager cannot invite using a foreign role', async () => {
    await expect(
      service.inviteMember(
        storeId,
        { email: invitee.email, roleId: 'foreign-role' },
        manager,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(roles.findOne).toHaveBeenCalledWith({
      where: { id: 'foreign-role', store: { id: storeId } },
    });
    noMemberWrite();
  });
  it('TEAM-16: manager cannot invite if team permission was revoked', async () => {
    ownRole.canManageTeam = false;
    await expect(
      service.inviteMember(storeId, invitation(), manager),
    ).rejects.toBeInstanceOf(ForbiddenException);
    noMemberWrite();
  });
  it('TEAM-17: nonmember cannot invite', async () => {
    await expect(
      service.inviteMember(storeId, invitation(), outsider),
    ).rejects.toBeInstanceOf(ForbiddenException);
    noMemberWrite();
  });
  it('TEAM-18: duplicate membership remains rejected', async () => {
    members.findOne.mockResolvedValueOnce({ id: 'existing-member' });
    await expect(
      service.inviteMember(storeId, invitation(), owner),
    ).rejects.toBeInstanceOf(BadRequestException);
    noMemberWrite();
  });
  it('TEAM-19: missing store remains rejected', async () => {
    await expect(
      service.createRole('missing', dto(), owner),
    ).rejects.toBeInstanceOf(NotFoundException);
    noRoleWrite();
  });
  it('TEAM-20: owner cannot be invited as team member', async () => {
    users.findOne.mockResolvedValueOnce({
      id: owner.userId,
      email: invitee.email,
    });
    await expect(
      service.inviteMember(storeId, invitation(), owner),
    ).rejects.toBeInstanceOf(BadRequestException);
    noMemberWrite();
  });
});
