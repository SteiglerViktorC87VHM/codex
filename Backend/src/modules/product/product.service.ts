import { auditedTransaction } from '../audit-log/audited-transaction';
import type { CreateProductDto } from './dto/create-product.dto';
import type { UpdateProductDto } from './dto/update-product.dto';
import { ListPage, paginated } from '../../config/list-page';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  Inject,
} from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { InjectRepository } from '@nestjs/typeorm';
import { Product } from './entities/product.entity';
import { Repository, EntityManager, ILike } from 'typeorm';
import { StoreService } from '../store/store.service';
import { CategoryService } from '../category/category.service';
import { ProductReservation } from './entities/product-reservation.entity';
import { NotificationService } from '../notification/notification.service';
import { SystemSettingsService } from '../system-settings/system-settings.service';
import { AuditLogService } from '../audit-log/audit-log.service';

export type ProductActor = {
  userId?: string;
  storeId?: string;
  role?: string | string[];
  roles?: string | string[];
};
type ProductQuery = {
  storeId?: string;
  search?: string;
  minPrice?: string | number;
  maxPrice?: string | number;
};
type ProductValues<T> = Omit<T, 'compareAtPrice' | 'weight'> & {
  compareAtPrice?: number | null | '';
  weight?: number | null | '';
};
type ProductPatch = ProductValues<UpdateProductDto> & {
  storeId?: unknown;
  store_id?: unknown;
  store?: unknown;
};

function isProductAdmin(actor?: ProductActor): boolean {
  const role = actor?.role || actor?.roles;
  return (Array.isArray(role) ? role : [role]).some(
    (value) => typeof value === 'string' && value.toUpperCase() === 'ADMIN',
  );
}

@Injectable()
export class ProductService {
  constructor(
    @Inject(CACHE_MANAGER) private cacheManager: Cache,
    @InjectRepository(Product)
    private productRepository: Repository<Product>,
    private readonly storeService: StoreService,
    private readonly categoryService: CategoryService,
    private readonly notificationService: NotificationService,
    private readonly systemSettingsService: SystemSettingsService,
    private readonly auditLogService: AuditLogService,
  ) {}

  private extractProductSnapshot(product: Product) {
    return {
      name: product.name,
      price: Number(product.price),
      compareAtPrice:
        product.compareAtPrice !== null && product.compareAtPrice !== undefined
          ? Number(product.compareAtPrice)
          : null,
      stock: Number(product.stock),
      categoryName: product.category?.name ?? null,
      sku: product.sku ?? null,
      brand: product.brand ?? null,
      weight:
        product.weight !== null && product.weight !== undefined
          ? Number(product.weight)
          : null,
      shortDescription: product.shortDescription ?? null,
      description: product.description ?? null,
      imageUrl: product.imageUrl ?? null,
      images: Array.isArray(product.images) ? [...product.images] : [],
      specifications: product.specifications ?? {},
    };
  }

  private buildDiff(
    beforeSnapshot: Record<string, unknown>,
    afterSnapshot: Record<string, unknown>,
  ) {
    const diff: Record<string, { before: unknown; after: unknown }> = {};
    const keys = new Set([
      ...Object.keys(beforeSnapshot),
      ...Object.keys(afterSnapshot),
    ]);

    for (const key of keys) {
      if (
        JSON.stringify(beforeSnapshot[key]) !==
        JSON.stringify(afterSnapshot[key])
      ) {
        diff[key] = {
          before: beforeSnapshot[key],
          after: afterSnapshot[key],
        };
      }
    }

    return Object.keys(diff).length > 0 ? diff : null;
  }

