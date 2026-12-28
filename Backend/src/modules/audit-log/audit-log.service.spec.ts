import type { EntityManager } from 'typeorm';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ForbiddenException } from '@nestjs/common';
import { AuditLogService } from './audit-log.service';
import { AuditLog } from './entities/audit-log.entity';
import { User } from '../user/entities/user.entity';
import { Store } from '../store/entities/store.entity';
import { StoreAccessService } from '../store-team/store-access.service';
import { Role } from '../user/enum/role.enum';

describe('AuditLogService', () => {
  let service: AuditLogService;
  const storeId = 'store-1';
  const owner = { userId: 'owner-1', role: Role.STORE_OWNER };
  const foreignUser = { userId: 'foreign-1', role: Role.USER };
  const admin = { userId: 'admin-1', role: Role.ADMIN };
  const input = {
    action: 'ORDER_STATUS_CHANGED',
    entityType: 'order',
  };
  const logRepo = {
    query: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const userRepo = { find: jest.fn() };
  const storeRepo = { findOne: jest.fn(), find: jest.fn() };
  const team = { validateStoreAccess: jest.fn(), findMembers: jest.fn() };
  const qb = {
    where: jest.fn(),
    andWhere: jest.fn(),
    orderBy: jest.fn(),
    take: jest.fn(),
    select: jest.fn(),
    getMany: jest.fn(),
    getRawMany: jest.fn(),
  };
  const distinctQb = {
    select: jest.fn(),
    where: jest.fn(),
    andWhere: jest.fn(),
    getRawMany: jest.fn(),
  };

  beforeEach(async () => {
    jest.resetAllMocks();
    logRepo.create.mockImplementation((data) => data);
    logRepo.save.mockImplementation(async (data) => data);
    for (const method of [
      qb.where,
      qb.andWhere,
      qb.orderBy,
      qb.take,
      qb.select,
    ]) {
      method.mockReturnValue(qb);
    }
    for (const method of [
      distinctQb.select,
      distinctQb.where,
      distinctQb.andWhere,
    ]) {
      method.mockReturnValue(distinctQb);
    }
    qb.getMany.mockResolvedValue([]);
    qb.getRawMany.mockResolvedValue([]);
    distinctQb.getRawMany.mockResolvedValue([]);
    logRepo.createQueryBuilder.mockReturnValue(qb);
    userRepo.find.mockResolvedValue([]);
    storeRepo.findOne.mockResolvedValue({
      id: storeId,
      name: 'Test store',
      owner: { id: owner.userId },
    });
    storeRepo.find.mockResolvedValue([{ id: storeId, name: 'Test store' }]);
    team.validateStoreAccess.mockResolvedValue(true);
    team.findMembers.mockResolvedValue([]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuditLogService,
        { provide: getRepositoryToken(AuditLog), useValue: logRepo },
        { provide: getRepositoryToken(User), useValue: userRepo },
        { provide: getRepositoryToken(Store), useValue: storeRepo },
        { provide: StoreAccessService, useValue: team },
      ],
    }).compile();
    service = module.get<AuditLogService>(AuditLogService);
  });

  it('preserves useful audit labels when earlier actors or stores no longer exist', async () => {
    const knownUser = {
      id: 'existing-member',
      username: null,
      email: 'fixture@example.test',
    };
    const formerId = '8740fcab-1182-49e3-ac77-87248e629be0';
    userRepo.find.mockResolvedValue([knownUser]);
    storeRepo.find.mockResolvedValue([]);
    qb.getMany.mockResolvedValue([
      {
        storeId: 'old-store',
        actorUserId: knownUser.id,
        entityType: 'order',
        metadata: { storeName: 'Archived shop' },
      },
      {
        storeId: 'old-store',
        actorUserId: formerId,
        entityType: 'order',
        metadata: {},
      },
    ]);

    const result = await service.findAll({ includeStores: false });
    expect(result.stores).toEqual([]);
    expect(result.actors).toEqual([
      expect.objectContaining({
        id: knownUser.id,
        username: knownUser.email,
        email: knownUser.email,
      }),
      expect.objectContaining({
        id: formerId,
        username: '8740fcab',
        email: null,
      }),
    ]);
    expect(result.logs).toEqual([
      expect.objectContaining({
        storeName: 'Archived shop',
        actorName: knownUser.email,
      }),
      expect.objectContaining({
        storeName: null,
        actorName: 'User (8740fcab)',
        actorEmail: null,
      }),
    ]);
  });

  it('recovers all pending audit events at startup without a second write path', async () => {
    await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();
    expect(logRepo.query).toHaveBeenCalledTimes(1);
    expect(logRepo.query).toHaveBeenCalledWith(
      expect.stringContaining('FOR UPDATE SKIP LOCKED'),
      [null],
    );
    expect(logRepo.save).not.toHaveBeenCalled();
  });

  it('keeps startup available when delayed audit delivery cannot be attempted', async () => {
    logRepo.query.mockRejectedValueOnce(new Error('synthetic delivery error'));
    const warning = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    try {
      await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();
      expect(warning).toHaveBeenCalledWith(
        'Az auditnapló helyreállításra vár.',
      );
    } finally {
      warning.mockRestore();
    }
  });

  it('UT-AUD-01: should persist the actor, store, action and metadata', async () => {
    const metadata = { previousStatus: 'PENDING', newStatus: 'PROCESSING' };
    await service.record({
      ...input,
      user: owner,
      storeId,
      entityId: 'order-1',
      metadata,
      ipAddress: '192.0.2.1',
    });
    const expected = {
      actorUserId: owner.userId,
      actorRole: owner.role,
      storeId,
      ...input,
      entityId: 'order-1',
      metadata,
      ipAddress: '192.0.2.1',
    };
    expect(logRepo.create).toHaveBeenCalledWith({
      ...expected,
      id: expect.any(String),
    });
    expect(logRepo.save).toHaveBeenCalledTimes(1);
    expect(logRepo.save).toHaveBeenCalledWith({
      ...expected,
      id: expect.any(String),
    });
  });

  it('redacts plugin configuration at ingestion and on both legacy log views', async () => {
    const metadata = {
      pluginName: 'Invoicing',
      changes: { config: { before: { apiKey: 'synthetic' } } },
    };
    const safe = {
      pluginName: 'Invoicing',
      changes: { config: { redacted: true } },
    };
    const row = {
      action: 'PLUGIN_UPDATED',
      entityType: 'INSTALLED_PLUGIN',
      storeId,
      metadata,
    };
    await service.record(row);
    expect(logRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: safe }),
    );
    qb.getMany.mockResolvedValue([row]);
    expect(
      (await service.findByStore(storeId, owner)).logs[0].metadata,
    ).toEqual(safe);
    expect((await service.findAll()).logs[0].metadata).toEqual(safe);
    expect(row.metadata.changes.config.before.apiKey).toBe('synthetic');
  });

  it('UT-AUD-02: should support JWT subject and array of roles', async () => {
    await service.record({
      ...input,
      user: { sub: 'jwt-user', roles: ['admin'] },
    });
    expect(logRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'jwt-user',
        actorRole: 'admin',
      }),
    );
  });

  it('UT-AUD-03: should record system events with nullable actor fields', async () => {
    await service.record(input);
    expect(logRepo.save).toHaveBeenCalledWith({
      ...input,
      id: expect.any(String),
      actorUserId: null,
      actorRole: null,
      storeId: null,
      entityId: null,
      metadata: {},
      ipAddress: null,
    });
  });

  it('UT-AUD-04: should preserve a scalar roles claim in the audit entry', async () => {
    await service.record({ ...input, user: { id: 'actor-1', roles: 'admin' } });
    expect(logRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'actor-1',
        actorRole: 'admin',
      }),
    );
  });

  it('UT-AUD-05: should log and reject a double persistence failure', async () => {
    const error = new Error('Audit database unavailable');
    logRepo.save.mockRejectedValue(error);
    logRepo.query.mockRejectedValueOnce(error);
    const spy = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    try {
      await expect(service.record(input)).rejects.toMatchObject({
        status: 503,
      });
      expect(spy).toHaveBeenCalledWith('Az auditnapló mentése sikertelen.');
    } finally {
      spy.mockRestore();
    }
  });

  it('retains the original event id in the recovery queue', async () => {
    logRepo.save.mockRejectedValueOnce(new Error('insert'));
    await service.record(input);
    const saved = logRepo.save.mock.calls[0][0] as AuditLog;
    expect(saved.id).toMatch(/^[a-f0-9-]{36}$/);
    expect(logRepo.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO audit_pending'),
      expect.arrayContaining([saved.id, input.action]),
    );
  });

  it('propagates required audit failure through the supplied transaction only', async () => {
    const repo = {
      create: jest.fn(),
      save: jest.fn().mockRejectedValue(new Error('reject')),
    };
    const tx = { getRepository: jest.fn().mockReturnValue(repo) };
    await expect(
      service.record(input, tx as unknown as EntityManager),
    ).rejects.toMatchObject({ status: 503 });
    expect(tx.getRepository).toHaveBeenCalledWith(AuditLog);
    expect(logRepo.save).not.toHaveBeenCalled();
  });

  it('UT-AUD-06: should reject unauthorized store access before querying logs', async () => {
    team.validateStoreAccess.mockRejectedValue(new ForbiddenException());
    await expect(service.findByStore(storeId, foreignUser)).rejects.toThrow(
      ForbiddenException,
    );
    expect(team.validateStoreAccess).toHaveBeenCalledWith(
      storeId,
      foreignUser,
      'canViewAuditLogs',
    );
    expect(logRepo.createQueryBuilder).not.toHaveBeenCalled();
    expect(userRepo.find).not.toHaveBeenCalled();
  });

  it('UT-AUD-07: should scope both log and actor queries to the requested store', async () => {
    logRepo.createQueryBuilder
      .mockReturnValueOnce(qb)
      .mockReturnValueOnce(distinctQb);
    await service.findByStore(storeId, owner);
    expect(team.validateStoreAccess).toHaveBeenCalledWith(
      storeId,
      owner,
      'canViewAuditLogs',
    );
    expect(qb.where).toHaveBeenCalledWith('log.storeId = :storeId', {
      storeId,
    });
    expect(distinctQb.where).toHaveBeenCalledWith('log.storeId = :storeId', {
      storeId,
    });
    expect(qb.orderBy).toHaveBeenCalledWith('log.createdAt', 'DESC');
    expect(qb.take).toHaveBeenCalledWith(150);
  });

  it('UT-AUD-08: should apply store filters and cap the result limit at 500', async () => {
    await service.findByStore(storeId, owner, {
      actorUserId: owner.userId,
      action: input.action,
      entityType: input.entityType,
      limit: 1000,
    });
    expect(qb.andWhere).toHaveBeenCalledWith('log.actorUserId = :actorUserId', {
      actorUserId: owner.userId,
    });
    expect(qb.andWhere).toHaveBeenCalledWith('log.action = :action', {
      action: input.action,
    });
    expect(qb.andWhere).toHaveBeenCalledWith('log.entityType = :entityType', {
      entityType: input.entityType,
    });
    expect(qb.take).toHaveBeenCalledWith(500);
  });

  it('UT-AUD-09: should allow a global administrator to query a store', async () => {
    await service.findByStore(storeId, admin);
    expect(team.validateStoreAccess).not.toHaveBeenCalled();
    expect(qb.where).toHaveBeenCalledWith('log.storeId = :storeId', {
      storeId,
    });
  });

  it('UT-AUD-10: should enrich logs and label the store owner without exposing passwords', async () => {
    qb.getMany.mockResolvedValue([
      { id: 'log-1', actorUserId: owner.userId, storeId, metadata: {} },
    ]);
    userRepo.find.mockResolvedValue([
      {
        id: owner.userId,
        username: 'owner',
        email: 'owner@example.test',
        password: 'mock-hash',
      },
    ]);
    const result = await service.findByStore(storeId, owner);
    expect(result.logs[0]).toEqual(
      expect.objectContaining({
        storeName: 'Test store',
        actorName: 'owner',
        actorEmail: 'owner@example.test',
      }),
    );
    expect(result.actors).toEqual([
      {
        id: owner.userId,
        username: 'owner',
        email: 'owner@example.test',
        roleLabel: 'Tulajdonos',
      },
    ]);
    expect(result.logs[0]).not.toHaveProperty('password');
  });

  it('UT-AUD-11: should query store-related global audit logs with default ordering and limit', async () => {
    const result = await service.findAll();
    expect(qb.where).toHaveBeenCalledWith('log.storeId IS NOT NULL');
    expect(qb.orderBy).toHaveBeenCalledWith('log.createdAt', 'DESC');
    expect(qb.take).toHaveBeenCalledWith(250);
    expect(result.stores).toEqual([{ id: storeId, name: 'Test store' }]);
    expect(result.logs).toEqual([]);
  });

  it('UT-AUD-12: should apply global audit filters and cap the limit', async () => {
    await service.findAll({
      storeId,
      actorUserId: owner.userId,
      action: input.action,
      entityType: input.entityType,
      limit: 501,
    });
    expect(qb.andWhere).toHaveBeenCalledWith('log.storeId = :storeId', {
      storeId,
    });
    expect(qb.andWhere).toHaveBeenCalledWith('log.actorUserId = :actorUserId', {
      actorUserId: owner.userId,
    });
    expect(qb.andWhere).toHaveBeenCalledWith('log.action = :action', {
      action: input.action,
    });
    expect(qb.andWhere).toHaveBeenCalledWith('log.entityType = :entityType', {
      entityType: input.entityType,
    });
    expect(qb.take).toHaveBeenCalledWith(500);
  });
});
