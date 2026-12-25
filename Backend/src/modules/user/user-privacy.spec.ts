import { StoreAccessService } from '../store-team/store-access.service';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { UserService } from './user.service';
import { Role } from './enum/role.enum';
import { StoreTeamService } from '../store-team/store-team.service';

// Deliberately instantiate the real services: no database and no onModuleInit.
describe('User and team response security (mock persistence)', () => {
  const id = 'user-a';
  const actor = { userId: id, role: Role.USER };
  let hash: string;
  let user: any;
  let users: any;
  let members: any;
  let service: UserService;
  let team: StoreTeamService;
  let member: any;
  let audit: any;

  beforeAll(async () => {
    hash = await bcrypt.hash('Original123!', 4);
  });
  beforeEach(() => {
    user = {
      id,
      email: 'test@example.invalid',
      username: 'Test',
      role: Role.USER,
      password: hash,
      stores: [],
    };
    member = { id: 'member-a', user, role: null, store: { id: 'store-a' } };
    users = {
      findOne: jest.fn().mockResolvedValue(user),
      createQueryBuilder: jest.fn(() => ({
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(user),
      })),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      existsBy: jest.fn().mockResolvedValue(false),
      create: jest.fn((data) => ({ id, ...data })),
      save: jest.fn(async (data) => data),
      remove: jest.fn(async (data) => data),
    };
    members = {
      find: jest.fn().mockResolvedValue([member]),
      findOne: jest.fn().mockResolvedValue(member),
      remove: jest.fn(async (data) => data),
    };
    audit = { record: jest.fn().mockResolvedValue(undefined) };
    service = new UserService(users, {} as any);
    for (const repo of [members])
      Object.assign(repo, {
        manager: {
          transaction: async (work: (tx: unknown) => Promise<unknown>) =>
            work({ query: jest.fn(), getRepository: () => repo }),
        },
      });
    team = new StoreTeamService(
      {} as any,
      members,
      {} as any,
      users,
      {} as any,
      audit,
      new StoreAccessService({} as any, members),
    );
  });

  it('USR-01: registration persists a hash but never returns it', async () => {
    const result = await service.create({
      email: user.email,
      password: 'Example123!',
      username: user.username,
      role: Role.STORE_OWNER,
    });
    expect(result).not.toHaveProperty('password');
    expect(result).toMatchObject({ email: user.email, role: Role.STORE_OWNER });
    expect(
      await bcrypt.compare('Example123!', users.save.mock.calls[0][0].password),
    ).toBe(true);
  });
  it('USR-02: public registration cannot grant admin role', async () => {
    await expect(
      service.create({
        email: user.email,
        password: 'Example123!',
        role: Role.ADMIN,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(users.save).not.toHaveBeenCalled();
  });
  it('USR-03: own profile does not expose hash; repository object is unchanged', async () => {
    const result = await service.findOne(id, actor);
    expect(result).not.toHaveProperty('password');
    expect(result.id).toBe(id);
    expect(user.password).toBe(hash);
  });
  it('USR-04: another ordinary user cannot read profile', async () => {
    await expect(
      service.findOne(id, { userId: 'other', role: Role.USER }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(users.findOne).not.toHaveBeenCalled();
  });
  it('USR-05: admin can read profile without hash', async () => {
    const result = await service.findOne(id, {
      userId: 'admin',
      role: Role.ADMIN,
    });
    expect(result.id).toBe(id);
    expect(result).not.toHaveProperty('password');
  });
  it('USR-06: own profile edit preserves fields and hides hash', async () => {
    const result = await service.update(
      id,
      { username: 'New name', phone: '123' },
      actor,
    );
    expect(result).toMatchObject({ username: 'New name', phone: '123' });
    expect(result).not.toHaveProperty('password');
    expect(users.save).toHaveBeenCalledWith(
      expect.objectContaining({ password: hash }),
    );
  });
  it('USR-07: profile edit cannot elevate role', async () => {
    await expect(
      service.update(id, { role: Role.ADMIN }, actor),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(users.save).not.toHaveBeenCalled();
  });
  it('USR-08: profile edit cannot bypass current password verification', async () => {
    await expect(
      service.update(id, { password: 'Replacement123!' }, actor),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(users.save).not.toHaveBeenCalled();
  });
  it('USR-09: dedicated password change still works with current password', async () => {
    const result = await service.changePassword(
      id,
      'Original123!',
      'Replacement123!',
    );
    expect(result.success).toBe(true);
    expect(users.update).toHaveBeenCalledTimes(1);
    expect(
      await bcrypt.compare(
        'Replacement123!',
        users.update.mock.calls[0][1].password,
      ),
    ).toBe(true);
  });
  it('USR-10: incorrect current password rejects change', async () => {
    await expect(
      service.changePassword(id, 'Incorrect123!', 'Replacement123!'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(users.update).not.toHaveBeenCalled();
  });
  it('USR-11: short new password is rejected', async () => {
    await expect(
      service.changePassword(id, 'Original123!', 'a'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(users.update).not.toHaveBeenCalled();
  });
  it('USR-12: bcrypt byte limit is enforced for new password', async () => {
    await expect(
      service.changePassword(id, 'Original123!', 'é'.repeat(37)),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(users.update).not.toHaveBeenCalled();
  });
  it('USR-13: missing current password produces a controlled client error', async () => {
    await expect(
      service.changePassword(id, undefined as any, 'Replacement123!'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(users.save).not.toHaveBeenCalled();
  });
  it('USR-14: valid admin role change works without returning hash', async () => {
    users.update.mockImplementationOnce(async (_where, changes) => {
      user.role = changes.role;
      user.username = changes.username;
      return { affected: 1 };
    });
    const result = await service.updateByAdmin(id, 'New name', 'STORE_OWNER');
    expect(users.update).toHaveBeenCalledWith(
      { id, role: Role.USER },
      expect.objectContaining({
        passwordVersion: expect.any(Function),
      }),
    );
    expect(result).toMatchObject({
      username: 'New name',
      role: Role.STORE_OWNER,
    });
    expect(result).not.toHaveProperty('password');
  });
  it('USR-15: admin cannot write an invalid role', async () => {
    await expect(
      service.updateByAdmin(id, undefined, 'invalid'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(users.update).not.toHaveBeenCalled();
  });
  it('USR-16: self deletion does not return hash', async () => {
    const result = await service.remove(id, actor);
    expect(result).not.toHaveProperty('password');
    expect(users.remove).toHaveBeenCalledTimes(1);
  });
  it('USR-17: admin deletion does not return hash', async () => {
    const result = await service.removeByAdmin(id);
    expect(result).not.toHaveProperty('password');
    expect(users.remove).toHaveBeenCalledTimes(1);
  });
  it('USR-18: internal login lookup still returns hash', async () => {
    const result = await service.findOneByEmail(user.email);
    expect(result?.password).toBe(hash);
    expect(result?.password).toEqual(expect.any(String));
    expect(await bcrypt.compare('Original123!', result?.password ?? '')).toBe(
      true,
    );
  });
  it('USR-19: team listing does not expose nested user hash', async () => {
    const result = await team.getMembers('store-a');
    expect(result[0].user).not.toHaveProperty('password');
    expect(result[0].user.id).toBe(id);
    expect(member.user.password).toBe(hash);
  });
  it('USR-20: member removal preserves audit and hides hash', async () => {
    const result = await team.removeMember('store-a', 'member-a', actor);
    expect(result.user).not.toHaveProperty('password');
    expect(members.remove).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'STORE_MEMBER_REMOVED',
        storeId: 'store-a',
      }),
    );
  });
});