  async validateStockAndHandle(
    productId: string,
    quantity: number,
    manager: EntityManager,
    isCash: boolean,
    sessionId?: string,
    deferLowStock?: (send: () => Promise<void>) => void,
  ) {
    if (!Number.isSafeInteger(quantity) || quantity <= 0) {
      throw new BadRequestException(
        'A mennyiség csak pozitív egész szám lehet!',
      );
    }

    // A készletet érintő műveletek ugyanazon terméksor zárolásával
    // sorosítják a versengő tranzakciókat. Nincs outer join a FOR UPDATE-ben.
    const product = await manager.findOne(Product, {
      where: { id: productId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!product) throw new NotFoundException(`Termék nem található!`);

    await manager
      .createQueryBuilder()
      .delete()
      .from(ProductReservation)
      // Csak a zárolt termék lejárt, nem függő kártyás foglalásait takarítjuk.
      .where(
        `expires_at <= NOW() AND NOT EXISTS (
        SELECT 1 FROM orders o
        WHERE o.id::text = product_reservations.session_id
          AND o."paymentMethod" = 'card' AND o.status = 'PENDING'
      ) AND product_id = :productId`,
        { productId },
      )
      .execute();

    const activeReservations = await manager
      .createQueryBuilder(ProductReservation, 'res')
      .select('SUM(res.quantity)', 'totalReserved')
      .where('res.product_id = :productId', { productId })
      .getRawOne();

    const totalReserved = Number(activeReservations?.totalReserved ?? 0);
    if (
      !Number.isSafeInteger(totalReserved) ||
      totalReserved < 0 ||
      !Number.isSafeInteger(product.stock) ||
      product.stock < 0
    ) {
      throw new BadRequestException('Érvénytelen készletadat!');
    }
    const availableStock = product.stock - totalReserved;

    if (availableStock < quantity) {
      throw new BadRequestException(
        `Sajnáljuk, a(z) ${product.name} termékből nincs elég készlet!`,
      );
    }

    if (isCash) {
      product.stock -= quantity;
      await manager.save(product);

      const LOW_STOCK_THRESHOLD = 5;
      const storeId = product.storeId ?? product.store?.id;
      if (product.stock <= LOW_STOCK_THRESHOLD && storeId) {
        const msg =
          product.stock === 0
            ? `📦 Készlethiány! A(z) "${product.name}" termék teljesen elfogyott (0 db maradt).`
            : `⚠️ Alacsony készlet! A(z) "${product.name}" termékből már csak ${product.stock} db maradt.`;

        const send = async () => {
          try {
            await this.notificationService.sendStoreAlert(
              [storeId],
              msg,
              undefined,
              'LOW_STOCK',
            );
          } catch (notifyErr) {
            console.error(
              '❌ Hiba a készlethiány értesítés küldésekor:',
              notifyErr,
            );
          }
        };
        if (deferLowStock) deferLowStock(send);
        else await send();
      }
    } else if (!isCash && sessionId) {
      const settings = await this.systemSettingsService.getSettings(manager);
      const reservationMinutes = settings.cart_reservation_minutes || 15;

      const expirationDate = new Date();
      expirationDate.setMinutes(
        expirationDate.getMinutes() + reservationMinutes,
      );

      const reservation = manager.create(ProductReservation, {
        product,
        quantity,
        session_id: sessionId,
        expires_at: expirationDate,
      });
      await manager.save(reservation);
    }

    return product;
  }

  async create(
    storeId: string,
    createProductDto: ProductValues<CreateProductDto>,
    user: ProductActor | undefined,
  ) {
    this.assertValidStock(createProductDto.stock);
    const store = await this.storeService.findOne(storeId);
    if (!store) throw new NotFoundException('A bolt nem található!');

    let category;
    if (createProductDto.categoryName) {
      category = await this.categoryService.create({
        name: createProductDto.categoryName,
        storeId: storeId,
      });
    }

    if (!category) throw new NotFoundException('Kategória megadása kötelező!');

    const cleanImages: string[] = Array.isArray(createProductDto.images)
      ? createProductDto.images.map((url: string) => url.trim()).filter(Boolean)
      : [];

    const mainImage =
      createProductDto.imageUrl?.trim() || cleanImages[0] || null;

    const product = this.productRepository.create({
      ...createProductDto,
      imageUrl: mainImage,
      images: cleanImages,
      compareAtPrice:
        createProductDto.compareAtPrice !== '' &&
        createProductDto.compareAtPrice !== undefined &&
        createProductDto.compareAtPrice !== null
          ? Number(createProductDto.compareAtPrice)
          : null,
      weight:
        createProductDto.weight !== '' &&
        createProductDto.weight !== undefined &&
        createProductDto.weight !== null
          ? Number(createProductDto.weight)
          : null,
      specifications: createProductDto.specifications || {},
      store: store,
      category: category,
    });

    const savedProduct = await auditedTransaction(
      this.productRepository.manager,
      this.auditLogService,
      async (manager, emit) => {
        const savedProduct = await manager.getRepository(Product).save(product);
        emit({
          user,
          storeId,
          action: 'PRODUCT_CREATED',
          entityType: 'PRODUCT',
          entityId: savedProduct.id,
          metadata: {
            productName: savedProduct.name,
            price: Number(savedProduct.price),
            stock: Number(savedProduct.stock),
            categoryName: category.name,
            sku: savedProduct.sku ?? null,
          },
        });
        return savedProduct;
      },
    );

    await this.cacheManager.del(`/product/store/${storeId}`);
    await this.cacheManager.del('/product');

    return savedProduct;
  }

  async findAllByStore(storeId: string) {
    return await this.productRepository.find({
      where: { store: { id: storeId } },
      relations: ['category'],
    });
  }

  async findManagedProductPage(storeId: string, page: ListPage) {
    return paginated(
      await this.productRepository.findAndCount({
        where: { storeId },
        relations: ['category'],
        order: { createdAt: 'DESC', id: 'DESC' },
        skip: page.offset,
        take: page.limit,
      }),
      page,
    );
  }

  async findProductOptions(storeId: string, page: ListPage, search?: string) {
    if (
      search !== undefined &&
      (typeof search !== 'string' || search.length > 120)
    ) {
      throw new BadRequestException('Érvénytelen termékkeresés.');
    }
    const term = search?.trim().replace(/[\\%_]/g, '\\$&');
    return paginated(
      await this.productRepository.findAndCount({
        select: { id: true, name: true },
        where: { storeId, ...(term && { name: ILike(`%${term}%`) }) },
        order: { name: 'ASC', id: 'ASC' },
        skip: page.offset,
        take: page.limit,
      }),
      page,
    );
  }

  async findManagedProduct(storeId: string, id: string) {
    const product = await this.productRepository.findOne({
      where: { storeId, id },
      relations: ['category'],
    });
    if (!product) throw new NotFoundException('Termék nem található');
    return product;
  }

  async findAll(
    currentUser: ProductActor | undefined,
    query: ProductQuery,
    page?: ListPage,
  ) {
    const { storeId, search, minPrice, maxPrice } = query;

    // Biztonságos admin ellenőrzés (kezeli a stringet, tömböt, kis/nagybetűt)
    const isAdmin = isProductAdmin(currentUser);

    const qb = this.productRepository
      .createQueryBuilder('product')
      .leftJoinAndSelect('product.category', 'category')
      .leftJoinAndSelect('product.store', 'store')
      .leftJoinAndSelect('store.owner', 'owner');

    // Ha NEM admin, CSAK a saját boltjának adataihoz férhet hozzá
    if (!isAdmin) {
      const enforcedStoreId = currentUser?.storeId || currentUser?.userId;
      if (enforcedStoreId) {
        qb.andWhere('owner.id = :enforcedStoreId', { enforcedStoreId });
      }
    } else {
      // Ha ADMIN, de átadtak egy konkrét storeId-t a szűrőben, akkor arra szűrünk
      if (storeId) {
        qb.andWhere('store.id = :storeId', { storeId });
      }
    }

    if (search)
      qb.andWhere('product.name ILIKE :search', { search: `%${search}%` });
    if (minPrice) qb.andWhere('product.price >= :minPrice', { minPrice });
    if (maxPrice) qb.andWhere('product.price <= :maxPrice', { maxPrice });

    if (page) {
      return paginated(
        await qb
          .orderBy('product.createdAt', 'DESC')
          .addOrderBy('product.id', 'DESC')
          .skip(page.offset)
          .take(page.limit)
          .getManyAndCount(),
        page,
      );
    }
    return await qb.getMany();
  }

  async findOne(id: string) {
    const product = await this.productRepository.findOne({
      where: { id },
      relations: { category: true, store: true },
      select: {
        store: { id: true, name: true, slug: true, description: true },
      },
    });
    if (!product) throw new NotFoundException('Termék nem található');
    return product;
  }

  private assertProductStoreAccess(
    product: Product,
    user: ProductActor | undefined,
    authorizedStoreId?: string,
  ): void {
    if (isProductAdmin(user)) return;

    // A ténylegesen betöltött termék boltját kell ellenőrizni,
    // nem elég, hogy a kérésben szereplő bolthoz van jogosultság.
    if (
      !authorizedStoreId ||
      (product.storeId ?? product.store?.id) !== authorizedStoreId
    ) {
      throw new ForbiddenException('Nincs jogosultságod ehhez a termékhez!');
    }
  }

  private assertValidStock(value: unknown): asserts value is number {
    // PostgreSQL int4, not just the wider JavaScript safe integer range.
    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      value < 0 ||
      value > 2147483647
    ) {
      throw new BadRequestException(
        'A készlet 0 és 2147483647 közötti egész szám lehet!',
      );
    }
  }

  private async lockProductWriteGrant(
    manager: EntityManager,
    product: Product,
    actor?: ProductActor,
  ): Promise<void> {
    if (isProductAdmin(actor)) return;
    if (!actor?.userId)
      throw new ForbiddenException('Nincs jogosultságod ehhez a termékhez!');
    if (actor.userId === product.store?.owner?.id) return;

    const storeId = product.storeId ?? product.store.id;
    // Lock in the same order as role removal: role first, membership second.
    const [role] = await manager.query<{ id: string }[]>(
      `SELECT role.id FROM store_role AS role
       WHERE role."storeId" = $1 AND role."canManageProducts" = true
         AND EXISTS (SELECT 1 FROM store_member AS membership
           WHERE membership."roleId" = role.id
             AND membership."storeId" = $1 AND membership."userId" = $2)
       FOR SHARE OF role`,
      [storeId, actor.userId],
    );
    if (!role)
      throw new ForbiddenException('Nincs jogosultságod ehhez a termékhez!');

    const [membership] = await manager.query<{ id: string }[]>(
      `SELECT id FROM store_member
       WHERE "roleId" = $1 AND "storeId" = $2 AND "userId" = $3
       FOR SHARE`,
      [role.id, storeId, actor.userId],
    );
    if (!membership)
      throw new ForbiddenException('Nincs jogosultságod ehhez a termékhez!');
  }

  private async lockProduct(
    manager: EntityManager,
    id: string,
    user: ProductActor | undefined,
    authorizedStoreId?: string,
  ) {
    // First lock the actual product row; only then load relations (no joined FOR UPDATE).
    const locked = await manager.findOne(Product, {
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!locked) throw new NotFoundException('A termék nem található!');
    this.assertProductStoreAccess(locked, user, authorizedStoreId);
    const product = await manager.findOne(Product, {
      where: { id },
      relations: ['store', 'store.owner', 'category'],
    });
    if (!product) throw new NotFoundException('A termék nem található!');
    this.assertProductStoreAccess(product, user, authorizedStoreId);
    await this.lockProductWriteGrant(manager, product, user);
    return product;
  }

  private async protectedHolds(manager: EntityManager, id: string) {
    // Keep unresolved expired card holds just as validateStockAndHandle does.
    const rows = await manager.query(
      `SELECT COALESCE(SUM(r.quantity), 0) AS reserved,
      COUNT(*) AS holds, COALESCE(MIN(r.quantity), 1) AS min_quantity
      FROM product_reservations r WHERE r.product_id = $1 AND
      (r.expires_at > NOW() OR EXISTS (SELECT 1 FROM orders o
        WHERE o.id::text = r.session_id AND o."paymentMethod" = 'card' AND o.status = 'PENDING'))`,
      [id],
    );
    const row = rows?.[0];
    const reserved = Number(row?.reserved),
      holds = Number(row?.holds),
      min = Number(row?.min_quantity);
    if (
      !row ||
      row.reserved == null ||
      row.holds == null ||
      row.min_quantity == null ||
      !Number.isSafeInteger(reserved) ||
      reserved < 0 ||
      !Number.isSafeInteger(holds) ||
      holds < 0 ||
      !Number.isSafeInteger(min) ||
      min <= 0
    ) {
      throw new ConflictException(
        'Érvénytelen foglalási adatok, egyeztetés szükséges!',
      );
    }
    return { reserved, holds };
  }

  async update(
    id: string,
    updateProductDto: ProductPatch,
    user: ProductActor | undefined,
    authorizedStoreId?: string,
  ) {
    const { updatedProduct, storeId } = await auditedTransaction(
      this.productRepository.manager,
      this.auditLogService,
      async (manager, emit) => {
        const product = await this.lockProduct(
          manager,
          id,
          user,
          authorizedStoreId,
        );
        const storeId = product.storeId ?? product.store.id;
        if (
          (updateProductDto.storeId !== undefined &&
            updateProductDto.storeId !== storeId) ||
          (updateProductDto.store_id !== undefined &&
            updateProductDto.store_id !== storeId) ||
          updateProductDto.store !== undefined
        ) {
          throw new BadRequestException('A termék boltja nem módosítható!');
        }
        if (updateProductDto.stock !== undefined) {
          this.assertValidStock(updateProductDto.stock);
          this.assertValidStock(updateProductDto.expectedStock);
          if (product.stock !== updateProductDto.expectedStock) {
            throw new ConflictException(
              'A készlet időközben megváltozott. Töltsd újra a terméket!',
            );
          }
          const { reserved } = await this.protectedHolds(manager, id);
          if (updateProductDto.stock < reserved) {
            throw new ConflictException(
              'A készlet nem csökkenthető a foglalt mennyiség alá!',
            );
          }
        }
        const beforeSnapshot = this.extractProductSnapshot(product);
        if (updateProductDto.categoryName) {
          const category = await this.categoryService.create(
            {
              name: updateProductDto.categoryName,
              storeId,
            },
            manager,
          );
          product.category = category;
          product.categoryId = category.id;
        }

        if (updateProductDto.name !== undefined)
          product.name = updateProductDto.name;
        if (updateProductDto.price !== undefined)
          product.price = Number(updateProductDto.price);
        if (updateProductDto.compareAtPrice !== undefined) {
          product.compareAtPrice =
            updateProductDto.compareAtPrice === '' ||
            updateProductDto.compareAtPrice === null
              ? null
              : Number(updateProductDto.compareAtPrice);
        }
        if (updateProductDto.stock !== undefined)
          product.stock = updateProductDto.stock;
        if (updateProductDto.shortDescription !== undefined) {
          product.shortDescription = updateProductDto.shortDescription || null;
        }
        if (updateProductDto.description !== undefined) {
          product.description = updateProductDto.description || null;
        }
        if (updateProductDto.imageUrl !== undefined) {
          product.imageUrl = updateProductDto.imageUrl?.trim() || null;
        }
        if (Array.isArray(updateProductDto.images)) {
          product.images = updateProductDto.images
            .map((url: string) => url.trim())
            .filter(Boolean);
          if (!product.imageUrl && product.images.length > 0) {
            product.imageUrl = product.images[0];
          }
        }
        if (updateProductDto.sku !== undefined)
          product.sku = updateProductDto.sku || null;
        if (updateProductDto.brand !== undefined)
          product.brand = updateProductDto.brand || null;
        if (updateProductDto.weight !== undefined) {
          product.weight =
            updateProductDto.weight === '' || updateProductDto.weight === null
              ? null
              : Number(updateProductDto.weight);
        }
        if (updateProductDto.specifications !== undefined) {
          product.specifications = updateProductDto.specifications || {};
        }

        const updatedProduct = await manager.save(product);
        const changes = this.buildDiff(
          beforeSnapshot,
          this.extractProductSnapshot(updatedProduct),
        );
        const audit = {
          user,
          storeId,
          action: 'PRODUCT_UPDATED',
          entityType: 'PRODUCT',
          entityId: updatedProduct.id,
          metadata: {
            productName: updatedProduct.name,
            changes: changes ?? {},
          },
        };
        const critical = !!(changes?.price || changes?.compareAtPrice);
        if (critical) await this.auditLogService.record(audit, manager);
        else emit(audit);
        return {
          updatedProduct,

          storeId,
        };
      },
    );

    await this.cacheManager.del(`/product/store/${storeId}`);
    await this.cacheManager.del(`/product/${id}`);
    await this.cacheManager.del('/product');

    return updatedProduct;
  }

  async remove(
    id: string,
    user: ProductActor | undefined,
    authorizedStoreId?: string,
  ) {
    const { storeId, categoryId } = await auditedTransaction(
      this.productRepository.manager,
      this.auditLogService,
      async (manager, emit) => {
        const product = await this.lockProduct(
          manager,
          id,
          user,
          authorizedStoreId,
        );
        const { holds } = await this.protectedHolds(manager, id);
        if (holds > 0)
          throw new ConflictException(
            'A termékhez még készletfoglalás tartozik!',
          );
        // A pending card order may exist before its first payment/reservation.
        const pending = await manager.query(
          `SELECT 1 FROM order_items i JOIN orders o ON o.id = i.order_id
        WHERE i.product_id = $1 AND o."paymentMethod" = 'card' AND o.status = 'PENDING' LIMIT 1`,
          [id],
        );
        if (pending.length)
          throw new ConflictException(
            'A termékhez még függőben lévő kártyás rendelés tartozik!',
          );
        const storeId = product.storeId ?? product.store.id;
        const categoryId = product.category?.id;
        const deletedSnapshot = {
          id: product.id,
          name: product.name,
          price: Number(product.price),
          stock: Number(product.stock),
          categoryName: product.category?.name ?? null,
          sku: product.sku ?? null,
        };
        await manager.remove(product);
        emit({
          user,
          storeId,
          action: 'PRODUCT_DELETED',
          entityType: 'PRODUCT',
          entityId: deletedSnapshot.id,
          metadata: {
            productName: deletedSnapshot.name,
            deletedSnapshot,
          },
        });
        return { storeId, categoryId };
      },
    );

    // Category cleanup remains best effort after the product deletion commits.
    // A concurrent new product or a member without category permission must not
    // turn a successful product deletion into an apparent failed deletion.
    if (categoryId) {
      try {
        const remainingProductsCount = await this.productRepository.count({
          where: { category: { id: categoryId } },
        });
        if (remainingProductsCount === 0)
          await this.categoryService.remove(categoryId, user);
      } catch (err) {
        console.error(
          'A termék törölve, a kategória automatikus törlése nem sikerült:',
          err,
        );
      }
    }

    await this.cacheManager.del(`/product/store/${storeId}`);
    await this.cacheManager.del(`/product/${id}`);
    await this.cacheManager.del('/product');

    return {
      message: 'Termék (és ha üres lett, a kategóriája is) sikeresen törölve',
    };
  }
}
