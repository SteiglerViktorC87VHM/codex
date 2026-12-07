import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, EntityManager, In } from 'typeorm';
import { Coupon } from './entities/coupon.entity';
import { CreateCouponDto, CouponCartItemInput } from './dto/create-coupon.dto';
import { UpdateCouponDto } from './dto/update-coupon.dto';
import { isUUID, isISO8601 } from 'class-validator';
import { Category } from '../category/entities/category.entity';
import { Product } from '../product/entities/product.entity';
import { StoreService } from '../store/store.service';
import {
  StoreAccessService,
  type StoreActor,
} from '../store-team/store-access.service';

export interface CouponCalculationResult {
  coupon: Coupon;
  subtotal: number;
  eligibleSubtotal: number;
  eligibleUnitsCount: number;
  // Eredeti kosársorrendben, nem a termékazonosító szerint csoportosítva.
  eligibleUnitsByItem: number[];
  discountAmount: number;
  finalTotal: number;
}

type CouponActor = Omit<StoreActor, 'role'> & { role?: unknown };

@Injectable()
export class CouponService {
  constructor(
    @InjectRepository(Coupon)
    private readonly couponRepository: Repository<Coupon>,
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    private readonly storeService: StoreService,
    private readonly storeAccess: StoreAccessService,
  ) {}

  private normalizeCode(code: string): string {
    if (typeof code !== 'string')
      throw new BadRequestException('Érvénytelen kuponkód.');
    const normalized = code.trim().toUpperCase();
    if (!normalized || normalized.length > 64 || /[\x00-\x1f\x7f]/.test(code)) {
      throw new BadRequestException('Érvénytelen kuponkód.');
    }
    return normalized;
  }

  private requireActor(
    user: CouponActor | undefined,
  ): asserts user is CouponActor & { userId: string } {
    if (typeof user?.userId !== 'string' || !user.userId.trim()) {
      throw new ForbiddenException('Hitelesített felhasználó szükséges.');
    }
  }

  private isAdmin(user: CouponActor | undefined): boolean {
    return (
      typeof user?.role === 'string' && user.role.toLowerCase() === 'admin'
    );
  }

  private async ensureStoreAccess(
    storeId: string,
    user: CouponActor | undefined,
  ) {
    this.requireActor(user);
    if (typeof storeId !== 'string' || !isUUID(storeId)) {
      throw new BadRequestException('Érvénytelen boltazonosító.');
    }
    if (
      !this.isAdmin(user) &&
      (await this.storeAccess.validateStoreAccess(
        storeId,
        {
          userId: user.userId,
          role: typeof user.role === 'string' ? user.role : undefined,
        },
        'canManageProducts',
      )) !== true
    ) {
      throw new ForbiddenException('Nincs megfelelő bolti jogosultság.');
    }
    const store = await this.storeService.findOne(storeId, user);
    if (!store) throw new NotFoundException('A bolt nem található!');
    return store;
  }

