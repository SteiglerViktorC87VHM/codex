
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';

import { StoreTeamService } from './store-team.service';
import { StoreRole } from './entities/store-role.entity';
import { StoreMember } from './entities/store-member.entity';
import { Store } from '../store/entities/store.entity';
import { User } from '../user/entities/user.entity';
import { NotificationService } from '../notification/notification.service';
import { AuditLogService } from '../audit-log/audit-log.service';

describe('StoreTeamService - access control', () => {
  let service: StoreTeamService;

  const storeRepo = {
    findOne: jest.fn(),
  };

  const memberRepo = {
    findOne: jest.fn(),
  };

  const storeId = 'store-a';

  const testStore = {
    id: storeId,
    owner: {
      id: 'owner-1',
    },
  };

  const memberUser = {
    userId: 'member-1',
    role: 'user',
  };

  beforeEach(async () => {
    jest.resetAllMocks();

    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          StoreTeamService,
          {
            provide: getRepositoryToken(StoreRole),
            useValue: {},
          },
          {
            provide: getRepositoryToken(StoreMember),
            useValue: memberRepo,
          },
          {
            provide: getRepositoryToken(Store),
            useValue: storeRepo,
          },
          {
            provide: getRepositoryToken(User),
            useValue: {},
          },
          {
            provide: NotificationService,
            useValue: {},
          },
          {
            provide: AuditLogService,
            useValue: {},
          },
        ],
      }).compile();

    service = module.get<StoreTeamService>(
      StoreTeamService,
    );

    storeRepo.findOne.mockResolvedValue(testStore);
  });

  it('should allow a global administrator', async () => {
    const result = await service.validateStoreAccess(
      storeId,
      { userId: 'admin-1', role: 'admin' },
      'canManageProducts',
    );

    expect(result).toBe(true);
    expect(storeRepo.findOne).not.toHaveBeenCalled();
    expect(memberRepo.findOne).not.toHaveBeenCalled();
  });

  it('should allow the store owner', async () => {
    const result = await service.validateStoreAccess(
      storeId,
      { userId: 'owner-1', role: 'store_owner' },
      'canManageProducts',
    );

    expect(result).toBe(true);
    expect(memberRepo.findOne).not.toHaveBeenCalled();
  });

  it('should reject access to a nonexistent store', async () => {
    storeRepo.findOne.mockResolvedValue(null);

    await expect(
      service.validateStoreAccess(
        'unknown-store',
        memberUser,
        'canManageProducts',
      ),
    ).rejects.toThrow(NotFoundException);
  });

  it('should allow a member with the required permission', async () => {
    memberRepo.findOne.mockResolvedValue({
      role: {
        canManageProducts: true,
      },
    });

    await expect(
      service.validateStoreAccess(
        storeId,
        memberUser,
        'canManageProducts',
      ),
    ).resolves.toBe(true);
  });

  it('should reject a member without the required permission', async () => {
    memberRepo.findOne.mockResolvedValue({
      role: {
        canManageProducts: false,
      },
    });

    await expect(
      service.validateStoreAccess(
        storeId,
        memberUser,
        'canManageProducts',
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('should reject a member without an assigned role', async () => {
    memberRepo.findOne.mockResolvedValue({
      role: null,
    });

    await expect(
      service.validateStoreAccess(
        storeId,
        memberUser,
        'canManageProducts',
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('should reject a user who is not a store member', async () => {
    memberRepo.findOne.mockResolvedValue(null);

    await expect(
      service.validateStoreAccess(
        storeId,
        memberUser,
        'canManageProducts',
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('should scope membership lookup to the requested store and user', async () => {
    memberRepo.findOne.mockResolvedValue(null);

    await expect(
      service.validateStoreAccess(
        storeId,
        memberUser,
        'canManageProducts',
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(memberRepo.findOne).toHaveBeenCalledWith({
      where: {
        store: { id: storeId },
        user: { id: memberUser.userId },
      },
      relations: ['role'],
    });
  });

  it('should allow a member when no specific permission is required', async () => {
    memberRepo.findOne.mockResolvedValue({
      role: null,
    });

    await expect(
      service.validateStoreAccess(storeId, memberUser),
    ).resolves.toBe(true);
  });
});
