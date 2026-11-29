import { Injectable, ForbiddenException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Order } from '../order/entities/order.entity';
import { Product } from '../product/entities/product.entity';
import { Store } from '../store/entities/store.entity'; 
import { User } from '../user/entities/user.entity';   
import { StoreService } from '../store/store.service'; 
import { WebhookEvent } from '../webhook-event/entities/webhook-event.entity';
import { StoreTeamService } from '../store-team/store-team.service';


@Injectable()
export class AnalyticsService {
  constructor(
    @InjectRepository(Order) private orderRepository: Repository<Order>,
    @InjectRepository(Product) private productRepository: Repository<Product>,
    @InjectRepository(Store) private storeRepository: Repository<Store>,
    @InjectRepository(User) private userRepository: Repository<User>,
    @InjectRepository(WebhookEvent) private webhookRepository: Repository<WebhookEvent>,

    private storeService: StoreService, 
    private storeTeamService: StoreTeamService,
  ) {}

  // Átvesszük a user paramétert
async getStoreAnalytics(storeId: string, user: any) {
  const store = await this.storeService.findOne(storeId);
  if (!store) {
    throw new NotFoundException('A bolt nem található!');
  }

  // --- HIVATALOS CSAPATTAGSÁG ÉS JOGOSULTSÁG ELLENŐRZÉS ---
  await this.storeTeamService.validateStoreAccess(storeId, user, 'canManageAnalytics');


    const orders = await this.orderRepository.find({
      where: { store_id: storeId },
      relations: ['items', 'items.product', 'items.product.category'],
    });

    const productsCount = await this.productRepository.count({
      where: { storeId: storeId },
    });

    const activeOrders = orders.filter(
      (o) => o.status === 'PENDING' || o.status === 'PROCESSING'
    );

    const totalRevenue = orders
      .filter((o) => o.status !== 'CANCELLED')
      .reduce((sum, order) => sum + Number(order.total), 0);

    const stats = [
      { label: 'Összes bevétel', value: `${totalRevenue.toLocaleString('hu-HU')} Ft`, change: '-', color: 'text-green-400' },
      { label: 'Aktív rendelések', value: `${activeOrders.length} db`, change: '-', color: 'text-blue-400' },
      { label: 'Termékek száma', value: `${productsCount} db`, change: '-', color: 'text-purple-400' },
      { label: 'Összes rendelés', value: `${orders.length} db`, change: '-', color: 'text-orange-400' },
    ];

    const salesMap = new Map<string, number>();
    orders.forEach((order) => {
      if (order.status !== 'CANCELLED') {
        const dateObj = new Date(order.created_at);
        const dateString = `${String(dateObj.getMonth() + 1).padStart(2, '0')}.${String(dateObj.getDate()).padStart(2, '0')}`;
        
        const currentSales = salesMap.get(dateString) || 0;
        salesMap.set(dateString, currentSales + Number(order.total));
      }
    });

    const salesData = Array.from(salesMap, ([date, sales]) => ({ date, sales }))
      .sort((a, b) => a.date.localeCompare(b.date));

    const categoryMap = new Map<string, number>();
    orders.forEach((order) => {
      if (order.status !== 'CANCELLED' && order.items) {
        order.items.forEach((item) => {
          const categoryName = item.product?.category?.name || 'Általános';
          const count = categoryMap.get(categoryName) || 0;
          categoryMap.set(categoryName, count + Number(item.quantity));
        });
      }
    });

    const categoryData = Array.from(categoryMap, ([name, count]) => ({ name, count }));

    return {
      stats,
      salesData: salesData.length > 0 ? salesData : [{ date: 'Nincs adat', sales: 0 }],
      categoryData: categoryData.length > 0 ? categoryData : [{ name: 'Nincs eladás', count: 0 }],
    };
  }

// --- GLOBÁLIS PLATFORM ANALITIKA (SZUPERADMIN) ---
  async getPlatformAnalytics() {
    // 1. Globális számok lekérése (nincs WHERE szűrés!)
    const totalStoresCount = await this.storeRepository.count();
    const totalUsersCount = await this.userRepository.count();
    const allOrders = await this.orderRepository.find();
    
    // Platform szintű bevétel (minden bolt összes eladása)
    const platformRevenue = allOrders
      .filter((o) => o.status !== 'CANCELLED')
      .reduce((sum, order) => sum + Number(order.total), 0);

    const successfulWebhooks = await this.webhookRepository.count(); // Vagy ami logikát kitalálsz rá

    // 2. Formázott statisztikai kártyák a frontend számára
    const globalStats = [
      { label: 'Összes Bolt', value: `${totalStoresCount} db`, change: '-', color: 'text-indigo-400' },
      { label: 'Regisztrált Felhasználók', value: `${totalUsersCount} fő`, change: '-', color: 'text-blue-400' },
      { label: 'Platform Teljes Bevétel', value: `${platformRevenue.toLocaleString('hu-HU')} Ft`, change: '-', color: 'text-green-400' },
      { label: 'Webhook Események', value: `${successfulWebhooks}`, change: '-', color: 'text-emerald-400' },
    ];

    // 3. Platform Növekedés (Felhasználók vs Boltok időbeli alakulása)
    // Megjegyzés: Egy valós rendszerben a User és Store entitások "created_at" mezeje alapján
    // csoportosítanánk napi bontásban, SQL GROUP BY-jal. 
    // Itt most egy nagyon egyszerűsített, memóriában futó napi aggregálást mutatunk az adatbázis alapján:
    
    const allStores = await this.storeRepository.find({ select: ['createdAt'] });
    const allUsers = await this.userRepository.find({ select: ['createdAt'] });

    const growthMap = new Map<string, { users: number, stores: number }>();

    // Végigmegyünk a boltokon és usereken, és napi szintre csoportosítjuk őket
    const processDates = (items: any[], type: 'users' | 'stores') => {
      items.forEach(item => {
        if (!item.createdAt) return;
        const dateObj = new Date(item.createdAt);
        const dateString = `${String(dateObj.getMonth() + 1).padStart(2, '0')}.${String(dateObj.getDate()).padStart(2, '0')}`;
        
        const currentData = growthMap.get(dateString) || { users: 0, stores: 0 };
        if (type === 'users') currentData.users += 1;
        if (type === 'stores') currentData.stores += 1;
        growthMap.set(dateString, currentData);
      });
    };

    processDates(allUsers, 'users');
    processDates(allStores, 'stores');

    // Göngyölített (kumulált) összegzés napi szinten, hogy szép emelkedő vonal legyen
    let cumulativeUsers = 0;
    let cumulativeStores = 0;
    
    const platformGrowth = Array.from(growthMap, ([date, data]) => ({ date, ...data }))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map(entry => {
        cumulativeUsers += entry.users;
        cumulativeStores += entry.stores;
        return { date: entry.date, users: cumulativeUsers, stores: cumulativeStores };
      });

    return {
      globalStats,
      platformGrowth: platformGrowth.length > 0 ? platformGrowth : [{ date: 'Nincs adat', users: 0, stores: 0 }]
    };
  }
}