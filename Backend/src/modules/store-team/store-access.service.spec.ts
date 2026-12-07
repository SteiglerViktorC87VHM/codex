import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Store } from '../store/entities/store.entity';
import { StoreMember } from './entities/store-member.entity';
import { StoreAccessService } from './store-access.service';

describe('Store membership scope', () => {
  const stores = { findOne: jest.fn() };
  const members = { findOne: jest.fn() };
  let access: StoreAccessService;

  beforeEach(async () => {
    jest.resetAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        StoreAccessService,
        { provide: getRepositoryToken(Store), useValue: stores },
        { provide: getRepositoryToken(StoreMember), useValue: members },
      ],
    }).compile();
    access = module.get(StoreAccessService);
  });

  it('returns a missing store before looking up delegations', async () => {
    stores.findOne.mockResolvedValue(null);
    await expect(
      access.validateStoreAccess(
        'deleted',
        { userId: 'owner' },
        'canManageProducts',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(members.findOne).not.toHaveBeenCalled();
  });

  it('allows the same delegated user in only the store with a live explicit grant', async () => {
    stores.findOne.mockResolvedValue({ owner: { id: 'owner' } });
    members.findOne
      .mockResolvedValueOnce({ role: { canManageProducts: true } })
      .mockResolvedValueOnce({ role: null })
      .mockResolvedValueOnce(null);
    const actor = { userId: 'delegate', role: 'user' };
    await expect(
      access.validateStoreAccess('shop-a', actor, 'canManageProducts'),
    ).resolves.toBe(true);
    await expect(
      access.validateStoreAccess('shop-a', actor, 'canManageProducts'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      access.validateStoreAccess('shop-b', actor, 'canManageProducts'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(members.findOne).toHaveBeenLastCalledWith({
      where: { store: { id: 'shop-b' }, user: { id: 'delegate' } },
      relations: ['role'],
    });
  });
});