  // A hivatkozások mindig a kupon saját boltjához tartoznak, admin esetén is.
  private async validateScope(
    storeId: string,
    scope: unknown,
    categoryId: unknown,
    productIds: unknown,
    manager?: EntityManager,
  ): Promise<Pick<Coupon, 'categoryId' | 'productIds'>> {
    if (scope === 'ALL_PRODUCTS') return { categoryId: null, productIds: null };
    if (scope === 'CATEGORY') {
      if (typeof categoryId !== 'string' || !isUUID(categoryId)) {
        throw new BadRequestException('Érvénytelen kuponkategória.');
      }
      const id = categoryId.toLowerCase();
      const category = await (manager ?? this.couponRepository.manager)
        .getRepository(Category)
        .findOne({
          where: { id, store: { id: storeId } },
          select: { id: true },
        });
      if (!category)
        throw new BadRequestException(
          'A kategória nem választható ebben a boltban.',
        );
      return { categoryId: id, productIds: null };
    }
    if (scope === 'SPECIFIC_PRODUCTS') {
      if (
        !Array.isArray(productIds) ||
        !productIds.length ||
        productIds.some((id) => typeof id !== 'string' || !isUUID(id))
      ) {
        throw new BadRequestException('Érvénytelen kupontermékek.');
      }
      const ids: string[] = Array.from(
        new Set(productIds.map((id: string) => id.toLowerCase())),
      );
      const products = await (
        manager ? manager.getRepository(Product) : this.productRepository
      ).find({
        where: { id: In(ids), storeId },
        select: { id: true, storeId: true },
      });
      const found = new Set(
        products
          .filter((p) => p.storeId === storeId.toLowerCase())
          .map((p) => p.id),
      );
      if (ids.some((id) => !found.has(id))) {
        throw new BadRequestException(
          'A termékek nem választhatók ebben a boltban.',
        );
      }
      return { categoryId: null, productIds: ids };
    }
    throw new BadRequestException('Érvénytelen kuponhatókör.');
  }

  // A PostgreSQL numeric(10,2) mezőket a driver szövegként is visszaadhatja.
  // A kérésben azonban kizárólag valódi számokat fogadunk el.
  private money(
    value: unknown,
    min: number,
    max = 99999999.99,
    persisted = false,
  ): number {
    const number =
      typeof value === 'number'
        ? value
        : persisted &&
            typeof value === 'string' &&
            /^\d+(?:\.\d{1,2})?$/.test(value)
          ? Number(value)
          : NaN;
    if (
      !Number.isFinite(number) ||
      number < min ||
      number > max ||
      Math.abs(number * 100 - Math.round(number * 100)) > 0.00001
    ) {
      throw new BadRequestException('Érvénytelen kuponösszeg.');
    }
    return number;
  }

