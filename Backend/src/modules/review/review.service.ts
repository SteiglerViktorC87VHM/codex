import { auditedTransaction } from '../audit-log/audited-transaction';
import { paginated, type ListPage } from '../../config/list-page';
import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager } from 'typeorm';
import { Review } from './entities/review.entity';
import { Product } from '../product/entities/product.entity';
import { Order } from '../order/entities/order.entity';
import {
  CreateReviewDto,
  UpdateReviewDto,
  StoreReplyReviewDto,
  FlagReviewDto,
} from './dto/review.dto';
import {
  StoreAccessService,
  type StoreActor,
} from '../store-team/store-access.service';
import { AuditLogService } from '../audit-log/audit-log.service';

type ReviewActor = Omit<StoreActor, 'role'> & {
  role?: unknown;
  roles?: unknown;
  sub?: string;
  id?: string;
};

function reviewStoreActor(user: ReviewActor | undefined): StoreActor {
  return {
    userId: user?.userId,
    role: typeof user?.role === 'string' ? user.role : undefined,
  };
}

@Injectable()
export class ReviewService {
  private readonly verifiedStatuses = ['DELIVERED'];

  constructor(
    @InjectRepository(Review)
    private readonly reviewRepository: Repository<Review>,
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,
    private readonly storeAccess: StoreAccessService,
    private readonly dataSource: DataSource,
    private readonly auditLogService: AuditLogService,
  ) {}

  private extractUserId(user: ReviewActor | undefined): string {
    const id = user?.userId || user?.sub || user?.id;
    if (typeof id !== 'string' || !id)
      throw new ForbiddenException('Érvénytelen felhasználói azonosító.');
    return id;
  }

  private isAdmin(user: ReviewActor | undefined): boolean {
    const rawRoles = user?.role || user?.roles;
    const roles = Array.isArray(rawRoles) ? rawRoles : [rawRoles];
    return roles.some(
      (r) => typeof r === 'string' && r.toUpperCase() === 'ADMIN',
    );
  }

  private extractReviewSnapshot(review: Review) {
    return {
      rating: review.rating,
      title: review.title ?? null,
      comment: review.comment ?? null,
      isVerifiedPurchase: Boolean(review.isVerifiedPurchase),
    };
  }

