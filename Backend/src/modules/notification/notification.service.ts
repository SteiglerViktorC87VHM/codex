import { auditedTransaction } from '../audit-log/audited-transaction';
import { paginated, type ListPage } from '../../config/list-page';
import { ILike } from 'typeorm';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { FindOptionsWhere, Repository } from 'typeorm';
import { isUUID } from 'class-validator';
import { Notification } from './notification.entity';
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
    @InjectRepository(Store)
    private storeRepository: Repository<Store>,
    @InjectRepository(User) private userRepository: Repository<User>,
    private readonly systemSettingsService: SystemSettingsService,
    private readonly auditLogService: AuditLogService,
  ) {}

  async listRecipientOptions(
    kind: 'STORE' | 'USER',
    search: unknown,
    page: ListPage,
  ) {
    if (
      search !== undefined &&
      (typeof search !== 'string' || search.length > 120)
    ) {
      throw new BadRequestException('Érvénytelen keresés.');
    }
    const term = search?.trim().replace(/[\\%_]/g, '\\$&');
    const match = term ? ILike(`%${term}%`) : undefined;
    const pagination = { skip: page.offset, take: page.limit };
    if (kind === 'STORE') {
      const [rows, total] = await this.storeRepository.findAndCount({
        ...pagination,
        select: { id: true, name: true },
        where: match ? { name: match } : {},
        order: { name: 'ASC', id: 'ASC' },
      });
      return paginated(
        [
          rows.map(({ id, name }) => ({
            id,
            name,
            detail: `Bolt ID: ${id.slice(0, 8)}`,
          })),
          total,
        ],
        page,
      );
    }
    const [rows, total] = await this.userRepository.findAndCount({
      ...pagination,
      select: { id: true, username: true, email: true },
      where: match ? [{ username: match }, { email: match }] : {},
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    return paginated(
      [
        rows.map(({ id, username, email }) => ({
          id,
          name: username || email,
          detail: email,
        })),
        total,
      ],
      page,
    );
  }

  // 1. Lekéri az értesítéseket (Ha van storeId, csak az adott boltét, ha nincs, a felhasználó összesét)
  async findAllByUser(
    userId: string,
    storeId?: string,
  ): Promise<Notification[]> {
    const whereCondition: FindOptionsWhere<Notification> = { user_id: userId };
    if (storeId) {
      whereCondition.store_id = storeId;
    }

    return this.notificationRepository.find({
      where: whereCondition,
      order: { created_at: 'DESC' },
    });
  }

  async findPageByUser(
    userId: string,
    offset: number,
    limit: number,
    storeId?: string,
  ) {
    const where = {
      user_id: userId,
      ...(storeId ? { store_id: storeId } : {}),
    };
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
    return {
      items,
      total,
      unreadCount,
      nextOffset: items.length > 0 && end < total ? end : null,
    };
  }

  // 2. Beállítja a SAJÁT értesítéseket olvasottra (Globális vagy bolti)
  async markAllAsRead(
    userId: string,
    storeId?: string,
  ): Promise<{ affected: number }> {
    const whereCondition: FindOptionsWhere<Notification> = {
      user_id: userId,
      is_read: false,
    };
    if (storeId) {
      whereCondition.store_id = storeId;
    }

    const result = await this.notificationRepository.update(whereCondition, {
      is_read: true,
    });
    return { affected: result.affected || 0 };
  }

  // 3. Egyetlen értesítés törlése (Biztonsági szűréssel)
  async removeForUser(id: string, userId: string): Promise<void> {
    const result = await this.notificationRepository.delete({
      id,
      user_id: userId,
    });
    if (result.affected === 0) {
      throw new NotFoundException(
        `Értesítés nem található, vagy nincs jogosultságod törölni!`,
      );
    }
  }

  // 4. Összes értesítés törlése az adott felhasználónak (Globális vagy bolti)
  async removeAllByUser(
    userId: string,
    storeId?: string,
  ): Promise<{ deleted: number }> {
    const whereCondition: FindOptionsWhere<Notification> = { user_id: userId };
    if (storeId) {
      whereCondition.store_id = storeId;
    }

    const result = await this.notificationRepository.delete(whereCondition);
    return { deleted: result.affected || 0 };
  }

  // =========================================================
  // --- KÜLDÉSI LOGIKÁK ---
  // =========================================================

  private async enqueue(
    selectRecipients: string,
    parameters: unknown[],
  ): Promise<number> {
    const [result]: { count: number }[] =
      await this.notificationRepository.query(
        `
      WITH sent AS (
        INSERT INTO notifications (user_id, store_id, message)
        ${selectRecipients}
        RETURNING id
      )
      SELECT COUNT(*)::integer AS count FROM sent
    `,
        parameters,
      );
    return result.count;
  }

  private validateStoreIds(storeIds: string[]) {
    if (
      !Array.isArray(storeIds) ||
      storeIds.some((id) => typeof id !== 'string' || !isUUID(id))
    ) {
      throw new BadRequestException('Érvénytelen boltazonosító.');
    }
  }

  async sendToStores(
    storeIds: string[],
    message: string,
    excludedUserId?: string,
  ): Promise<{ success: boolean; count: number }> {
    this.validateStoreIds(storeIds);
    const count = await this.enqueue(
      `
      SELECT user_id::text, store_id::text, $2::text
      FROM (
        SELECT "ownerId" AS user_id, id AS store_id FROM stores WHERE id = ANY($1::uuid[])
        UNION
        SELECT "userId", "storeId" FROM store_member WHERE "storeId" = ANY($1::uuid[])
      ) AS recipients
      WHERE user_id IS NOT NULL AND user_id::text IS DISTINCT FROM $3::text
    `,
      [storeIds, message, excludedUserId ?? null],
    );
    return { success: true, count };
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
    const audiences = {
      ALL: null,
      OWNERS: Role.STORE_OWNER,
      CUSTOMERS: Role.USER,
    };
    if (typeof target !== 'string' || !Object.hasOwn(audiences, target)) {
      throw new BadRequestException('Ismeretlen címzettcsoport.');
    }
    const count = await this.enqueue(
      `
      SELECT id::text, NULL::text, $2::text
      FROM users
      WHERE $1::text IS NULL OR role::text = $1
    `,
      [audiences[target], message],
    );
    return { success: true, count };
  }

  async sendToUsers(
    userIds: string[],
    message: string,
    storeId?: string,
  ): Promise<{ success: boolean; count: number }> {
    if (
      !Array.isArray(userIds) ||
      userIds.some((id) => typeof id !== 'string' || !id)
    ) {
      throw new BadRequestException('Érvénytelen címzettazonosító.');
    }
    const count = await this.enqueue(
      `
      SELECT DISTINCT recipient, $2::text, $3::text FROM unnest($1::text[]) AS recipient
    `,
      [userIds, storeId ?? null, message],
    );
    return { success: true, count };
  }

  private remainingMarketingDays(store: Store, cooldownDays: number): number {
    if (cooldownDays <= 0 || !store.last_marketing_sent_at) return 0;
    const elapsedDays =
      (Date.now() - new Date(store.last_marketing_sent_at).getTime()) /
      86_400_000;
    return Math.max(0, Math.ceil(cooldownDays - elapsedDays));
  }

  async getStoreMarketingStatus(storeId: string) {
    const settings = await this.systemSettingsService.getSettings();
    const cooldownDays = settings.marketing_cooldown_days ?? 7;
    const store = await this.storeRepository.findOne({
      where: { id: storeId },
    });
    if (!store) throw new NotFoundException('A bolt nem található!');
    const remainingDays = this.remainingMarketingDays(store, cooldownDays);
    const [audience]: { total: number; eligible: number }[] =
      await this.storeRepository.query(
        `
      WITH customers AS (${marketingCustomers})
      SELECT COUNT(*)::integer AS total,
        COUNT(u.id) FILTER (WHERE ${marketingAllowed})::integer AS eligible
      FROM customers c LEFT JOIN users u ON u.id = c.user_id
    `,
        [storeId],
      );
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
    actor?: { userId?: string; role?: string; email?: string },
  ): Promise<{ success: boolean; count: number }> {
    const settings = await this.systemSettingsService.getSettings();
    const cooldownDays = settings.marketing_cooldown_days ?? 7;
    const { count } = await auditedTransaction(
      this.storeRepository.manager,
      this.auditLogService,
      async (manager, emit) => {
        const store = await manager.findOne(Store, {
          where: { id: storeId },
          lock: { mode: 'for_no_key_update' },
        });
        if (!store) throw new NotFoundException('A bolt nem található!');
        const remainingDays = this.remainingMarketingDays(store, cooldownDays);
        if (remainingDays > 0) {
          throw new BadRequestException(
            `Marketing üzenetet legfeljebb ${cooldownDays} naponta küldhetsz! Várj még kb. ${remainingDays} napot.`,
          );
        }
        const [audience]: { total: number; delivered: number }[] =
          await manager.query(
            `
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
      `,
            [storeId, `📢 [${store.name} Bolt] ${message}`],
          );
        if (audience.total === 0)
          throw new BadRequestException('Még nincsenek regisztrált vásárlóid!');
        if (audience.delivered === 0) {
          throw new BadRequestException(
            'A célközönségből mindenki leiratkozott a marketing üzenetekről (globálisan vagy erről a boltról).',
          );
        }
        await manager.update(Store, storeId, {
          last_marketing_sent_at: new Date(),
        });
        emit({
          user: actor,
          storeId,
          action: 'STORE_MARKETING_SENT',
          entityType: 'STORE_MARKETING',
          entityId: storeId,
          metadata: {
            actorEmail: actor?.email ?? null,
            storeName: store.name,
            message,
            recipientCount: audience.delivered,
          },
        });
        return { count: audience.delivered };
      },
    );

    return { success: true, count };
  }

  async sendStoreAlert(
    storeIds: string[],
    message: string,
    excludedUserId?: string,
    type: 'NEW_ORDER' | 'LOW_STOCK' = 'NEW_ORDER',
  ): Promise<number> {
    this.validateStoreIds(storeIds);
    const preference =
      type === 'NEW_ORDER' ? 'store_new_order_alert' : 'store_low_stock_alert';
    return this.enqueue(
      `
      SELECT owner.id::text, store.id::text, $2::text
      FROM stores store JOIN users owner ON owner.id = store."ownerId"
      WHERE store.id = ANY($1::uuid[]) AND owner.id::text IS DISTINCT FROM $3::text
        AND owner.preferences->$4::text IS DISTINCT FROM 'false'::jsonb
    `,
      [storeIds, message, excludedUserId ?? null, preference],
    );
  }
}
