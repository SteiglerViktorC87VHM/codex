import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { Notification } from './notification.entity';
import { StoreMember } from '../store-team/entities/store-member.entity';
import { Store } from '../store/entities/store.entity';
import { User } from '../user/entities/user.entity';
import { Role } from '../user/enum/role.enum';
import { Order } from '../order/entities/order.entity';
import { SystemSettingsService } from '../system-settings/system-settings.service';
import { AuditLogService } from '../audit-log/audit-log.service';

@Injectable()
export class NotificationService {
  constructor(
    @InjectRepository(Notification)
    private notificationRepository: Repository<Notification>,
    @InjectRepository(StoreMember)
    private storeMemberRepository: Repository<StoreMember>,
    @InjectRepository(Store)
    private storeRepository: Repository<Store>,
    @InjectRepository(User) private userRepository: Repository<User>,
    @InjectRepository(Order) private orderRepository: Repository<Order>,
    private readonly systemSettingsService: SystemSettingsService,
    private readonly auditLogService: AuditLogService,
  ) {}

  // 1. Lekéri az értesítéseket (Ha van storeId, csak az adott boltét, ha nincs, a felhasználó összesét)
  async findAllByUser(userId: string, storeId?: string): Promise<Notification[]> {
    const whereCondition: any = { user_id: userId };
    if (storeId) {
      whereCondition.store_id = storeId;
    }

    return this.notificationRepository.find({
      where: whereCondition,
      order: { created_at: 'DESC' },
    });
  }

  async findPageByUser(userId: string, offset: number, limit: number, storeId?: string) {
    const where = { user_id: userId, ...(storeId ? { store_id: storeId } : {}) };
    const [page, unreadCount] = await Promise.all([
      this.notificationRepository.findAndCount({
        where,
        order: { created_at: 'DESC', id: 'DESC' },
        skip: offset,
        take: limit,
      }),
      this.notificationRepository.countBy({ ...where, is_read: false }),
    ]);
    const [items, total] = page;
    const end = offset + items.length;
    return { items, total, unreadCount, nextOffset: items.length > 0 && end < total ? end : null };
  }

  // 2. Beállítja a SAJÁT értesítéseket olvasottra (Globális vagy bolti)
  async markAllAsRead(userId: string, storeId?: string): Promise<{ affected: number }> {
    const whereCondition: any = { user_id: userId, is_read: false };
    if (storeId) {
      whereCondition.store_id = storeId;
    }

    const result = await this.notificationRepository.update(whereCondition, { is_read: true });
    return { affected: result.affected || 0 };
  }

  // 3. Egyetlen értesítés törlése (Biztonsági szűréssel)
  async removeForUser(id: string, userId: string): Promise<void> {
    const result = await this.notificationRepository.delete({ id, user_id: userId });
    if (result.affected === 0) {
      throw new NotFoundException(`Értesítés nem található, vagy nincs jogosultságod törölni!`);
    }
  }

  // 4. Összes értesítés törlése az adott felhasználónak (Globális vagy bolti)
  async removeAllByUser(userId: string, storeId?: string): Promise<{ deleted: number }> {
    const whereCondition: any = { user_id: userId };
    if (storeId) {
      whereCondition.store_id = storeId;
    }

    const result = await this.notificationRepository.delete(whereCondition);
    return { deleted: result.affected || 0 };
  }

  // =========================================================
  // --- KÜLDÉSI LOGIKÁK ---
  // =========================================================

  // A) Boltok kiértesítése
  async sendToStores(
    storeIds: string[],
    message: string,
    excludedUserId?: string,
  ): Promise<{ success: boolean; count: number }> {
    let newNotifications: Partial<Notification>[] = [];

    for (const storeId of storeIds) {
      const store = await this.storeRepository.findOne({
        where: { id: storeId },
        relations: ['owner'],
      });
      if (store && store.owner && store.owner.id !== excludedUserId) {
        newNotifications.push({ store_id: storeId, user_id: store.owner.id, message });
      }

      const members = await this.storeMemberRepository.find({
        where: { store: { id: storeId } },
        relations: ['user'],
      });
      for (const member of members) {
        if (store?.owner?.id !== member.user.id && member.user.id !== excludedUserId) {
          newNotifications.push({ store_id: storeId, user_id: member.user.id, message });
        }
      }
    }

    if (newNotifications.length > 0) {
      await this.notificationRepository.save(newNotifications);
    }

    return { success: true, count: newNotifications.length };
  }