  private buildReviewDiff(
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
        JSON.stringify(beforeSnapshot[key] ?? null) !==
        JSON.stringify(afterSnapshot[key] ?? null)
      ) {
        diff[key] = {
          before: beforeSnapshot[key] ?? null,
          after: afterSnapshot[key] ?? null,
        };
      }
    }

    return Object.keys(diff).length > 0 ? diff : null;
  }

  private async hasVerifiedPurchase(
    userId: string,
    storeId: string,
    productId: string,
    manager?: EntityManager,
  ): Promise<boolean> {
    const orderRepo = manager
      ? manager.getRepository(Order)
      : this.orderRepository;

    const count = await orderRepo
      .createQueryBuilder('order')
      .innerJoin('order.items', 'item')
      .where('order.user_id = :userId', { userId })
      .andWhere('order.store_id = :storeId', { storeId })
      .andWhere('item.product_id = :productId', { productId })
      .andWhere('order.status IN (:...statuses)', {
        statuses: this.verifiedStatuses,
      })
      .getCount();

    return count > 0;
  }

  private async recalculateProductRating(
    productId: string,
    manager: EntityManager,
  ) {
    const reviewRepo = manager.getRepository(Review);
    const productRepo = manager.getRepository(Product);

    const agg = await reviewRepo
      .createQueryBuilder('review')
      .select('COUNT(review.id)', 'count')
      .addSelect('COALESCE(AVG(review.rating), 0)', 'avg')
      .where('review.productId = :productId', { productId })
      .andWhere('review.deletedAt IS NULL')
      .getRawOne();

    const count = parseInt(agg?.count || '0', 10);
    const avg = count > 0 ? Number(parseFloat(agg?.avg || '0').toFixed(2)) : 0;

    await productRepo.update(productId, {
      reviewCount: count,
      averageRating: avg,
    });
  }

  async findByProduct(productId: string, verifiedOnly = false) {
    const qb = this.reviewRepository
      .createQueryBuilder('review')
      .leftJoin('review.user', 'user')
      .addSelect(['user.id', 'user.username'])
      .where('review.productId = :productId', { productId })
      .andWhere('review.deletedAt IS NULL')
      .orderBy('review.createdAt', 'DESC');

    if (verifiedOnly) {
      qb.andWhere('review.isVerifiedPurchase = :verified', { verified: true });
    }

    const reviews = await qb.getMany();
    return reviews.map((r) => ({
      id: r.id,
      productId: r.productId,
      storeId: r.storeId,
      rating: r.rating,
      title: r.title,
      comment: r.comment,
      isVerifiedPurchase: r.isVerifiedPurchase,
      storeReply: r.storeReply,
      storeReplyAt: r.storeReplyAt,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      authorName: r.user?.username || 'Vásárló',
    }));
  }

  async findPublicStoreReviews(
    storeId: string,
    page: ListPage,
    filters: {
      products: string[];
      reviews: string[];
      rating?: number;
      ratings?: number[];
      sort?: 'newest' | 'oldest' | 'highest' | 'lowest';
      verified: boolean;
    },
  ) {
    const qb = this.reviewRepository
      .createQueryBuilder('review')
      .innerJoin('review.product', 'product', 'product.storeId = :storeId')
      .addSelect(['product.id', 'product.name'])
      .leftJoin('review.user', 'user')
      .addSelect(['user.id', 'user.username'])
      .where('review.storeId = :storeId', { storeId })
      .andWhere('review.deletedAt IS NULL');
    if (filters.sort === 'highest' || filters.sort === 'lowest') {
      qb.orderBy('review.rating', filters.sort === 'highest' ? 'DESC' : 'ASC');
    }
    const chronology = filters.sort === 'oldest' ? 'ASC' : 'DESC';
    qb.addOrderBy('review.createdAt', chronology).addOrderBy(
      'review.id',
      chronology,
    );
    if (filters.products.length)
      qb.andWhere('review.productId IN (:...products)', {
        products: filters.products,
      });
    if (filters.reviews.length)
      qb.andWhere('review.id IN (:...reviews)', { reviews: filters.reviews });
    if (filters.rating !== undefined)
      qb.andWhere('review.rating = :rating', { rating: filters.rating });
    if (filters.ratings?.length)
      qb.andWhere('review.rating IN (:...ratings)', {
        ratings: filters.ratings,
      });
    if (filters.verified) qb.andWhere('review.isVerifiedPurchase = TRUE');
    const [reviews, total] = await qb
      .skip(page.offset)
      .take(page.limit)
      .getManyAndCount();
    return paginated(
      [
        reviews.map((review) => ({
          id: review.id,
          productId: review.productId,
          productName: review.product?.name,
          rating: review.rating,
          title: review.title,
          comment: review.comment,
          isVerifiedPurchase: review.isVerifiedPurchase,
          storeReply: review.storeReply,
          createdAt: review.createdAt,
          authorName: review.user?.username || 'Vásárló',
        })),
        total,
      ],
      page,
    );
  }

  async publicStoreSummary(storeId: string) {
    const rows = await this.reviewRepository
      .createQueryBuilder('review')
      .innerJoin('review.product', 'product', 'product.storeId = :storeId')
      .where('review.storeId = :storeId', { storeId })
      .andWhere('review.deletedAt IS NULL')
      .select('review.rating', 'rating')
      .addSelect('COUNT(*)::integer', 'count')
      .groupBy('review.rating')
      .getRawMany<{ rating: number; count: number }>();
    const distribution = Array<number>(5).fill(0);
    for (const { rating, count } of rows) {
      if (rating >= 1 && rating <= 5 && Number.isInteger(rating))
        distribution[rating - 1] = count;
    }
    const count = distribution.reduce((sum, value) => sum + value, 0);
    const weighted = distribution.reduce(
      (sum, value, index) => sum + value * (index + 1),
      0,
    );
    return {
      count,
      average: count ? Math.round((weighted * 100) / count) / 100 : null,
      distribution,
    };
  }

  async findPublicReviewProducts(storeId: string, search?: string) {
    const qb = this.productRepository
      .createQueryBuilder('product')
      .select(['product.id', 'product.name'])
      .where('product.storeId = :storeId', { storeId });
    const text = search?.trim();
    if (text)
      qb.andWhere('strpos(lower(product.name), lower(:text)) > 0', { text });
    const products = await qb
      .orderBy('product.name', 'ASC')
      .addOrderBy('product.id', 'ASC')
      .take(50)
      .getMany();
    return products.map(({ id, name }) => ({ id, name }));
  }

  async findByStore(
    storeId: string,
    user: ReviewActor | undefined,
    onlyFlagged = false,
    page?: ListPage,
  ) {
    if (!this.isAdmin(user)) {
      await this.storeAccess.validateStoreAccess(
        storeId,
        reviewStoreActor(user),
        'canManageReviews',
      );
    }

    const qb = this.reviewRepository
      .createQueryBuilder('review')
      .leftJoin('review.user', 'user')
      .addSelect(['user.id', 'user.username', 'user.email'])
      .leftJoin('review.product', 'product')
      .addSelect(['product.id', 'product.name', 'product.imageUrl'])
      .where('review.storeId = :storeId', { storeId })
      .andWhere('review.deletedAt IS NULL')
      .orderBy('review.isFlagged', 'DESC')
      .addOrderBy('review.createdAt', 'DESC');

    if (onlyFlagged) {
      qb.andWhere('review.isFlagged = :flagged', { flagged: true });
    }

    const [reviews, total] = page
      ? await qb
          .addOrderBy('review.id', 'DESC')
          .skip(page.offset)
          .take(page.limit)
          .getManyAndCount()
      : ([await qb.getMany(), 0] as const);
    const items = reviews.map((r) => ({
      ...r,
      authorName: r.user?.username || 'Vásárló',
      user: undefined,
    }));
    return page ? paginated([items, total], page) : items;
  }

  async findAllForAdmin(
    filters?: { storeId?: string; onlyFlagged?: boolean },
    page?: ListPage,
  ) {
    const qb = this.reviewRepository
      .createQueryBuilder('review')
      .withDeleted()
      .leftJoin('review.user', 'user')
      .addSelect(['user.id', 'user.username', 'user.email'])
      .leftJoin('review.product', 'product')
      .addSelect(['product.id', 'product.name'])
      .leftJoin('review.store', 'store')
      .addSelect(['store.id', 'store.name', 'store.slug'])
      .orderBy('review.createdAt', 'DESC');

    if (filters?.storeId) {
      qb.andWhere('review.storeId = :storeId', { storeId: filters.storeId });
    }
    if (filters?.onlyFlagged) {
      qb.andWhere('review.isFlagged = :flagged', { flagged: true });
      qb.andWhere('review.deletedAt IS NULL');
    }

    const [reviews, total] = page
      ? await qb
          .addOrderBy('review.id', 'DESC')
          .skip(page.offset)
          .take(page.limit)
          .getManyAndCount()
      : ([await qb.getMany(), 0] as const);
    const items = reviews.map((r) => ({
      ...r,
      authorName: r.user?.username || 'Vásárló',
      user: undefined,
    }));
    return page ? paginated([items, total], page) : items;
  }

  async eligibleStoreReviewProducts(
    storeId: string,
    user: ReviewActor | undefined,
    search?: string,
  ) {
    const userId = this.extractUserId(user);
    const options = this.orderRepository
      .createQueryBuilder('purchase')
      .innerJoin('purchase.items', 'item')
      .innerJoin(
        Product,
        'product',
        'product.id = item.product_id AND product.storeId = :storeId',
      )
      .leftJoin(
        Review,
        'mine',
        'mine.productId = product.id AND mine.userId = :userId AND mine.deletedAt IS NULL',
      )
      .where('purchase.store_id = :storeId AND purchase.user_id = :userId', {
        storeId,
        userId,
      })
      .andWhere('purchase.status IN (:...statuses)', {
        statuses: this.verifiedStatuses,
      })
      .select('product.id', 'id')
      .addSelect('product.name', 'name')
      .addSelect('mine.id', 'reviewId')
      .addSelect('mine.rating', 'rating')
      .addSelect('mine.title', 'title')
      .addSelect('mine.comment', 'comment')
      .orderBy('product.name', 'ASC')
      .addOrderBy('product.id', 'ASC')
      .distinct(true)
      .limit(50);
    const term = search?.trim();
    if (term)
      options.andWhere('strpos(lower(product.name), lower(:term)) > 0', {
        term,
      });
    return options.getRawMany<{
      id: string;
      name: string;
      reviewId: string | null;
      rating: number | null;
      title: string | null;
      comment: string | null;
    }>();
  }

  async create(
    productId: string,
    dto: CreateReviewDto,
    user: ReviewActor | undefined,
    requireDeliveredForStore?: string,
  ) {
    const userId = this.extractUserId(user);

    const saved = await auditedTransaction(
      this.dataSource,
      this.auditLogService,
      async (manager, emit) => {
        const product = await manager.findOne(Product, {
          where: { id: productId },
        });
        if (
          !product ||
          (requireDeliveredForStore &&
            product.storeId !== requireDeliveredForStore)
        ) {
          throw new NotFoundException('A termék nem található.');
        }

        const existing = await manager.findOne(Review, {
          where: { productId, userId },
        });
        if (existing) {
          throw new ConflictException(
            'Ehhez a termékhez már írtál értékelést (szerkeszteni tudod).',
          );
        }

        const isVerifiedPurchase = await this.hasVerifiedPurchase(
          userId,
          product.storeId,
          product.id,
          manager,
        );

        if (requireDeliveredForStore && !isVerifiedPurchase) {
          throw new ForbiddenException(
            'Itt csak kézbesített, saját bolti rendelés terméke értékelhető.',
          );
        }

        const review = manager.create(Review, {
          productId: product.id,
          storeId: product.storeId,
          userId,
          rating: dto.rating,
          title: dto.title?.trim() || null,
          comment: dto.comment?.trim() || null,
          isVerifiedPurchase,
          isFlagged: false,
        });

        const savedReview = await manager.save(review);
        await this.recalculateProductRating(product.id, manager);

        emit({
          user,
          storeId: savedReview.storeId ?? null,
          action: 'REVIEW_CREATED',
          entityType: 'REVIEW',
          entityId: savedReview.id,
          metadata: {
            productId: savedReview.productId,
            rating: savedReview.rating,
            title: savedReview.title ?? null,
            comment: savedReview.comment ?? null,
            isVerifiedPurchase: Boolean(savedReview.isVerifiedPurchase),
          },
        });
        return savedReview;
      },
    );

    return saved;
  }

  async updateOwn(
    reviewId: string,
    dto: UpdateReviewDto,
    user: ReviewActor | undefined,
  ) {
    const userId = this.extractUserId(user);

    const saved = await auditedTransaction(
      this.dataSource,
      this.auditLogService,
      async (manager, emit) => {
        const review = await manager.findOne(Review, {
          where: { id: reviewId },
        });
        if (!review) {
          throw new NotFoundException('Az értékelés nem található.');
        }
        if (review.userId !== userId) {
          throw new ForbiddenException(
            'Csak a saját értékelésedet módosíthatod.',
          );
        }

        const beforeSnapshot = this.extractReviewSnapshot(review);

        if (dto.rating !== undefined) review.rating = dto.rating;
        if (dto.title !== undefined) review.title = dto.title?.trim() || null;
        if (dto.comment !== undefined)
          review.comment = dto.comment?.trim() || null;

        // Frissítjük a hitelesített vásárlás státuszt is, ha közben kézbesítve lett a rendelés
        review.isVerifiedPurchase = await this.hasVerifiedPurchase(
          userId,
          review.storeId,
          review.productId,
          manager,
        );

        const savedReview = await manager.save(review);
        await this.recalculateProductRating(review.productId, manager);

        const afterSnapshot = this.extractReviewSnapshot(savedReview);
        emit({
          user,
          storeId: savedReview.storeId ?? null,
          action: 'REVIEW_UPDATED',
          entityType: 'REVIEW',
          entityId: savedReview.id,
          metadata: {
            productId: savedReview.productId,
            changes: this.buildReviewDiff(beforeSnapshot, afterSnapshot) ?? {},
          },
        });
        return savedReview;
      },
    );

    return saved;
  }

  async removeReview(
    reviewId: string,
    user: ReviewActor | undefined,
    resolve = false,
  ) {
    const userId = this.extractUserId(user);
    const admin = this.isAdmin(user);

    await auditedTransaction(
      this.dataSource,
      this.auditLogService,
      async (manager, emit) => {
        const review = await manager.findOne(Review, {
          where: { id: reviewId },
        });
        if (!review) {
          throw new NotFoundException('Az értékelés nem található.');
        }

        const isAuthor = review.userId === userId;
        if (!isAuthor && !admin) {
          throw new ForbiddenException(
            'A bolt csapata nem törölhet vevői értékelést — jelentheted moderációra az adminnak.',
          );
        }

        const snapshot = {
          id: review.id,
          productId: review.productId,
          storeId: review.storeId,
          authorUserId: review.userId,
          rating: review.rating,
          title: review.title ?? null,
          comment: review.comment ?? null,
          isVerifiedPurchase: Boolean(review.isVerifiedPurchase),
          wasFlagged: Boolean(review.isFlagged),
          flagReason: review.flagReason ?? null,
        };

        review.deletedByUserId = userId;
        review.isFlagged = false;
        await manager.save(review);
        await manager.softDelete(Review, review.id);

        await this.recalculateProductRating(review.productId, manager);

        emit({
          user,
          storeId: snapshot.storeId ?? null,
          action: 'REVIEW_DELETED',
          entityType: 'REVIEW',
          entityId: snapshot.id,
          metadata: {
            productId: snapshot.productId,
            deletedSnapshot: snapshot,
          },
        });
        if (resolve) {
          emit({
            user,
            storeId: review.storeId ?? null,
            action: 'REVIEW_FLAG_RESOLVED',
            entityType: 'REVIEW',
            entityId: review.id,
            metadata: {
              productId: review.productId,
              resolution: 'DELETED',
              previousReason: review.flagReason ?? null,
            },
          });
        }
      },
    );

    return { message: 'Értékelés eltávolítva.' };
  }

  async replyAsStore(
    reviewId: string,
    dto: StoreReplyReviewDto,
    user: ReviewActor | undefined,
  ) {
    const userId = this.extractUserId(user);
    const review = await this.reviewRepository.findOne({
      where: { id: reviewId },
    });
    if (!review) {
      throw new NotFoundException('Az értékelés nem található.');
    }

    if (!this.isAdmin(user)) {
      await this.storeAccess.validateStoreAccess(
        review.storeId,
        reviewStoreActor(user),
        'canManageReviews',
      );
    }

    if (!dto.reply || !dto.reply.trim()) {
      throw new BadRequestException('A válasz szövege nem lehet üres.');
    }

    const previousReply = review.storeReply ?? null;
    review.storeReply = dto.reply.trim();
    review.storeReplyByUserId = userId;
    review.storeReplyAt = new Date();

    const saved = await auditedTransaction(
      this.dataSource,
      this.auditLogService,
      async (manager, emit) => {
        const saved = await manager.save(review);
        emit({
          user,
          storeId: saved.storeId ?? null,
          action: 'REVIEW_STORE_REPLIED',
          entityType: 'REVIEW',
          entityId: saved.id,
          metadata: {
            productId: saved.productId,
            previousReply,
            storeReply: saved.storeReply,
          },
        });
        return saved;
      },
    );

    return saved;
  }

  async flagReview(
    reviewId: string,
    dto: FlagReviewDto,
    user: ReviewActor | undefined,
  ) {
    const userId = this.extractUserId(user);
    const review = await this.reviewRepository.findOne({
      where: { id: reviewId },
    });
    if (!review) {
      throw new NotFoundException('Az értékelés nem található.');
    }

    if (!this.isAdmin(user)) {
      await this.storeAccess.validateStoreAccess(
        review.storeId,
        reviewStoreActor(user),
        'canManageReviews',
      );
    }

    if (!dto.reason || !dto.reason.trim()) {
      throw new BadRequestException('A jelentés indoklása kötelező.');
    }

    review.isFlagged = true;
    review.flagReason = dto.reason.trim();
    review.flaggedByUserId = userId;
    review.flaggedAt = new Date();

    const saved = await auditedTransaction(
      this.dataSource,
      this.auditLogService,
      async (manager, emit) => {
        const saved = await manager.save(review);
        emit({
          user,
          storeId: saved.storeId ?? null,
          action: 'REVIEW_FLAGGED',
          entityType: 'REVIEW',
          entityId: saved.id,
          metadata: {
            productId: saved.productId,
            reason: saved.flagReason,
          },
        });
        return saved;
      },
    );

    return saved;
  }

  async resolveFlag(
    reviewId: string,
    deleteReview: boolean,
    user: ReviewActor | undefined,
  ) {
    const review = await this.reviewRepository.findOne({
      where: { id: reviewId },
    });
    if (!review) {
      throw new NotFoundException('Az értékelés nem található.');
    }

    const previousReason = review.flagReason ?? null;

    if (deleteReview) {
      const result = await this.removeReview(reviewId, user, true);

      return result;
    }

    review.isFlagged = false;
    review.flagReason = null;
    review.flaggedByUserId = null;
    review.flaggedAt = null;

    const saved = await auditedTransaction(
      this.dataSource,
      this.auditLogService,
      async (manager, emit) => {
        const saved = await manager.save(review);
        emit({
          user,
          storeId: saved.storeId ?? null,
          action: 'REVIEW_FLAG_RESOLVED',
          entityType: 'REVIEW',
          entityId: saved.id,
          metadata: {
            productId: saved.productId,
            resolution: 'DISMISSED',
            previousReason,
          },
        });
        return saved;
      },
    );

    return saved;
  }
}
