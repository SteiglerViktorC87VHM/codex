import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Store } from 'src/modules/store/entities/store.entity';
import { Product } from 'src/modules/product/entities/product.entity';
import { ArukeresoXmlAdapter } from './marketplace-adapters';
import {
  FeedProductItem,
  MarketplaceChannelAdapter,
} from './marketplace-channel.interface';

@Injectable()
export class MarketplaceService {
  private readonly adapters = new Map<string, MarketplaceChannelAdapter>();

  constructor(
    arukeresoAdapter: ArukeresoXmlAdapter,
    @InjectRepository(Store)
    private readonly storeRepo: Repository<Store>,
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
  ) {
    this.registerAdapter(arukeresoAdapter);
  }

  registerAdapter(adapter: MarketplaceChannelAdapter): void {
    this.adapters.set(adapter.channelKey, adapter);
  }

  getAvailableChannels() {
    return Array.from(this.adapters.values()).map((a) => ({
      key: a.channelKey,
      name: a.displayName,
      description: a.description,
      contentType: a.contentType,
    }));
  }

  private isUuid(value: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    );
  }

  async generateStoreFeed(
    storeIdentifier: string,
    channelKey: string,
    frontendBaseUrl: string,
  ): Promise<{ contentType: string; payload: string }> {
    const adapter = this.adapters.get(channelKey);
    if (!adapter) {
      throw new NotFoundException(
        `Ismeretlen piactéri csatorna: ${channelKey}`,
      );
    }

    const store = await this.storeRepo.findOne({
      where: this.isUuid(storeIdentifier)
        ? [{ id: storeIdentifier }, { slug: storeIdentifier }]
        : [{ slug: storeIdentifier }],
      select: { id: true, slug: true, name: true },
    });

    if (!store) {
      throw new NotFoundException(`A bolt nem található: ${storeIdentifier}`);
    }

    const products = await this.productRepo.find({
      where: { storeId: store.id },
      relations: { category: { store: true } },
      order: { createdAt: 'DESC' },
    });

    const items: FeedProductItem[] = products.map((p) => {
      const primaryImage =
        p.imageUrl ||
        (Array.isArray(p.images) && p.images.length > 0
          ? p.images[0]
          : undefined);

      const desc =
        p.description ||
        p.shortDescription ||
        (p.specifications && Object.keys(p.specifications).length > 0
          ? Object.entries(p.specifications)
              .map(([k, v]) => `${k}: ${v}`)
              .join(', ')
          : '');

      return {
        id: p.id,
        sku: p.sku ?? undefined,
        name: p.name,
        description: desc,
        price: Number(p.price),
        currency: 'HUF',
        stock: Number(p.stock ?? 0),
        category:
          p.category?.store?.id === store.id ? p.category.name : undefined,
        manufacturer: p.brand ?? undefined,
        imageUrl: primaryImage,
        productUrl: `${frontendBaseUrl.replace(/\/+$/, '')}/shop/${encodeURIComponent(store.slug)}/product/${encodeURIComponent(p.id)}`,
      };
    });

    return {
      contentType: adapter.contentType,
      payload: adapter.serialize(store.name, items),
    };
  }
}
