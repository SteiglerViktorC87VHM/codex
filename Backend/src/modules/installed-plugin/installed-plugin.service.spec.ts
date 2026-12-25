import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { InstalledPluginService } from './installed-plugin.service';
import { InstalledPlugin } from './entities/installed-plugin.entity';
import { Plugin } from '../plugin/entities/plugin.entity';
import { StoreService } from '../store/store.service';
import { StoreAccessService } from '../store-team/store-access.service';
import { NotificationService } from '../notification/notification.service';
import { AuditLogService } from '../audit-log/audit-log.service';

describe('InstalledPluginService', () => {
  let service: InstalledPluginService;
  const storeId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const user = { userId: 'owner-1', role: 'store_owner', username: 'Owner' };
  const foreignUser = { userId: 'owner-2', role: 'store_owner' };
  const plugin = {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    name: 'Test plugin',
    identifier: 'test-plugin',
    is_active: true,
    is_archived: false,
  };
  const installation = (overrides = {}) => ({
    id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    store_id: storeId,
    plugin_id: plugin.id,
    enabled: true,
    config: { mode: 'test' },
    plugin,
    store: { id: storeId, owner: { id: user.userId } },
    ...overrides,
  });
  const dto = {
    store_id: storeId,
    plugin_id: plugin.id,
    enabled: true,
    config: { mode: 'test' },
  };
  const repo: any = {
    manager: { query: jest.fn(), findOne: jest.fn() },
    findOne: jest.fn(),
    find: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    remove: jest.fn(),
  };
  const storeMock = { findOne: jest.fn() };
  const teamMock = { validateStoreAccess: jest.fn() };
  const notificationMock = { sendToStores: jest.fn() };
  const auditMock = { record: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    repo.manager.findOne.mockImplementation(async (entity: any) =>
      entity.name === 'Store' ? { id: storeId } : plugin,
    );
    repo.manager.transaction = async (fn: any) => fn(repo.manager);
    repo.manager.getRepository = () => repo;
    repo.count = jest.fn().mockResolvedValue(0);
    repo.findOne.mockImplementation(async (options: any) =>
      options.where.id ? installation() : null,
    );
    repo.create.mockImplementation((data: any) => ({
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      ...data,
    }));
    repo.save.mockImplementation(async (data: any) => data);
    repo.remove.mockImplementation(async (data: any) => data);
    storeMock.findOne.mockResolvedValue({
      id: storeId,
      owner: { id: user.userId },
    });
    teamMock.validateStoreAccess.mockImplementation(
      async (actualStoreId, actor) => {
        if (actualStoreId !== storeId || actor.userId !== user.userId)
          throw new ForbiddenException();
        return true;
      },
    );
    notificationMock.sendToStores.mockResolvedValue(undefined);
    auditMock.record.mockResolvedValue(undefined);
    const module = await Test.createTestingModule({
      providers: [
        InstalledPluginService,
        { provide: getRepositoryToken(InstalledPlugin), useValue: repo },
        { provide: StoreService, useValue: storeMock },
        { provide: StoreAccessService, useValue: teamMock },
        { provide: NotificationService, useValue: notificationMock },
        { provide: AuditLogService, useValue: auditMock },
      ],
    }).compile();
    service = module.get(InstalledPluginService);
  });

  describe('shipping credentials', () => {
    const row = installation({
      plugin: {
        ...plugin,
        category: 'shipping',
        identifier: 'easypost-shipping',
      },
      config: { apiKey: 'local_fixture_only' },
    });
    beforeEach(() => {
      repo.findOne.mockResolvedValue(row);
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValue(
          Response.json({ trackers: [{ private: 'redacted' }] }),
        );
    });
    afterEach(() => {
      jest.restoreAllMocks();
      jest.useRealTimers();
    });
    it('rejects a matching identifier in an unrelated category before contacting EasyPost', async () => {
      repo.findOne.mockResolvedValueOnce({
        ...row,
        plugin: { ...row.plugin, category: 'payment' },
      });
      await expect(service.checkShipping(row.id, user)).rejects.toThrow(
        BadRequestException,
      );
      expect(fetch).not.toHaveBeenCalled();
    });
    it('can only verify the active installation in the authorized store', async () => {
      await expect(service.checkShipping(row.id, foreignUser)).rejects.toThrow(
        ForbiddenException,
      );
      repo.findOne.mockResolvedValueOnce({ ...row, enabled: false });
      await expect(service.checkShipping(row.id, user)).rejects.toThrow(
        BadRequestException,
      );
      expect(fetch).not.toHaveBeenCalled();
      await expect(service.checkShipping(row.id, user)).resolves.toEqual({
        verified: true,
      });
      expect(fetch).toHaveBeenCalledWith(
        'https://api.easypost.com/v2/trackers?page_size=1',
        expect.objectContaining({ redirect: 'error' }),
      );
    });
    it.each([401, 429, 503, 200])(
      'fails closed on HTTP %i with invalid evidence',
      async (status) => {
        jest
          .mocked(fetch)
          .mockResolvedValueOnce(
            Response.json({ error: 'sensitive' }, { status }),
          );
        await expect(service.checkShipping(row.id, user)).rejects.toMatchObject(
          { status: 503, message: 'A szállítási kapcsolat nem igazolható.' },
        );
        expect(fetch).toHaveBeenCalledTimes(1);
      },
    );
    it('bounds concurrent stalls without blocking independent management reads', async () => {
      jest.useFakeTimers();
      jest
        .mocked(fetch)
        .mockImplementation(
          (_url, opts) =>
            new Promise((_r, reject) =>
              opts?.signal?.addEventListener('abort', () =>
                reject(new Error('private')),
              ),
            ),
        );
      const pending = Promise.allSettled(
        Array.from({ length: 10 }, () => service.checkShipping(row.id, user)),
      );
      await jest.advanceTimersByTimeAsync(1);
      expect(fetch).toHaveBeenCalledTimes(10);
      await expect(service.findOne(row.id, user)).resolves.toMatchObject({
        id: row.id,
      });
      await jest.advanceTimersByTimeAsync(4999);
      for (const value of await pending)
        expect(value).toMatchObject({
          status: 'rejected',
          reason: { status: 503 },
        });
      expect(fetch).toHaveBeenCalledTimes(10);
      expect(repo.save).not.toHaveBeenCalled();
    });
  });
  it('UT-PLG-01: installs a plugin and records the installation', async () => {
    const result = await service.create(dto, user);
    expect(repo.findOne).toHaveBeenCalledWith({
      where: { store_id: storeId, plugin_id: plugin.id },
    });
    expect(result).toEqual(expect.objectContaining(dto));
    expect(notificationMock.sendToStores).toHaveBeenCalledWith(
      [storeId],
      expect.any(String),
      user.userId,
    );
    expect(auditMock.record).toHaveBeenCalledWith(
      expect.objectContaining({
        storeId,
        action: 'PLUGIN_INSTALLED',
        entityId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      }),
    );
  });

  it('UT-PLG-02: rejects duplicate installations in the same store', async () => {
    repo.findOne.mockResolvedValue(installation());
    await expect(service.create(dto, user)).rejects.toThrow(
      BadRequestException,
    );
    expect(repo.save).not.toHaveBeenCalled();
    expect(auditMock.record).not.toHaveBeenCalled();
  });

  it('UT-PLG-03: scopes the listing and excludes inactive or archived plugins', async () => {
    const active = installation();
    repo.find.mockResolvedValue([
      active,
      installation({ plugin: { ...plugin, is_active: false } }),
      installation({ plugin: { ...plugin, is_archived: true } }),
      installation({ plugin: null }),
    ]);
    expect(await service.findAllByStore(storeId)).toEqual([active]);
    expect(repo.find).toHaveBeenCalledWith({
      where: { store_id: storeId },
      relations: ['plugin'],
    });
  });

  it('UT-PLG-04: rejects an unknown installation', async () => {
    repo.findOne.mockResolvedValue(null);
    await expect(
      service.findOne('dddddddd-dddd-4ddd-8ddd-dddddddddddd', user),
    ).rejects.toThrow(NotFoundException);
  });

  it('UT-PLG-05: updates local enabled state and records the change', async () => {
    const result = await service.update(
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      { enabled: false },
      user,
    );
    expect(result.enabled).toBe(false);
    expect(auditMock.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'PLUGIN_UPDATED',
        storeId,
        metadata: expect.objectContaining({
          changes: { enabled: { before: true, after: false } },
        }),
      }),
    );
    expect(notificationMock.sendToStores).toHaveBeenCalledWith(
      [storeId],
      expect.any(String),
    );
  });

  it('UT-PLG-06: removes a plugin and records the removal', async () => {
    expect(
      await service.remove('cccccccc-cccc-4ccc-8ccc-cccccccccccc', user),
    ).toEqual({ message: 'Sikeres eltávolítás' });
    expect(repo.remove).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        store_id: storeId,
      }),
    );
    expect(auditMock.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'PLUGIN_UNINSTALLED',
        storeId,
        entityId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      }),
    );
  });

  it('UT-PLG-07: inserts a system plugin when not yet installed', async () => {
    const config = { mode: 'new' };
    await service.upsertSystemPlugin(storeId, plugin.identifier, config);
    expect(repo.manager.findOne).toHaveBeenCalledWith(Plugin, {
      where: { identifier: plugin.identifier },
      lock: { mode: 'pessimistic_write' },
    });
    expect(repo.create).toHaveBeenCalledWith({
      store_id: storeId,
      plugin_id: plugin.id,
      config,
      enabled: true,
    });
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        store_id: storeId,
        plugin_id: plugin.id,
        config,
        enabled: true,
      }),
    );
    expect(repo.save).toHaveBeenCalledTimes(1);
  });

  it('UT-PLG-08: updates an existing system plugin instead of duplicating it', async () => {
    repo.findOne.mockResolvedValue(installation({ enabled: false }));
    const result = await service.upsertSystemPlugin(
      storeId,
      plugin.identifier,
      { mode: 'new' },
    );
    expect(repo.create).not.toHaveBeenCalled();
    expect(result).toEqual(
      expect.objectContaining({
        id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        enabled: true,
        config: { mode: 'new' },
      }),
    );
  });

  it('UT-PLG-09: rejects an unknown system plugin', async () => {
    repo.manager.findOne.mockImplementation(async (entity: any) =>
      entity.name === 'Store' ? { id: storeId } : null,
    );
    await expect(
      service.upsertSystemPlugin(storeId, 'unknown', {}),
    ).rejects.toThrow(NotFoundException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('UT-PLG-10: rejects reading an installation from another store', async () => {
    await expect(
      service.findOne('cccccccc-cccc-4ccc-8ccc-cccccccccccc', foreignUser),
    ).rejects.toThrow(ForbiddenException);
  });

  it('UT-PLG-11: rejects updating an installation from another store', async () => {
    await expect(
      service.update(
        'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        { enabled: false },
        foreignUser,
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(repo.save).not.toHaveBeenCalled();
    expect(auditMock.record).not.toHaveBeenCalled();
  });

  it('UT-PLG-12: rejects removing an installation from another store', async () => {
    await expect(
      service.remove('cccccccc-cccc-4ccc-8ccc-cccccccccccc', foreignUser),
    ).rejects.toThrow(ForbiddenException);
    expect(repo.remove).not.toHaveBeenCalled();
    expect(auditMock.record).not.toHaveBeenCalled();
  });

  it.each<[string, { store_id?: string; plugin_id?: string }]>([
    ['UT-PLG-13', { store_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' }],
    ['UT-PLG-14', { plugin_id: 'ffffffff-ffff-4fff-8fff-ffffffffffff' }],
  ])(
    '%s: rejects reassignment of an existing installation',
    async (_, patch) => {
      await expect(
        service.update('cccccccc-cccc-4ccc-8ccc-cccccccccccc', patch, user),
      ).rejects.toThrow(BadRequestException);
      expect(repo.save).not.toHaveBeenCalled();
    },
  );
  it('UT-PLG-15: checks plugin permission for the actual store and permits an authorized team member', async () => {
    const member = { userId: 'member-1', role: 'user' };
    teamMock.validateStoreAccess.mockResolvedValueOnce(true);
    const result = await service.findOne(
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      member,
    );
    expect(teamMock.validateStoreAccess).toHaveBeenCalledWith(
      storeId,
      member,
      'canManagePlugins',
    );
    expect(result.id).toBe('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
  });

  it('UT-PLG-16: permits an administrator authorized by the shared permission service', async () => {
    const admin = { userId: 'admin-1', role: 'admin' };
    teamMock.validateStoreAccess.mockResolvedValue(true);
    const result = await service.update(
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      { enabled: false },
      admin,
    );
    expect(teamMock.validateStoreAccess).toHaveBeenCalledWith(
      storeId,
      admin,
      'canManagePlugins',
    );
    expect(result.enabled).toBe(false);
  });

  it('UT-PLG-17: rejects unauthorized installation before writing or notifying', async () => {
    await expect(service.create(dto, foreignUser)).rejects.toThrow(
      ForbiddenException,
    );
    expect(teamMock.validateStoreAccess).toHaveBeenCalledWith(
      storeId,
      foreignUser,
      'canManagePlugins',
    );
    expect(repo.create).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
    expect(notificationMock.sendToStores).not.toHaveBeenCalled();
    expect(auditMock.record).not.toHaveBeenCalled();
  });

  it('UT-PLG-18: allows unchanged identifiers while updating only plugin settings', async () => {
    const result = await service.update(
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      {
        store_id: storeId,
        plugin_id: plugin.id,
        config: { mode: 'updated' },
      },
      user,
    );
    expect(result).toEqual(
      expect.objectContaining({
        store_id: storeId,
        plugin_id: plugin.id,
        enabled: true,
        config: { mode: 'updated' },
      }),
    );
    expect(repo.save).toHaveBeenCalledTimes(1);
  });
});
