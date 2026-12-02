import { ForbiddenException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Order } from '../order/entities/order.entity';
import { Product } from '../product/entities/product.entity';
import { Store } from '../store/entities/store.entity';
import { User } from '../user/entities/user.entity';
import { WebhookEvent } from '../webhook-event/entities/webhook-event.entity';
import { StoreAccessService } from '../store-team/store-access.service';
import { AnalyticsService } from './analytics.service';

describe('Store analytics boundaries', () => {
  const storeId = 'synthetic-store';
  const actor = { userId: 'fixture-owner', role: 'store_owner' };
  const authorize = jest.fn();
  const existsBy = jest.fn();
  const countBy = jest.fn();
  const query = {
    where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(), addSelect: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(),
    innerJoin: jest.fn().mockReturnThis(), leftJoin: jest.fn().mockReturnThis(),
    getRawOne: jest.fn(), getRawMany: jest.fn(),
  };
  const createQueryBuilder = jest.fn().mockReturnValue(query);
  let analytics: AnalyticsService;

  beforeEach(async () => {
    jest.clearAllMocks();
    authorize.mockResolvedValue(true);
    existsBy.mockResolvedValue(true);
    countBy.mockResolvedValue(0);
    query.getRawOne.mockResolvedValue({ count: '0', active: '0', revenue: '0' });
    query.getRawMany.mockResolvedValue([]);
    const module = await Test.createTestingModule({
      providers: [
        AnalyticsService,
        { provide: StoreAccessService, useValue: { validateStoreAccess: authorize } },
        { provide: getRepositoryToken(Order), useValue: { createQueryBuilder } },
        { provide: getRepositoryToken(Product), useValue: { countBy } },
        { provide: getRepositoryToken(Store), useValue: { existsBy } },
        { provide: getRepositoryToken(User), useValue: {} },
        { provide: getRepositoryToken(WebhookEvent), useValue: {} },
      ],
    }).compile();
    analytics = module.get(AnalyticsService);
  });

  it('rejects unauthorized users before reading tenant data', async () => {
    authorize.mockResolvedValueOnce(false);
    await expect(analytics.getStoreAnalytics(storeId, actor)).rejects.toBeInstanceOf(ForbiddenException);
    expect(existsBy).not.toHaveBeenCalled();
    expect(createQueryBuilder).not.toHaveBeenCalled();
  });

  it('returns stable defaults for a shop without sales and scopes every input to the shop', async () => {
    const result = await analytics.getStoreAnalytics(storeId, actor);
    expect(result.salesData).toEqual([{ date: 'Nincs adat', sales: 0 }]);
    expect(result.categoryData).toEqual([{ name: 'Nincs eladás', count: 0 }]);
    expect(result.stats.map(stat => stat.value)).toEqual(['0 Ft', '0 db', '0 db', '0 db']);
    expect(authorize).toHaveBeenCalledWith(storeId, actor, 'canManageAnalytics');
    expect(countBy).toHaveBeenCalledWith({ storeId });
    expect(query.where.mock.calls).toEqual(
      Array.from({ length: 3 }, () => ['orders.store_id = :storeId', { storeId }]),
    );
    expect(query.andWhere.mock.calls).toEqual([
      ['orders.status <> :cancelled', { cancelled: 'CANCELLED' }],
      ['orders.status <> :cancelled', { cancelled: 'CANCELLED' }],
    ]);
  });
});