  private integer(value: unknown, min: number): void {
    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      value < min ||
      value > 2147483647
    ) {
      throw new BadRequestException('Érvénytelen kupondarabszám vagy limit.');
    }
  }

  private expiry(value: unknown, persisted = false): Date | null {
    if (value === null || value === undefined) return null;
    // Dátum önmagában UTC éjfélt jelent; időpontnál kötelező az explicit zóna.
    const date =
      persisted && value instanceof Date
        ? value
        : typeof value === 'string' &&
            isISO8601(value, { strict: true, strictSeparator: true }) &&
            (/^\d{4}-\d{2}-\d{2}$/.test(value) ||
              /T.*(?:Z|[+-]\d{2}:?\d{2})$/.test(value))
          ? new Date(value)
          : null;
    if (!date || !Number.isFinite(date.getTime()))
      throw new BadRequestException('Érvénytelen lejárati idő.');
    return date;
  }

  private validateConfiguration(
    coupon: Partial<Coupon>,
    checkExpiry: boolean,
  ): void {
    if (
      coupon.discountType !== 'PERCENTAGE' &&
      coupon.discountType !== 'FIXED'
    ) {
      throw new BadRequestException('Érvénytelen kedvezménytípus.');
    }
    this.money(
      coupon.discountValue,
      0.01,
      coupon.discountType === 'PERCENTAGE' ? 100 : 99999999.99,
      true,
    );
    if (coupon.minOrderAmount != null)
      this.money(coupon.minOrderAmount, 0, 99999999.99, true);
    if (coupon.maxDiscountAmount != null)
      this.money(coupon.maxDiscountAmount, 0, 99999999.99, true);
    if (coupon.everyNthItem != null) this.integer(coupon.everyNthItem, 1);
    if (coupon.maxUses != null) this.integer(coupon.maxUses, 1);
    this.integer(coupon.usedCount, 0);
    if (typeof coupon.isActive !== 'boolean')
      throw new BadRequestException('Érvénytelen kuponállapot.');
    if (
      coupon.scope !== 'ALL_PRODUCTS' &&
      coupon.scope !== 'CATEGORY' &&
      coupon.scope !== 'SPECIFIC_PRODUCTS'
    ) {
      throw new BadRequestException('Érvénytelen kuponhatókör.');
    }
    if (
      (coupon.scope === 'CATEGORY' &&
        (typeof coupon.categoryId !== 'string' || !coupon.categoryId.trim())) ||
      (coupon.scope === 'SPECIFIC_PRODUCTS' &&
        (!Array.isArray(coupon.productIds) ||
          !coupon.productIds.length ||
          coupon.productIds.some((id) => typeof id !== 'string' || !id.trim())))
    ) {
      throw new BadRequestException('Hiányos kuponhatókör.');
    }
    const expiry = this.expiry(coupon.expiresAt, true);
    if (
      checkExpiry &&
      coupon.isActive &&
      expiry &&
      expiry.getTime() <= Date.now()
    ) {
      throw new BadRequestException('Ez a kupon már lejárt.');
    }
  }

  private validateInput(dto: Partial<CreateCouponDto>): void {
    if (dto.code !== undefined) this.normalizeCode(dto.code);
    if (
      dto.discountType !== undefined &&
      dto.discountType !== 'PERCENTAGE' &&
      dto.discountType !== 'FIXED'
    ) {
      throw new BadRequestException('Érvénytelen kedvezménytípus.');
    }
    if (dto.discountValue !== undefined) this.money(dto.discountValue, 0.01);
    if (dto.minOrderAmount != null) this.money(dto.minOrderAmount, 0);
    if (dto.maxDiscountAmount != null) this.money(dto.maxDiscountAmount, 0);
    if (dto.maxUses != null) this.integer(dto.maxUses, 1);
    if (dto.everyNthItem != null) this.integer(dto.everyNthItem, 1);
    if (dto.isActive !== undefined && typeof dto.isActive !== 'boolean')
      throw new BadRequestException('Érvénytelen kuponállapot.');
    if (
      dto.scope !== undefined &&
      !['ALL_PRODUCTS', 'CATEGORY', 'SPECIFIC_PRODUCTS'].includes(dto.scope)
    ) {
      throw new BadRequestException('Érvénytelen kuponhatókör.');
    }
    if (dto.expiresAt !== undefined) this.expiry(dto.expiresAt);
  }

  private async saveCoupon(
    coupon: Coupon,
    repo = this.couponRepository,
  ): Promise<Coupon> {
    try {
      return await repo.save(coupon);
    } catch (error) {
      // A unique index a párhuzamos kódmentésnél is érvényes (23505).
      if (
        (error as any)?.code === '23505' ||
        (error as any)?.driverError?.code === '23505'
      ) {
        throw new ConflictException(
          'Ez a kuponkód már foglalt ebben a boltban.',
        );
      }
      throw error;
    }
  }

  async create(
    storeId: string,
    dto: CreateCouponDto,
    user: CouponActor | undefined,
  ) {
    await this.ensureStoreAccess(storeId, user);

    this.validateInput(dto);
    const code = this.normalizeCode(dto.code);
    const scope = dto.scope ?? 'ALL_PRODUCTS';

    if (dto.discountType === 'PERCENTAGE' && Number(dto.discountValue) > 100) {
      throw new BadRequestException(
        'A százalékos kedvezmény nem lehet 100%-nál nagyobb.',
      );
    }
    const references = await this.validateScope(
      storeId,
      scope,
      dto.categoryId,
      dto.productIds,
    );

    const existing = await this.couponRepository.findOne({
      where: { storeId, code },
    });
    if (existing) {
      throw new ConflictException(
        `A(z) "${code}" kuponkód már létezik ebben a boltban.`,
      );
    }

    const coupon = this.couponRepository.create({
      storeId,
      code,
      discountType: dto.discountType,
      discountValue: this.money(dto.discountValue, 0.01),
      scope,
      ...references,
      everyNthItem:
        dto.everyNthItem && dto.everyNthItem > 1
          ? Number(dto.everyNthItem)
          : null,
      minOrderAmount: dto.minOrderAmount ?? null,
      maxDiscountAmount: dto.maxDiscountAmount ?? null,
      maxUses: dto.maxUses ?? null,
      expiresAt: this.expiry(dto.expiresAt),
      isActive: dto.isActive ?? true,
      usedCount: 0,
    });

    this.validateConfiguration(coupon, true);
    return this.saveCoupon(coupon);
  }

  async findAllByStore(storeId: string, user: CouponActor | undefined) {
    await this.ensureStoreAccess(storeId, user);
    return await this.couponRepository.find({
      where: { storeId },
      order: { createdAt: 'DESC' },
    });
  }

  async update(
    storeId: string,
    couponId: string,
    dto: UpdateCouponDto,
    user: CouponActor | undefined,
  ) {
    await this.ensureStoreAccess(storeId, user);

    // A kupon felhasználása és konfigurációjának módosítása ugyanazt a sort zárolja.
    return this.couponRepository.manager.transaction(async (manager) => {
      const repo = manager.getRepository(Coupon);
      const existing = await repo.findOne({
        where: { id: couponId, storeId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!existing) throw new NotFoundException('A kupon nem található.');
      this.validateInput(dto);
      const coupon = { ...existing };
      // Kizárólag letiltáskor hibás régi konfiguráció is kezelhető.
      if (
        dto.isActive === false &&
        Object.keys(dto).every(
          (key) => key === 'isActive' || (dto as any)[key] === undefined,
        )
      ) {
        coupon.isActive = false;
        return this.saveCoupon(coupon, repo);
      }

      if (dto.code !== undefined) {
        const normalized = this.normalizeCode(dto.code);
        const duplicate = await repo.findOne({
          where: { storeId, code: normalized },
        });
        if (duplicate && duplicate.id !== couponId) {
          throw new ConflictException(
            `A(z) "${normalized}" kuponkód már foglalt.`,
          );
        }
        coupon.code = normalized;
      }

      if (dto.discountType !== undefined)
        coupon.discountType = dto.discountType;
      if (dto.discountValue !== undefined) {
        if (
          coupon.discountType === 'PERCENTAGE' &&
          Number(dto.discountValue) > 100
        ) {
          throw new BadRequestException(
            'A százalékos kedvezmény nem lehet 100%-nál nagyobb.',
          );
        }
        coupon.discountValue = this.money(dto.discountValue, 0.01);
      }
      const scope = dto.scope !== undefined ? dto.scope : coupon.scope;
      const categoryId =
        dto.categoryId !== undefined ? dto.categoryId : coupon.categoryId;
      const productIds =
        dto.productIds !== undefined ? dto.productIds : coupon.productIds;
      // Hibás régi hivatkozású kupon is letiltható. Új hatókör vagy aktív
      // kupon mentése azonban mindig ellenőrzi a teljes eredő konfigurációt.
      if (
        dto.scope !== undefined ||
        dto.categoryId !== undefined ||
        dto.productIds !== undefined ||
        (dto.isActive ?? coupon.isActive) !== false
      ) {
        Object.assign(
          coupon,
          await this.validateScope(
            storeId,
            scope,
            categoryId,
            productIds,
            manager,
          ),
        );
      }
      coupon.scope = scope;
      if (dto.everyNthItem !== undefined) {
        coupon.everyNthItem =
          dto.everyNthItem && dto.everyNthItem > 1
            ? Number(dto.everyNthItem)
            : null;
      }
      if (dto.minOrderAmount !== undefined)
        coupon.minOrderAmount = dto.minOrderAmount;
      if (dto.maxDiscountAmount !== undefined)
        coupon.maxDiscountAmount = dto.maxDiscountAmount;
      if (dto.maxUses !== undefined) coupon.maxUses = dto.maxUses;
      if (dto.expiresAt !== undefined)
        coupon.expiresAt = this.expiry(dto.expiresAt);
      if (dto.isActive !== undefined) coupon.isActive = dto.isActive;

      this.validateConfiguration(coupon, true);
      return this.saveCoupon(coupon, repo);
    });
  }

  async remove(
    storeId: string,
    couponId: string,
    user: CouponActor | undefined,
  ) {
    await this.ensureStoreAccess(storeId, user);
    return this.couponRepository.manager.transaction(async (manager) => {
      const repo = manager.getRepository(Coupon);
      const coupon = await repo.findOne({
        where: { id: couponId, storeId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!coupon) throw new NotFoundException('A kupon nem található.');
      await repo.remove(coupon);
      return { deleted: true, id: couponId };
    });
  }

  private resolveCategoryIds(item: CouponCartItemInput, dbProd: any): string[] {
    const ids = new Set<string>();
    const addId = (val: any) => {
      if (typeof val === 'string' && val.trim()) ids.add(val.trim());
    };

    addId(item.categoryId);
    addId(dbProd?.category?.id);
    addId(dbProd?.categoryId);
    addId(dbProd?.category_id);

    if (Array.isArray(dbProd?.categories)) {
      for (const c of dbProd.categories) {
        addId(c?.id ?? c);
      }
    }

    return Array.from(ids);
  }

  // Public preview: prices and categories are exclusively server-owned. The
  // old evaluateCoupon contract remains available to the trusted checkout path.
  async previewCoupon(
    storeId: string,
    rawCode: string,
    items: Array<{ productId: string; quantity: number }>,
  ): Promise<CouponCalculationResult> {
    if (typeof storeId !== 'string' || !isUUID(storeId))
      throw new BadRequestException('Érvénytelen boltazonosító.');
    this.normalizeCode(rawCode);
    if (!Array.isArray(items) || items.length === 0 || items.length > 200) {
      throw new BadRequestException('A kosár 1–200 tételt tartalmazhat.');
    }
    const quantities = new Map<string, number>();
    for (const item of items) {
      if (
        !item ||
        typeof item.productId !== 'string' ||
        !isUUID(item.productId)
      ) {
        throw new BadRequestException('Érvénytelen termékazonosító.');
      }
      this.integer(item.quantity, 1);
      const id = item.productId.toLowerCase();
      const qty = (quantities.get(id) ?? 0) + item.quantity;
      this.integer(qty, 1);
      quantities.set(id, qty);
    }
    const products = await this.productRepository.find({
      where: { id: In([...quantities.keys()]), storeId: storeId.toLowerCase() },
      select: { id: true, storeId: true, price: true, categoryId: true },
    });
    const byId = new Map(products.map((p) => [p.id, p]));
    let totalCents = 0;
    const verified = items.map((item) => {
      const product = byId.get(item.productId.toLowerCase());
      if (!product || product.storeId !== storeId.toLowerCase()) {
        throw new BadRequestException(
          'A kosárban nem elérhető termék szerepel.',
        );
      }
      const unitPrice = this.money(product.price, 0, 99999999.99, true);
      totalCents += Math.round(unitPrice * 100) * item.quantity;
      if (!Number.isSafeInteger(totalCents))
        throw new BadRequestException('Túl nagy kosárérték.');
      return {
        productId: product.id,
        quantity: item.quantity,
        unitPrice,
        categoryId: product.categoryId ?? null,
      };
    });
    // Same order and arithmetic as checkout, including existing HUF rounding.
    const subtotal = verified.reduce(
      (sum, item) => sum + item.unitPrice * item.quantity,
      0,
    );
    const result = await this.evaluateCoupon(
      storeId.toLowerCase(),
      rawCode,
      subtotal,
      verified,
      undefined,
      false,
      products,
    );
    if (
      result.finalTotal > 99999999.99 ||
      result.discountAmount > 99999999.99
    ) {
      throw new BadRequestException('Túl nagy rendelési összeg.');
    }
    return result;
  }

  async evaluateCoupon(
    storeId: string,
    rawCode: string,
    subtotal: number,
    items?: CouponCartItemInput[],
    manager?: EntityManager,
    lockForConsumption = false,
    verifiedProducts?: Product[],
  ): Promise<CouponCalculationResult> {
    const repo = manager
      ? manager.getRepository(Coupon)
      : this.couponRepository;
    const prodRepo = manager
      ? manager.getRepository(Product)
      : this.productRepository;

    const code = this.normalizeCode(rawCode);
    const cleanSubtotal = Math.max(0, Number(subtotal) || 0);

    const coupon = await repo.findOne({
      where: { storeId, code },
      ...(lockForConsumption
        ? { lock: { mode: 'pessimistic_write' as const } }
        : {}),
    });
    if (!coupon || !coupon.isActive) {
      throw new BadRequestException('Érvénytelen vagy inaktív kuponkód.');
    }
    this.validateConfiguration(coupon, true);
    if (coupon.usedCount === 2147483647)
      throw new BadRequestException(
        'A kupon elérte a maximális felhasználási limitet.',
      );
    if (
      coupon.maxUses !== null &&
      coupon.maxUses !== undefined &&
      coupon.usedCount >= coupon.maxUses
    ) {
      throw new BadRequestException(
        'Ez a kupon elérte a maximális felhasználási limitet.',
      );
    }
    if (
      coupon.minOrderAmount !== null &&
      coupon.minOrderAmount !== undefined &&
      cleanSubtotal < Number(coupon.minOrderAmount)
    ) {
      throw new BadRequestException(
        `A kupon minimum ${Number(coupon.minOrderAmount).toLocaleString('hu-HU')} Ft kosárértéktől használható fel.`,
      );
    }

    let baseAmountForDiscount = cleanSubtotal;
    let eligibleUnitsCount = 0;
    const eligibleUnitsByItem = (items ?? []).map(() => 0);

    if (items && items.length > 0) {
      const productIds = Array.from(
        new Set(items.map((i) => i.productId).filter(Boolean)),
      );
      const dbProducts =
        verifiedProducts ??
        (productIds.length
          ? await prodRepo.find({
              where: { id: In(productIds) },
              relations: ['category'],
            })
          : []);
      const productMap = new Map(dbProducts.map((p) => [p.id, p]));

      // A kosár eredeti sorrendje határozza meg az everyNthItem pozícióit.
      // Nem építünk darabonkénti ártömböt: a jogosult pozíciók száma
      // két egész osztás különbsége (O(tételszám)).
      const nth = coupon.everyNthItem ?? 1;
      if (!Number.isSafeInteger(Number(nth)) || Number(nth) < 1) {
        throw new BadRequestException('Érvénytelen kuponbeállítás.');
      }
      let matchedCount = 0;
      let seen = 0;
      let baseCents = 0;
      for (const [index, item] of items.entries()) {
        const dbProd = productMap.get(item.productId);
        const catIds = this.resolveCategoryIds(item, dbProd);
        const eligible =
          coupon.scope === 'CATEGORY'
            ? Boolean(coupon.categoryId && catIds.includes(coupon.categoryId))
            : coupon.scope === 'SPECIFIC_PRODUCTS'
              ? Boolean(
                  Array.isArray(coupon.productIds) &&
                  coupon.productIds.includes(item.productId),
                )
              : true;
        if (!eligible) continue;
        matchedCount++;
        const qty = Number(item.quantity),
          price = Number(item.unitPrice);
        const cents = Math.round(price * 100);
        if (
          !Number.isSafeInteger(qty) ||
          qty <= 0 ||
          !Number.isSafeInteger(seen + qty) ||
          !Number.isSafeInteger(cents) ||
          cents < 0 ||
          Math.abs(price * 100 - cents) > 0.00001
        ) {
          throw new BadRequestException(
            'Érvénytelen kuponhoz tartozó rendelési tétel.',
          );
        }
        const count =
          Math.floor((seen + qty) / Number(nth)) -
          Math.floor(seen / Number(nth));
        seen += qty;
        eligibleUnitsByItem[index] = count;
        eligibleUnitsCount += count;
        baseCents += count * cents;
        if (!Number.isSafeInteger(baseCents))
          throw new BadRequestException('Túl nagy kuponalap.');
      }
      if (!matchedCount)
        throw new BadRequestException(
          'A kosárban lévő termékekre ez a kupon nem érvényes.',
        );
      if (!eligibleUnitsCount)
        throw new BadRequestException(
          `Ehhez a kuponhoz legalább ${nth} darab jogosult termékre van szükség a kosárban.`,
        );
      baseAmountForDiscount = baseCents / 100;
    }

    let rawDiscount = 0;
    if (coupon.discountType === 'PERCENTAGE') {
      rawDiscount =
        (baseAmountForDiscount * Number(coupon.discountValue)) / 100;
      if (
        coupon.maxDiscountAmount !== null &&
        coupon.maxDiscountAmount !== undefined
      ) {
        rawDiscount = Math.min(rawDiscount, Number(coupon.maxDiscountAmount));
      }
    } else {
      rawDiscount = Math.min(
        Number(coupon.discountValue),
        baseAmountForDiscount,
      );
    }

    const discountAmount = Math.min(
      cleanSubtotal,
      Math.max(0, Math.round(rawDiscount)),
    );
    const finalTotal = Math.max(0, Math.round(cleanSubtotal - discountAmount));

    return {
      coupon,
      subtotal: cleanSubtotal,
      eligibleSubtotal: Math.round(baseAmountForDiscount),
      eligibleUnitsCount,
      eligibleUnitsByItem,
      discountAmount,
      finalTotal,
    };
  }

  async consumeCouponInTransaction(
    storeId: string,
    rawCode: string,
    subtotal: number,
    items: CouponCartItemInput[],
    manager: EntityManager,
  ): Promise<{
    couponId: string;
    couponCode: string;
    discountAmount: number;
    finalTotal: number;
    eligibleUnitsByItem: number[];
  }> {
    if (!manager?.queryRunner?.isTransactionActive) {
      throw new ConflictException(
        'A kupon felhasználásához aktív tranzakció szükséges.',
      );
    }
    // A limitet csak a sorzár megszerzése után olvassuk és ellenőrizzük.
    // A külső rendelési tranzakció tartja a zárat egészen a commit/rollback pillanatáig.
    const result = await this.evaluateCoupon(
      storeId,
      rawCode,
      subtotal,
      items,
      manager,
      true,
    );
    // A számítás közben is lejárhat a kupon; közvetlenül az írás előtt ellenőrizzük újra.
    this.validateConfiguration(result.coupon, true);
    const changed = await manager.increment(
      Coupon,
      { id: result.coupon.id, storeId },
      'usedCount',
      1,
    );
    if (changed.affected !== 1) {
      throw new ConflictException('A kupon felhasználása nem rögzíthető.');
    }

    return {
      couponId: result.coupon.id,
      couponCode: result.coupon.code,
      eligibleUnitsByItem: result.eligibleUnitsByItem,
      discountAmount: result.discountAmount,
      finalTotal: result.finalTotal,
    };
  }

  async findAllForAdmin(storeId?: string, user?: CouponActor) {
    this.requireActor(user);
    if (!this.isAdmin(user))
      throw new ForbiddenException('Adminisztrátori jogosultság szükséges.');
    if (
      storeId !== undefined &&
      (typeof storeId !== 'string' || !isUUID(storeId))
    ) {
      throw new BadRequestException('Érvénytelen boltazonosító.');
    }
    return await this.couponRepository.find({
      where: storeId ? { storeId } : {},
      relations: { store: true },
      select: { store: { id: true, name: true, slug: true } },
      order: { createdAt: 'DESC' },
    });
  }
}
