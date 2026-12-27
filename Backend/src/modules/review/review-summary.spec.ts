import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuditLogService } from '../audit-log/audit-log.service';
import { Order } from '../order/entities/order.entity';
import { Product } from '../product/entities/product.entity';
import { StoreAccessService } from '../store-team/store-access.service';
import { Review } from './entities/review.entity';
import { ReviewService } from './review.service';

describe('Public review summary', () => {
  const storeId = 'shop-fixture';

  async function fixture(rows: { rating: number; count: number }[]) {
    const query = {
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      getRawMany: jest.fn().mockResolvedValue(rows),
    };
    const module = await Test.createTestingModule({
      providers: [
        ReviewService,
        {
          provide: getRepositoryToken(Review),
          useValue: { createQueryBuilder: () => query },
        },
        { provide: getRepositoryToken(Product), useValue: {} },
        { provide: getRepositoryToken(Order), useValue: {} },
        { provide: StoreAccessService, useValue: {} },
        { provide: DataSource, useValue: {} },
        { provide: AuditLogService, useValue: {} },
      ],
    }).compile();
    return { service: module.get(ReviewService), query };
  }

  it('counts valid ratings and rounds their weighted average for the selected storefront', async () => {
    const { service, query } = await fixture([
      { rating: 1, count: 1 },
      { rating: 5, count: 2 },
      { rating: 0, count: 25 },
      { rating: 2.5, count: 25 },
      { rating: 6, count: 25 },
    ]);
    await expect(service.publicStoreSummary(storeId)).resolves.toEqual({
      count: 3,
      average: 3.67,
      distribution: [1, 0, 0, 0, 2],
    });
    expect(query.innerJoin).toHaveBeenCalledWith(
      'review.product',
      'product',
      'product.storeId = :storeId',
    );
    expect(query.where).toHaveBeenCalledWith('review.storeId = :storeId', {
      storeId,
    });
    expect(query.andWhere).toHaveBeenCalledWith('review.deletedAt IS NULL');
  });

  it('returns an empty distribution and no average without eligible ratings', async () => {
    const { service } = await fixture([]);
    await expect(service.publicStoreSummary(storeId)).resolves.toEqual({
      count: 0,
      average: null,
      distribution: [0, 0, 0, 0, 0],
    });
  });
});
