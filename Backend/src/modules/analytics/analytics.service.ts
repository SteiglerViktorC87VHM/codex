import {
  Injectable,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Order } from '../order/entities/order.entity';
import { Product } from '../product/entities/product.entity';
import { Store } from '../store/entities/store.entity';
import { User } from '../user/entities/user.entity';
import { WebhookEvent } from '../webhook-event/entities/webhook-event.entity';
import {
  StoreAccessService,
  type StoreActor,
} from '../store-team/store-access.service';

@Injectable()
export class AnalyticsService {
  constructor(
    @InjectRepository(Order) private orderRepository: Repository<Order>,
    @InjectRepository(Product) private productRepository: Repository<Product>,
    @InjectRepository(Store) private storeRepository: Repository<Store>,
    @InjectRepository(User) private userRepository: Repository<User>,
    @InjectRepository(WebhookEvent)
    private webhookRepository: Repository<WebhookEvent>,

    private storeAccess: StoreAccessService,
  ) {}

  async getStoreAnalytics(
    storeId: string,
    user: StoreActor | undefined,
    fullCalendar = false,
  ) {
    if (
      (await this.storeAccess.validateStoreAccess(
        storeId,
        user,
        'canManageAnalytics',
      )) !== true
    ) {
      throw new ForbiddenException();
    }
    if (!(await this.storeRepository.existsBy({ id: storeId })))
      throw new NotFoundException('A bolt nem található!');
    const orders = () =>
      this.orderRepository
        .createQueryBuilder('orders')
        .where('orders.store_id = :storeId', { storeId });
    const activeSales = () =>
      orders().andWhere('orders.status <> :cancelled', {
        cancelled: 'CANCELLED',
      });
    // Group instants by UTC day, independently of the database session.
    const day = fullCalendar
      ? "TO_CHAR(orders.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')"
      : "TO_CHAR(orders.created_at AT TIME ZONE 'UTC', 'MM.DD')";
    const category = "COALESCE(NULLIF(category.name, ''), 'Általános')";

    const [totals, productsCount, sales, categories] = await Promise.all([
      orders()
        .select('COUNT(*)', 'count')
        .addSelect(
          "COUNT(*) FILTER (WHERE orders.status IN ('PENDING', 'PROCESSING'))",
          'active',
        )
        .addSelect(
          "COALESCE(SUM(orders.total) FILTER (WHERE orders.status <> 'CANCELLED'), 0)",
          'revenue',
        )
        .getRawOne<{ count: string; active: string; revenue: string }>(),
      this.productRepository.countBy({ storeId }),
      activeSales()
        .select(day, 'date')
        .addSelect('SUM(orders.total)', 'sales')
        .groupBy(day)
        .orderBy(day, 'ASC')
        .getRawMany<{ date: string; sales: string }>(),
      activeSales()
        .innerJoin('orders.items', 'item')
        .leftJoin('item.product', 'product', 'product.storeId = :storeId')
        .leftJoin(
          'product.category',
          'category',
          'category."storeId" = :storeId',
        )
        .select(category, 'name')
        .addSelect('SUM(item.quantity)', 'count')
        .groupBy(category)
        .orderBy(category, 'ASC')
        .getRawMany<{ name: string; count: string }>(),
    ]);

    const stats = [
      {
        label: 'Összes bevétel',
        value: `${Number(totals?.revenue ?? 0).toLocaleString('hu-HU')} Ft`,
        change: '-',
        color: 'text-green-400',
      },
      {
        label: 'Aktív rendelések',
        value: `${totals?.active ?? 0} db`,
        change: '-',
        color: 'text-blue-400',
      },
      {
        label: 'Termékek száma',
        value: `${productsCount} db`,
        change: '-',
        color: 'text-purple-400',
      },
      {
        label: 'Összes rendelés',
        value: `${totals?.count ?? 0} db`,
        change: '-',
        color: 'text-orange-400',
      },
    ];
    return {
      stats,
      salesData: sales.length
        ? sales.map((row) => ({ ...row, sales: Number(row.sales) }))
        : [{ date: 'Nincs adat', sales: 0 }],
      categoryData: categories.length
        ? categories.map((row) => ({ ...row, count: Number(row.count) }))
        : [{ name: 'Nincs eladás', count: 0 }],
    };
  }

  // --- GLOBÁLIS PLATFORM ANALITIKA (SZUPERADMIN) ---
  async getPlatformAnalytics(fullCalendar = false) {
    const [orderTotals, successfulWebhooks, storeDates, userDates] =
      await Promise.all([
        this.orderRepository
          .createQueryBuilder('orders')
          .select('COALESCE(SUM(orders.total), 0)', 'revenue')
          .where('orders.status != :cancelled', { cancelled: 'CANCELLED' })
          .getRawOne<{ revenue: string }>(),
        this.webhookRepository.count(),
        this.countByCalendarDay(this.storeRepository, fullCalendar),
        this.countByCalendarDay(this.userRepository, fullCalendar),
      ]);
    const platformRevenue = Number(orderTotals?.revenue ?? 0);
    const totalStoresCount = storeDates.reduce(
      (total, row) => total + Number(row.count),
      0,
    );
    const totalUsersCount = userDates.reduce(
      (total, row) => total + Number(row.count),
      0,
    );

    // 2. Formázott statisztikai kártyák a frontend számára
    const globalStats = [
      {
        label: 'Összes Bolt',
        value: `${totalStoresCount} db`,
        change: '-',
        color: 'text-indigo-400',
      },
      {
        label: 'Regisztrált Felhasználók',
        value: `${totalUsersCount} fő`,
        change: '-',
        color: 'text-blue-400',
      },
      {
        label: 'Platform Teljes Bevétel',
        value: `${platformRevenue.toLocaleString('hu-HU')} Ft`,
        change: '-',
        color: 'text-green-400',
      },
      {
        label: 'Webhook Események',
        value: `${successfulWebhooks}`,
        change: '-',
        color: 'text-emerald-400',
      },
    ];

    const growthMap = new Map<string, { users: number; stores: number }>();
    for (const row of storeDates) {
      growthMap.set(row.date, { stores: Number(row.count), users: 0 });
    }
    for (const row of userDates) {
      const growth = growthMap.get(row.date) ?? { stores: 0, users: 0 };
      growthMap.set(row.date, { ...growth, users: Number(row.count) });
    }

    // Göngyölített (kumulált) összegzés napi szinten, hogy szép emelkedő vonal legyen
    let cumulativeUsers = 0;
    let cumulativeStores = 0;

    const platformGrowth = Array.from(growthMap, ([date, data]) => ({
      date,
      ...data,
    }))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((entry) => {
        cumulativeUsers += entry.users;
        cumulativeStores += entry.stores;
        return {
          date: entry.date,
          users: cumulativeUsers,
          stores: cumulativeStores,
        };
      });

    return {
      globalStats,
      platformGrowth:
        platformGrowth.length > 0
          ? platformGrowth
          : [{ date: 'Nincs adat', users: 0, stores: 0 }],
    };
  }

  private countByCalendarDay(
    repository: Repository<User> | Repository<Store>,
    fullCalendar: boolean,
  ) {
    return repository
      .createQueryBuilder('record')
      .select(
        `TO_CHAR(record."createdAt" AT TIME ZONE 'UTC', '${fullCalendar ? 'YYYY-MM-DD' : 'MM.DD'}')`,
        'date',
      )
      .addSelect('COUNT(*)', 'count')
      .groupBy('1')
      .getRawMany<{ date: string; count: string }>();
  }
}