  // B) Egyéni felhasználó értesítése (Vásárló)
  async sendToUser(
    userId: string,
    message: string,
    storeId?: string,
    type: 'GENERAL' | 'ORDER_STATUS' | 'PAYMENT_ERROR' = 'GENERAL',
  ): Promise<Notification | null> {
    // --- KÖZPONTI PREFERENCIA ELLENŐRZÉS ---
    if (type === 'ORDER_STATUS') {
      const user = await this.userRepository.findOne({ where: { id: userId } });

      // Ha a felhasználó kifejezetten letiltotta a státusz értesítéseket, csendben eldobjuk
      if (user && user.preferences?.email_order_updates === false) {
        console.log(
          `🔇 [Notification] Státusz értesítés blokkolva a ${userId} felhasználónak (preferencia alapján).`,
        );
        return null;
      }
    }

    const notif = this.notificationRepository.create({
      user_id: userId,
      store_id: storeId,
      message: message,
    });
    return await this.notificationRepository.save(notif);
  }

  async sendBroadcast(
    target: 'ALL' | 'OWNERS' | 'CUSTOMERS',
    message: string,
  ): Promise<{ success: boolean; count: number }> {
    const query = this.userRepository.createQueryBuilder('user');

    if (target === 'OWNERS') {
      query.where('user.role = :role', { role: Role.STORE_OWNER });
    } else if (target === 'CUSTOMERS') {
      query.where('user.role = :role', { role: Role.USER });
    }

    const users = await query.getMany();

    if (users.length === 0) {
      return { success: true, count: 0 };
    }

    const notifications = users.map((u) =>
      this.notificationRepository.create({
        user_id: u.id,
        message: message,
      }),
    );

    await this.notificationRepository.save(notifications, { chunk: 500 });

    return { success: true, count: notifications.length };
  }

  async sendToUsers(
    userIds: string[],
    message: string,
    storeId?: string,
  ): Promise<{ success: boolean; count: number }> {
    const newNotifications = userIds.map((userId) =>
      this.notificationRepository.create({
        user_id: userId,
        store_id: storeId,
        message: message,
      }),
    );

    if (newNotifications.length > 0) {
      await this.notificationRepository.save(newNotifications);
    }

    return { success: true, count: newNotifications.length };
  }

  async getStoreMarketingStatus(storeId: string) {
    const settings = await this.systemSettingsService.getSettings();
    const cooldownDays = settings.marketing_cooldown_days ?? 7;

    const store = await this.storeRepository.findOne({ where: { id: storeId } });
    if (!store) throw new NotFoundException('A bolt nem található!');

    let remainingDays = 0;
    if (cooldownDays > 0 && store.last_marketing_sent_at) {
      const diffMs = Date.now() - new Date(store.last_marketing_sent_at).getTime();
      const diffDays = diffMs / (1000 * 60 * 60 * 24);
      if (diffDays < cooldownDays) {
        remainingDays = Math.ceil(cooldownDays - diffDays);
      }
    }

    const orders = await this.orderRepository.find({
      where: { store: { id: storeId } },
      select: ['user_id'],
    });
    const uniqueUserIds = [...new Set(orders.map((o) => o.user_id).filter((id) => !!id))];

    let eligibleCustomersCount = 0;
    if (uniqueUserIds.length > 0) {
      const users = await this.userRepository.find({
        where: { id: In(uniqueUserIds) },
      });
      eligibleCustomersCount = users.filter((user) => {
        const prefs = user.preferences || {};
        if (prefs.marketing_opt_out === true) return false;
        const storeOptOuts = prefs.store_opt_outs || {};
        if (storeOptOuts[storeId] === true) return false;
        return true;
      }).length;
    }

    return {
      canSend: remainingDays === 0,
      cooldownDays,
      remainingDays,
      lastSentAt: store.last_marketing_sent_at || null,
      totalCustomersCount: uniqueUserIds.length,
      eligibleCustomersCount,
    };
  }

