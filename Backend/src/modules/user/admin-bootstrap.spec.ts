import * as bcrypt from 'bcrypt';
import { UserService } from './user.service';
import { Role } from './enum/role.enum';

// Synthetic credentials only. The real environment is restored after every test.
describe('Initial administrator provisioning (mock persistence)', () => {
  const email = 'admin@platform.hu';
  const secret = 'Synthetic-test-only!2026';
  let previous: string | undefined;
  let users: any;
  let service: UserService;
  let log: jest.SpyInstance;
  let warn: jest.SpyInstance;
  let accounts: any[];
  const account = (role: Role = Role.ADMIN, address = email) => ({
    id: 'existing-account',
    email: address,
    username: 'Existing',
    role,
    password: 'existing-hash-must-not-change',
  });
  beforeEach(() => {
    previous = process.env.INITIAL_ADMIN_PASSWORD;
    delete process.env.INITIAL_ADMIN_PASSWORD;
    accounts = [];
    users = {
      findOne: jest.fn(
        async ({ where }) =>
          accounts.find((a) =>
            Object.entries(where).every(([key, value]) => a[key] === value),
          ) || null,
      ),
      create: jest.fn((data) => ({ ...data })),
      save: jest.fn(async (data) => data),
      insert: jest.fn(async (data) => {
        accounts.push({ id: 'new-account', ...data });
        return { identifiers: [{ id: 'new-account' }] };
      }),
      update: jest.fn(),
    };
    service = new UserService(users, {} as any);
    log = jest.spyOn(console, 'log').mockImplementation(() => {});
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    if (previous === undefined) delete process.env.INITIAL_ADMIN_PASSWORD;
    else process.env.INITIAL_ADMIN_PASSWORD = previous;
    log.mockRestore();
    warn.mockRestore();
  });
  const noWrites = () => {
    expect(users.save).not.toHaveBeenCalled();
    expect(users.insert).not.toHaveBeenCalled();
    expect(users.update).not.toHaveBeenCalled();
  };
  it('ADM-01: existing admin password and role survive startup without configuration', async () => {
    const admin = account();
    accounts.push(admin);
    const before = { ...admin };
    await service.onModuleInit();
    expect(admin).toEqual(before);
    noWrites();
  });
  it('ADM-02: configured initial password never replaces an existing admin password', async () => {
    process.env.INITIAL_ADMIN_PASSWORD = secret;
    const admin = account();
    accounts.push(admin);
    const before = { ...admin };
    await service.onModuleInit();
    expect(admin).toEqual(before);
    noWrites();
  });
  it('ADM-03: admin with another email prevents provisioning a second admin', async () => {
    process.env.INITIAL_ADMIN_PASSWORD = secret;
    accounts.push(account(Role.ADMIN, 'other@example.invalid'));
    await service.onModuleInit();
    noWrites();
  });
  it('ADM-04: empty database without an initial password does not create a default admin', async () => {
    await service.onModuleInit();
    noWrites();
  });
  it('ADM-05: empty initial password is treated as disabled provisioning', async () => {
    process.env.INITIAL_ADMIN_PASSWORD = '';
    await service.onModuleInit();
    noWrites();
  });
  it.each([
    ['too short', 'short'],
    ['whitespace only', ' '.repeat(24)],
    ['over bcrypt byte limit', 'é'.repeat(37)],
  ])('ADM-06: rejects initial password that is %s', async (_, value) => {
    process.env.INITIAL_ADMIN_PASSWORD = value;
    await expect(service.onModuleInit()).rejects.toThrow(
      'INITIAL_ADMIN_PASSWORD',
    );
    noWrites();
  });
  it('ADM-07: explicitly configured first admin uses a real bcrypt hash', async () => {
    process.env.INITIAL_ADMIN_PASSWORD = secret;
    await service.onModuleInit();
    expect(users.insert).toHaveBeenCalledTimes(1);
    const row = users.insert.mock.calls[0][0];
    expect(row).toMatchObject({
      email,
      username: 'SzuperAdmin',
      role: Role.ADMIN,
    });
    expect(row.password).not.toBe(secret);
    expect(await bcrypt.compare(secret, row.password)).toBe(true);
    expect(users.save).not.toHaveBeenCalled();
    expect(users.update).not.toHaveBeenCalled();
    expect(
      JSON.stringify([...log.mock.calls, ...warn.mock.calls]),
    ).not.toContain(secret);
    expect(
      JSON.stringify([...log.mock.calls, ...warn.mock.calls]),
    ).not.toContain(row.password);
  });
  it('ADM-08: repeat startup does not create or reset the provisioned account', async () => {
    process.env.INITIAL_ADMIN_PASSWORD = secret;
    await service.onModuleInit();
    const before = { ...accounts[0] };
    process.env.INITIAL_ADMIN_PASSWORD = 'Changed-synthetic-test-secret!';
    await service.onModuleInit();
    expect(users.insert).toHaveBeenCalledTimes(1);
    expect(users.save).not.toHaveBeenCalled();
    expect(accounts[0]).toEqual(before);
  });
  it.each([Role.USER, Role.STORE_OWNER])(
    'ADM-09: existing %s account is not elevated',
    async (role) => {
      process.env.INITIAL_ADMIN_PASSWORD = secret;
      const existing = account(role);
      accounts.push(existing);
      const before = { ...existing };
      await expect(service.onModuleInit()).rejects.toThrow();
      expect(existing).toEqual(before);
      noWrites();
    },
  );
  it('ADM-10: unconfigured startup never elevates a reserved-email user', async () => {
    const existing = account(Role.USER);
    accounts.push(existing);
    await service.onModuleInit();
    expect(existing.role).toBe(Role.USER);
    noWrites();
  });
  it('ADM-11: concurrent duplicate insert is accepted only if admin now exists', async () => {
    process.env.INITIAL_ADMIN_PASSWORD = secret;
    const admin = account();
    users.insert.mockImplementationOnce(async () => {
      accounts.push(admin);
      throw Object.assign(new Error('synthetic duplicate'), { code: '23505' });
    });
    await expect(service.onModuleInit()).resolves.toBeUndefined();
    expect(users.insert).toHaveBeenCalledTimes(1);
    expect(users.save).not.toHaveBeenCalled();
    expect(admin.password).toBe('existing-hash-must-not-change');
  });
  it('ADM-12: uniqueness collision without an admin is not silently accepted', async () => {
    process.env.INITIAL_ADMIN_PASSWORD = secret;
    users.insert.mockRejectedValueOnce(
      Object.assign(new Error('synthetic duplicate'), { code: '23505' }),
    );
    await expect(service.onModuleInit()).rejects.toThrow();
    expect(users.save).not.toHaveBeenCalled();
  });
  it('ADM-13: persistence error is propagated without fallback account writes', async () => {
    process.env.INITIAL_ADMIN_PASSWORD = secret;
    users.insert.mockRejectedValueOnce(
      new Error('synthetic persistence failure'),
    );
    await expect(service.onModuleInit()).rejects.toThrow(
      'synthetic persistence failure',
    );
    expect(users.save).not.toHaveBeenCalled();
    expect(users.update).not.toHaveBeenCalled();
  });
});
