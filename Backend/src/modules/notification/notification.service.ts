import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Notification } from './notification.entity';
import { StoreMember } from '../store-team/entities/store-member.entity';
import { Store } from '../store/entities/store.entity';
import { User } from '../user/entities/user.entity';
import { Role } from '../user/enum/role.enum';
import { SystemSettingsService } from '../system-settings/system-settings.service';
import { AuditLogService } from '../audit-log/audit-log.service';

const marketingCustomers = `
  SELECT DISTINCT user_id
  FROM orders
  WHERE store_id = $1 AND user_id IS NOT NULL
`;
const marketingAllowed = `
  u.preferences->'marketing_opt_out' IS DISTINCT FROM 'true'::jsonb
  AND (u.preferences->'store_opt_outs'->$1::uuid::text) IS DISTINCT FROM 'true'::jsonb
`;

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

  private remainingMarketingDays(store: Store, cooldownDays: number): number {
    if (cooldownDays <= 0 || !store.last_marketing_sent_at) return 0;
    const elapsedDays = (Date.now() - new Date(store.last_marketing_sent_at).getTime()) / 86_400_000;
    return Math.max(0, Math.ceil(cooldownDays - elapsedDays));
  }

  async getStoreMarketingStatus(storeId: string) {
    const settings = await this.systemSettingsService.getSettings();
    const cooldownDays = settings.marketing_cooldown_days ?? 7;
    const store = await this.storeRepository.findOne({ where: { id: storeId } });
    if (!store) throw new NotFoundException('A bolt nem található!');
    const remainingDays = this.remainingMarketingDays(store, cooldownDays);
    const [audience]: { total: number; eligible: number }[] = await this.storeRepository.query(`
      WITH customers AS (${marketingCustomers})
      SELECT COUNT(*)::integer AS total,
        COUNT(u.id) FILTER (WHERE ${marketingAllowed})::integer AS eligible
      FROM customers c LEFT JOIN users u ON u.id = c.user_id
    `, [storeId]);
    return {
      canSend: remainingDays === 0,
      cooldownDays,
      remainingDays,
      lastSentAt: store.last_marketing_sent_at || null,
      totalCustomersCount: audience.total,
      eligibleCustomersCount: audience.eligible,
    };
  }

  async sendStoreMarketing(
    storeId: string,
    message: string,
    actor?: any,
  ): Promise<{ success: boolean; count: number }> {
    const settings = await this.systemSettingsService.getSettings();
    const cooldownDays = settings.marketing_cooldown_days ?? 7;
    const { storeName, count } = await this.storeRepository.manager.transaction(async manager => {
      const store = await manager.findOne(Store, {
        where: { id: storeId }, lock: { mode: 'for_no_key_update' },
      });
      if (!store) throw new NotFoundException('A bolt nem található!');
      const remainingDays = this.remainingMarketingDays(store, cooldownDays);
      if (remainingDays > 0) {
        throw new BadRequestException(
          `Marketing üzenetet legfeljebb ${cooldownDays} naponta küldhetsz! Várj még kb. ${remainingDays} napot.`,
        );
      }
      const [audience]: { total: number; delivered: number }[] = await manager.query(`
        WITH customers AS (${marketingCustomers}),
        sent AS (
          INSERT INTO notifications (user_id, store_id, message)
          SELECT u.id::text, $1::uuid::text, $2
          FROM customers c JOIN users u ON u.id = c.user_id
          WHERE ${marketingAllowed}
          RETURNING id
        )
        SELECT (SELECT COUNT(*) FROM customers)::integer AS total,
               (SELECT COUNT(*) FROM sent)::integer AS delivered
      `, [storeId, `📢 [${store.name} Bolt] ${message}`]);
      if (audience.total === 0) throw new BadRequestException('Még nincsenek regisztrált vásárlóid!');
      if (audience.delivered === 0) {
        throw new BadRequestException(
          'A célközönségből mindenki leiratkozott a marketing üzenetekről (globálisan vagy erről a boltról).',
        );
      }
      await manager.update(Store, storeId, { last_marketing_sent_at: new Date() });
      return { storeName: store.name, count: audience.delivered };
    });

    await this.auditLogService.record({
      user: actor,
      storeId,
      action: 'STORE_MARKETING_SENT',
      entityType: 'STORE_MARKETING',
      entityId: storeId,
      metadata: { actorEmail: actor?.email ?? null, storeName, message, recipientCount: count },
    });
    return { success: true, count };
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