  async sendStoreMarketing(
    storeId: string,
    message: string,
    actor?: any,
  ): Promise<{ success: boolean; count: number }> {
    const settings = await this.systemSettingsService.getSettings();
    const COOLDOWN_DAYS = settings.marketing_cooldown_days ?? 7;

    const store = await this.storeRepository.findOne({ where: { id: storeId } });
    if (!store) throw new NotFoundException('A bolt nem található!');

    if (COOLDOWN_DAYS > 0 && store.last_marketing_sent_at) {
      const diffMs = Date.now() - new Date(store.last_marketing_sent_at).getTime();
      const diffDays = diffMs / (1000 * 60 * 60 * 24);

      if (diffDays < COOLDOWN_DAYS) {
        const remainingDays = Math.ceil(COOLDOWN_DAYS - diffDays);
        throw new BadRequestException(
          `Marketing üzenetet legfeljebb ${COOLDOWN_DAYS} naponta küldhetsz! Várj még kb. ${remainingDays} napot.`,
        );
      }
    }

    // 1. Megkeressük a bolt korábbi vásárlóit a rendelések alapján
    const orders = await this.orderRepository.find({
      where: { store: { id: storeId } },
      select: ['user_id'],
    });

    const uniqueUserIds = [...new Set(orders.map((o) => o.user_id).filter((id) => !!id))];
    if (uniqueUserIds.length === 0)
      throw new BadRequestException('Még nincsenek regisztrált vásárlóid!');

    // 2. Lekérjük a felhasználókat a preferenciáikkal együtt
    const users = await this.userRepository.find({
      where: { id: In(uniqueUserIds) },
    });

    // 3. Kétlépcsős szűrés (Globális opt-out ÉS egyedi bolt opt-out ellenőrzés)
    const targetUsers = users.filter((user) => {
      const prefs = user.preferences || {};

      if (prefs.marketing_opt_out === true) {
        return false;
      }

      const storeOptOuts = prefs.store_opt_outs || {};
      if (storeOptOuts[storeId] === true) {
        return false;
      }

      return true;
    });

    if (targetUsers.length === 0) {
      throw new BadRequestException(
        'A célközönségből mindenki leiratkozott a marketing üzenetekről (globálisan vagy erről a boltról).',
      );
    }

    // 4. Értesítések mentése a célszemélyeknek
    const notifications = targetUsers.map((user) =>
      this.notificationRepository.create({
        user_id: user.id,
        store_id: storeId,
        message: `📢 [${store.name} Bolt] ${message}`,
      }),
    );

    await this.notificationRepository.save(notifications, { chunk: 500 });

    store.last_marketing_sent_at = new Date();
    await this.storeRepository.save(store);

    await this.auditLogService.record({
      user: actor,
      storeId,
      action: 'STORE_MARKETING_SENT',
      entityType: 'STORE_MARKETING',
      entityId: storeId,
      metadata: {
        actorEmail: actor?.email ?? null,
        storeName: store.name,
        message,
        recipientCount: targetUsers.length,
      },
    });

    return { success: true, count: targetUsers.length };
  }

  async sendStoreAlert(
    storeIds: string[],
    message: string,
    excludedUserId?: string,
    type: 'NEW_ORDER' | 'LOW_STOCK' = 'NEW_ORDER',
  ): Promise<number> {
    let newNotifications: Partial<Notification>[] = [];

    for (const storeId of storeIds) {
      const store = await this.storeRepository.findOne({
        where: { id: storeId },
        relations: ['owner'],
      });

      if (store && store.owner && store.owner.id !== excludedUserId) {
        const owner = store.owner;

        if (type === 'NEW_ORDER' && owner.preferences?.store_new_order_alert === false) {
          continue;
        }
        if (type === 'LOW_STOCK' && owner.preferences?.store_low_stock_alert === false) {
          continue;
        }

        newNotifications.push({ store_id: storeId, user_id: owner.id, message });
      }
    }

    if (newNotifications.length > 0) {
      await this.notificationRepository.save(newNotifications);
    }

    return newNotifications.length;
  }
}