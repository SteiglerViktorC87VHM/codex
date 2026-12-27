import { NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { Product } from '../product/entities/product.entity';
import type { Store } from '../store/entities/store.entity';
import { ArukeresoXmlAdapter } from './marketplace-adapters';
import { MarketplaceService } from './marketplace.service';

describe('Marketplace feed selection', () => {
  const store = {
    id: '60c8a342-b94f-492e-b258-4064db0bd337',
    slug: 'fixture store',
    name: 'Feed warehouse',
  };
  const makeService = () => {
    const findOne = jest.fn().mockResolvedValue(store);
    const find = jest.fn().mockResolvedValue([]);
    const service = new MarketplaceService(
      new ArukeresoXmlAdapter(),
      { findOne } as unknown as Repository<Store>,
      { find } as unknown as Repository<Product>,
    );
    return { service, findOne, find };
  };

  it('rejects unknown channels before reading any store or catalog data', async () => {
    const { service, findOne, find } = makeService();
    await expect(
      service.generateStoreFeed(
        store.id,
        'missing-channel',
        'https://shops.example.test',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(findOne).not.toHaveBeenCalled();
    expect(find).not.toHaveBeenCalled();
  });

  it('resolves a missing slug without reading any products', async () => {
    const { service, findOne, find } = makeService();
    findOne.mockResolvedValueOnce(null);
    await expect(
      service.generateStoreFeed(
        'missing',
        'arukereso-xml',
        'https://shops.example.test',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: [{ slug: 'missing' }] }),
    );
    expect(find).not.toHaveBeenCalled();
  });

  it('uses tenant-scoped products and only includes categories belonging to the storefront', async () => {
    const { service, findOne, find } = makeService();
    find.mockResolvedValueOnce([
      {
        id: 'product/example',
        name: 'In stock',
        price: '1320.50',
        stock: 7,
        images: ['https://images.example.test/fallback.jpg'],
        shortDescription: 'Short fallback',
        category: { name: 'Wrong tenant category', store: { id: 'other' } },
      },
      {
        id: 'product-owner',
        name: 'Out of stock',
        price: 500,
        imageUrl: 'https://images.example.test/primary.jpg',
        specifications: { Fabric: 'Cotton' },
        category: { name: 'Owner category', store },
        brand: 'Fixture',
      },
    ]);
    const result = await service.generateStoreFeed(
      store.id,
      'arukereso-xml',
      'https://shops.example.test///',
    );

    expect(findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: [{ id: store.id }, { slug: store.id }],
      }),
    );
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { storeId: store.id } }),
    );
    expect(result.contentType).toBe('application/xml; charset=utf-8');
    for (const included of [
      'https://shops.example.test/shop/fixture%20store/product/product%2Fexample',
      '<price>1320.5</price>',
      '<stock>7</stock>',
      '<stock>0</stock>',
      '<image_url>https://images.example.test/fallback.jpg</image_url>',
      '<image_url>https://images.example.test/primary.jpg</image_url>',
      '<description>Short fallback</description>',
      '<description>Fabric: Cotton</description>',
      '<category>Owner category</category>',
    ])
      expect(result.payload).toContain(included);
    expect(result.payload).not.toContain('Wrong tenant category');
  });
});
