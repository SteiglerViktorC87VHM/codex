import { paginated, type ListPage } from '../../config/list-page';
import {
  BadRequestException,
  Injectable,
  ConflictException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Repository,
  FindOptionsWhere,
  Brackets,
  QueryFailedError,
} from 'typeorm';
import { Store } from './entities/store.entity';
import { StoreConfig } from './entities/store-config';
import { CreateStoreDto } from './dto/create-store.dto';
import { UpdateStoreDto } from './dto/update-store.dto';
import { Role } from '../user/enum/role.enum';
import { SystemSettingsService } from '../system-settings/system-settings.service';
import { Product } from '../product/entities/product.entity';

export type StoreRequestActor = {
  userId: string;
  role?: unknown;
  roles?: unknown;
};

type CatalogCardRow = Pick<Product, 'id' | 'name' | 'createdAt'> & {
  price: string;
  compareAtPrice: string | null;
  imageUrl: string | null;
  categoryId: string | null;
  categoryName?: string | null;
};

@Injectable()
export class StoreService {
  constructor(
    @InjectRepository(Store)
    private storeRepository: Repository<Store>,
    @InjectRepository(StoreConfig)
    private storeConfigRepository: Repository<StoreConfig>,
    private readonly systemSettingsService: SystemSettingsService,
  ) {}

  private isAdmin(user: StoreRequestActor): boolean {
    return (
      String(user?.role).toLowerCase() === String(Role.ADMIN).toLowerCase()
    );
  }

  private async saveStore(store: Store) {
    try {
      return await this.storeRepository.save(store);
    } catch (error) {
      if (error instanceof QueryFailedError) {
        const { code, constraint } = error.driverError as {
          code?: string;
          constraint?: string;
        };
        if (
          code === '23505' &&
          constraint === 'UQ_790b2968701a6ff5ff383237765'
        ) {
          throw new ConflictException('Ez a bolt URL azonosító már foglalt!');
        }
        if (
          code === '23505' &&
          constraint === 'UQ_a205ca5a37fa5e10005f003aaf3'
        ) {
          throw new ConflictException('Ez a bolt név már foglalt!');
        }
      }
      throw error;
    }
  }

  private generateSlug(text: string): string {
    const slug = text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, '-')
      .replace(/[^\w-]+/g, '')
      .replace(/--+/g, '-')
      .replace(/^-+/, '')
      .replace(/-+$/, '');
    if (!slug)
      throw new BadRequestException(
        'Az áruház URL azonosítója nem lehet üres.',
      );
    return slug;
  }

  async findPublic(
    where: FindOptionsWhere<Store>,
    includeProducts = true,
    productId?: string,
  ) {
    const store =
      includeProducts && productId
        ? await this.storeRepository
            .createQueryBuilder('store')
            .leftJoinAndSelect('store.config', 'config')
            .leftJoinAndSelect(
              'store.products',
              'product',
              'product.id = :productId',
              { productId },
            )
            .where(where)
            .getOne()
        : await this.storeRepository.findOne({
            where,
            relations: { config: true, products: includeProducts },
          });
    if (!store) {
      throw new NotFoundException(
        where.slug
          ? 'Ez a bolt nem létezik!'
          : 'Bolt nem található, vagy nincs hozzá jogosultságod!',
      );
    }
    const config = store.config;
    return {
      id: store.id,
      name: store.name,
      slug: store.slug,
      description: store.description,
      createdAt: store.createdAt,
      config: config
        ? {
            id: config.id,
            primaryColor: config.primaryColor,
            secondaryColor: config.secondaryColor,
            backgroundColor: config.backgroundColor,
            logoUrl: config.logoUrl,
            bannerText: config.bannerText,
            blocks: config.blocks,
          }
        : null,
      products: includeProducts
        ? store.products.map((product) => ({
            id: product.id,
            name: product.name,
            price: product.price,
            compareAtPrice: product.compareAtPrice,
            stock: product.stock,
            shortDescription: product.shortDescription,
            description: product.description,
            imageUrl: product.imageUrl,
            images: product.images,
            sku: product.sku,
            brand: product.brand,
            weight: product.weight,
            specifications: product.specifications,
            storeId: product.storeId,
            categoryId: product.categoryId,
            createdAt: product.createdAt,
            updatedAt: product.updatedAt,
            averageRating: product.averageRating,
            reviewCount: product.reviewCount,
          }))
        : [],
    };
  }

  async findCategoryProducts(
    storeId: string,
    categoryId: string,
    page: ListPage,
  ) {
    const rows = await this.storeRepository.manager
      .getRepository(Product)
      .findAndCount({
        where: { storeId, categoryId },
        select: { id: true, name: true, price: true, imageUrl: true },
        order: { createdAt: 'DESC', id: 'DESC' },
        skip: page.offset,
        take: page.limit,
      });
    return paginated(rows, page);
  }

  async contactDestination(storeId: string) {
    const store = await this.storeRepository.findOne({
      where: { id: storeId },
      relations: { owner: true },
      select: { id: true, name: true, owner: { id: true, email: true } },
    });
    if (!store?.owner?.email)
      throw new NotFoundException(
        'Az áruház kapcsolatfelvétele nem érhető el.',
      );
    return { storeName: store.name, email: store.owner.email };
  }

  async findCatalogCards(
    storeId: string,
    ids: string[],
    includeCategory = false,
  ) {
    if (!ids.length) return [];
    const query = this.storeRepository.manager
      .getRepository(Product)
      .createQueryBuilder('product')
      .select('product.id', 'id')
      .addSelect('product.name', 'name')
      .addSelect('product.price', 'price')
      .addSelect('product.compareAtPrice', 'compareAtPrice')
      .addSelect(
        "COALESCE(NULLIF(product.imageUrl, ''), product.images->>0)",
        'imageUrl',
      )
      .addSelect('product.categoryId', 'categoryId')
      .where('product.storeId = :storeId AND product.id IN (:...ids)', {
        storeId,
        ids: [...new Set(ids)],
      })
      .orderBy('product.createdAt', 'ASC')
      .addOrderBy('product.id', 'ASC')
      .addSelect('product.createdAt', 'createdAt');
    if (includeCategory) {
      query
        .leftJoin(
          'product.category',
          'category',
          '(category."storeId" = product."storeId" OR category."storeId" IS NULL)',
        )
        .addSelect('category.name', 'categoryName');
    }
    return query.getRawMany<CatalogCardRow>();
  }

  async create(createStoreDto: CreateStoreDto, user: StoreRequestActor) {
    // --- GLOBÁLIS BEÁLLÍTÁS ELLENŐRZÉSE ---
    const settings = await this.systemSettingsService.getSettings();
    const rawRoles = user?.role || user?.roles;
    const userRoles = Array.isArray(rawRoles) ? rawRoles : [rawRoles];
    const isAdmin = userRoles.some(
      (r) => typeof r === 'string' && r.toUpperCase() === 'ADMIN',
    );

    if (!settings.allow_new_stores && !isAdmin) {
      throw new ForbiddenException(
        'Új boltok létrehozása jelenleg ideiglenesen szünetel!',
      );
    }
    // --------------------------------------

    const slug = createStoreDto.slug
      ? this.generateSlug(createStoreDto.slug)
      : this.generateSlug(createStoreDto.name || '');

    const existingStore = await this.storeRepository.findOne({
      where: { slug },
    });
    if (existingStore) {
      throw new ConflictException(
        'Ez a bolt név vagy URL azonosító már foglalt!',
      );
    }

    const newStore = this.storeRepository.create({
      ...createStoreDto,
      slug,
      owner: { id: user.userId },
    });

    const defaultConfig = new StoreConfig();
    defaultConfig.primaryColor = '#3b82f6';
    defaultConfig.secondaryColor = '#1d4ed8';
    defaultConfig.backgroundColor = '#ffffff';
    defaultConfig.bannerText = `Üdvözöljük a ${createStoreDto.name} boltban!`;

    newStore.config = defaultConfig;

    return this.saveStore(newStore);
  }

  async updateConfig(
    storeId: string,
    configData: Record<string, unknown>,
    user: StoreRequestActor,
  ) {
    const store = await this.storeRepository.findOne({
      where: { id: storeId },
      relations: ['owner', 'config'],
    });

    if (!store) throw new NotFoundException('Bolt nem található');
    if (store.owner?.id !== user.userId && !this.isAdmin(user)) {
      throw new ForbiddenException('Nincs jogosultságod módosítani!');
    }

    if (!store.config) {
      const newConfig = new StoreConfig();
      Object.assign(newConfig, configData);
      store.config = newConfig;
    } else {
      Object.assign(store.config, configData);
    }

    return await this.storeRepository.save(store);
  }

  async findAll(
    currentUser: StoreRequestActor,
    filters?: { storeId?: string; ownerId?: string; search?: string },
  ) {
    const qb = this.storeRepository
      .createQueryBuilder('store')
      .leftJoinAndSelect('store.owner', 'owner')
      .leftJoinAndSelect('store.config', 'config');

    if (currentUser && !this.isAdmin(currentUser)) {
      qb.leftJoin('store.members', 'member')
        .leftJoin('member.user', 'memberUser')
        .andWhere(
          new Brackets((scope) => {
            scope
              .where('owner.id = :userId', { userId: currentUser.userId })
              .orWhere('memberUser.id = :userId', {
                userId: currentUser.userId,
              });
          }),
        );
    }

    if (filters?.ownerId) {
      qb.andWhere('owner.id = :ownerId', { ownerId: filters.ownerId });
    }

    if (filters?.storeId) {
      qb.andWhere('store.id = :storeId', { storeId: filters.storeId });
    }

    if (filters?.search) {
      qb.andWhere(
        new Brackets((qb2) => {
          qb2
            .where('store.name ILIKE :search', {
              search: `%${filters.search}%`,
            })
            .orWhere('store.slug ILIKE :search', {
              search: `%${filters.search}%`,
            });
        }),
      );
    }

    qb.orderBy('store.createdAt', 'DESC');
    return await qb.getMany();
  }

  async findOne(id: string, currentUser?: StoreRequestActor) {
    const qb = this.storeRepository
      .createQueryBuilder('store')
      .leftJoinAndSelect('store.owner', 'owner')
      .leftJoinAndSelect('store.config', 'config')
      .leftJoinAndSelect('store.products', 'products')
      .where('store.id = :id', { id });

    if (currentUser && !this.isAdmin(currentUser)) {
      qb.leftJoin('store.members', 'member')
        .leftJoin('member.user', 'memberUser')
        .andWhere(
          new Brackets((qb2) => {
            qb2
              .where('owner.id = :userId', { userId: currentUser.userId })
              .orWhere('memberUser.id = :userId', {
                userId: currentUser.userId,
              });
          }),
        );
    }

    const store = await qb.getOne();
    if (!store)
      throw new NotFoundException(
        'Bolt nem található, vagy nincs hozzá jogosultságod!',
      );
    return store;
  }

  async findAllByUser(userId: string) {
    const qb = this.storeRepository
      .createQueryBuilder('store')
      .leftJoinAndSelect('store.owner', 'owner')
      .leftJoinAndSelect('store.config', 'config')
      .leftJoinAndSelect('store.products', 'products')
      .leftJoin('store.members', 'member')
      .leftJoin('member.user', 'memberUser')
      .where('owner.id = :userId', { userId })
      .orWhere('memberUser.id = :userId', { userId });

    return await qb.getMany();
  }

  async update(
    id: string,
    updateStoreDto: UpdateStoreDto,
    user: StoreRequestActor,
  ) {
    // Elég lekérni a boltot (a Guard már ellenőrizte, hogy a usernek van joga a módosításhoz)
    const store = await this.findOne(id, user);

    if (updateStoreDto.config) {
      if (store.config) {
        Object.assign(store.config, updateStoreDto.config);
      } else {
        const newConfig = new StoreConfig();
        Object.assign(newConfig, updateStoreDto.config);
        store.config = newConfig;
      }
      delete updateStoreDto.config;
    }

    if (updateStoreDto.name !== undefined) {
      store.name = updateStoreDto.name;
    }

    if (updateStoreDto.description !== undefined) {
      store.description = updateStoreDto.description;
    }

    if (
      typeof updateStoreDto.slug === 'string' &&
      updateStoreDto.slug.trim() !== ''
    ) {
      const newSlug = this.generateSlug(updateStoreDto.slug);
      if (newSlug !== store.slug) {
        const existing = await this.storeRepository.findOne({
          where: { slug: newSlug },
        });
        if (existing && existing.id !== id) {
          throw new ConflictException('Ez a slug (URL azonosító) már foglalt!');
        }
        store.slug = newSlug;
      }
    } else if (updateStoreDto.name && !store.slug) {
      store.slug = this.generateSlug(updateStoreDto.name);
    }

    return this.saveStore(store);
  }

  async remove(id: string, user: StoreRequestActor) {
    const store = await this.findOne(id, user);
    if (store.owner?.id !== user.userId && !this.isAdmin(user)) {
      throw new ForbiddenException('Nincs jogosultságod a bolt törléséhez!');
    }
    return await this.storeRepository.remove(store);
  }
}
