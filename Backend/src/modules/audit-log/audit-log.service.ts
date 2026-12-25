import { deliverPending } from './audited-transaction';
import { randomUUID } from 'node:crypto';
import {
  Injectable,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, EntityManager } from 'typeorm';
import { AuditLog } from './entities/audit-log.entity';
import { User } from '../user/entities/user.entity';
import { Store } from '../store/entities/store.entity';
import {
  StoreAccessService,
  type StoreActor,
} from '../store-team/store-access.service';
import { auditMetadata } from './audit-metadata';
import { Role } from '../user/enum/role.enum';

export interface RecordAuditLogInput {
  pendingId?: string;
  user?: {
    userId?: string;
    sub?: string;
    id?: string;
    role?: unknown;
    roles?: unknown;
  } | null;
  storeId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}

@Injectable()
export class AuditLogService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly auditLogRepository: Repository<AuditLog>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Store)
    private readonly storeRepository: Repository<Store>,
    private readonly storeAccess: StoreAccessService,
  ) {}

  private isAdmin(user: StoreActor | undefined): boolean {
    return (
      typeof user?.role === 'string' && user.role.toLowerCase() === 'admin'
    );
  }

  async record(
    input: RecordAuditLogInput,
    requiredTx?: EntityManager,
  ): Promise<void> {
    try {
      if (input.pendingId) {
        await this.auditLogRepository.query(deliverPending, [input.pendingId]);
        return;
      }
      const actorUserId =
        input.user?.userId || input.user?.sub || input.user?.id || null;
      const rawRoles = input.user?.role || input.user?.roles;
      const primaryRole: unknown = Array.isArray(rawRoles)
        ? rawRoles[0]
        : rawRoles;
      const actorRole =
        typeof primaryRole === 'string' && primaryRole ? primaryRole : null;

      const repo = requiredTx
        ? requiredTx.getRepository(AuditLog)
        : this.auditLogRepository;
      const entry = repo.create({
        actorUserId,
        actorRole,
        storeId: input.storeId ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        metadata: auditMetadata(input.entityType, input.metadata ?? {}),
        ipAddress: input.ipAddress ?? null,
      });

      entry.id = randomUUID();
      try {
        await repo.save(entry);
      } catch (error) {
        if (requiredTx) throw error;
        // An ambiguous commit can be replayed safely with the same event id.
        await repo.query(
          `INSERT INTO audit_pending
          (id, "actorUserId", "actorRole", "storeId", action, "entityType", "entityId", metadata, "ipAddress")
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (id) DO NOTHING`,
          [
            entry.id,
            entry.actorUserId,
            entry.actorRole,
            entry.storeId,
            entry.action,
            entry.entityType,
            entry.entityId,
            entry.metadata,
            entry.ipAddress,
          ],
        );
        console.warn('Az auditnapló helyreállításra vár.');
      }
    } catch {
      if (requiredTx)
        throw new ServiceUnavailableException(
          'A kötelező naplóbejegyzés nem menthető.',
        );
      if (input.pendingId) {
        console.warn('Az auditnapló helyreállításra vár.');
        return;
      }
      console.error('Az auditnapló mentése sikertelen.');
      throw new ServiceUnavailableException('Az esemény nem rögzíthető.');
    }
  }

  async onApplicationBootstrap() {
    try {
      await this.auditLogRepository.query(deliverPending, [null]);
    } catch {
      console.warn('Az auditnapló helyreállításra vár.');
    }
  }

  async findByStore(
    storeId: string,
    user: StoreActor | undefined,
    filters?: {
      actorUserId?: string;
      action?: string;
      entityType?: string;
      limit?: number;
    },
  ) {
    if (!this.isAdmin(user)) {
      if (
        !user?.userId ||
        typeof user.role !== 'string' ||
        (await this.storeAccess.validateStoreAccess(
          storeId,
          user,
          'canViewAuditLogs',
        )) !== true
      ) {
        throw new ForbiddenException(
          'Nincs jogosultságod a bolt tevékenységnaplójának megtekintéséhez.',
        );
      }
    }

    const qb = this.auditLogRepository
      .createQueryBuilder('log')
      .where('log.storeId = :storeId', { storeId })
      .orderBy('log.createdAt', 'DESC')
      .take(
        filters?.limit && filters.limit > 0
          ? Math.min(filters.limit, 500)
          : 150,
      );

    if (filters?.actorUserId) {
      qb.andWhere('log.actorUserId = :actorUserId', {
        actorUserId: filters.actorUserId,
      });
    }
    if (filters?.action) {
      qb.andWhere('log.action = :action', { action: filters.action });
    }
    if (filters?.entityType) {
      qb.andWhere('log.entityType = :entityType', {
        entityType: filters.entityType,
      });
    }

    const logs = await qb.getMany();

    const store = await this.storeRepository.findOne({
      where: { id: storeId },
      relations: ['owner'],
    });
    const members = await this.storeAccess.findMembers(storeId);

    const distinctActorRows = await this.auditLogRepository
      .createQueryBuilder('log')
      .select('DISTINCT log.actorUserId', 'actorUserId')
      .where('log.storeId = :storeId', { storeId })
      .andWhere('log.actorUserId IS NOT NULL')
      .getRawMany<{ actorUserId: string }>();

    const userIds = new Set<string>();
    if (store?.owner?.id) userIds.add(store.owner.id);
    members.forEach((m) => {
      if (m.user?.id) userIds.add(m.user.id);
    });
    distinctActorRows.forEach((row) => {
      if (row.actorUserId) userIds.add(row.actorUserId);
    });

    const users =
      userIds.size > 0
        ? await this.userRepository.find({
            where: { id: In(Array.from(userIds)) },
            select: { id: true, username: true, email: true, role: true },
          })
        : [];

    const userMap = new Map(users.map((u) => [u.id, u]));
    const memberRoleMap = new Map(
      members.map((m) => [m.user?.id, m.role?.name || 'Csapattag']),
    );

    const actors = Array.from(userIds).map((id) => {
      const u = userMap.get(id);
      let roleLabel = 'Korábbi / Külső felhasználó';
      if (store?.owner?.id === id) {
        roleLabel = 'Tulajdonos';
      } else if (memberRoleMap.has(id)) {
        roleLabel = memberRoleMap.get(id)!;
      } else if (u?.role === Role.ADMIN) {
        roleLabel = 'Platform Admin';
      }

      return {
        id,
        username: u?.username || u?.email || id.slice(0, 8),
        email: u?.email || null,
        roleLabel,
      };
    });

    const enrichedLogs = logs.map((log) => {
      const actor = log.actorUserId ? userMap.get(log.actorUserId) : null;
      return {
        ...log,
        metadata: auditMetadata(log.entityType, log.metadata ?? {}),
        storeName: store?.name || null,
        actorName:
          actor?.username ||
          actor?.email ||
          log.metadata?.actorEmail ||
          (log.actorUserId
            ? `User (${log.actorUserId.slice(0, 8)})`
            : 'Rendszer / Ismeretlen'),
        actorEmail: actor?.email || log.metadata?.actorEmail || null,
      };
    });

    return {
      logs: enrichedLogs,
      actors,
    };
  }

  async findAll(filters?: {
    storeId?: string;
    includeStores?: boolean;
    actorUserId?: string;
    action?: string;
    entityType?: string;
    limit?: number;
  }) {
    const qb = this.auditLogRepository
      .createQueryBuilder('log')
      .where('log.storeId IS NOT NULL')
      .orderBy('log.createdAt', 'DESC')
      .take(
        filters?.limit && filters.limit > 0
          ? Math.min(filters.limit, 500)
          : 250,
      );

    if (filters?.storeId) {
      qb.andWhere('log.storeId = :storeId', { storeId: filters.storeId });
    }
    if (filters?.actorUserId) {
      qb.andWhere('log.actorUserId = :actorUserId', {
        actorUserId: filters.actorUserId,
      });
    }
    if (filters?.action) {
      qb.andWhere('log.action = :action', { action: filters.action });
    }
    if (filters?.entityType) {
      qb.andWhere('log.entityType = :entityType', {
        entityType: filters.entityType,
      });
    }

    const logs = await qb.getMany();

    const includeStores = filters?.includeStores !== false;
    const storeIds = [
      ...new Set(logs.flatMap((log) => (log.storeId ? [log.storeId] : []))),
    ];
    const allStores =
      includeStores || storeIds.length > 0
        ? await this.storeRepository.find({
            select: { id: true, name: true },
            ...(includeStores
              ? { order: { name: 'ASC' } }
              : { where: { id: In(storeIds) } }),
          })
        : [];
    const storeMap = new Map(allStores.map((s) => [s.id, s]));

    const actorIds = Array.from(
      new Set(
        logs
          .map((l) => l.actorUserId)
          .filter((id): id is string => Boolean(id)),
      ),
    );

    const users =
      actorIds.length > 0
        ? await this.userRepository.find({
            where: { id: In(actorIds) },
            select: { id: true, username: true, email: true, role: true },
          })
        : [];
    const userMap = new Map(users.map((u) => [u.id, u]));

    const actors = actorIds.map((id) => {
      const u = userMap.get(id);
      return {
        id,
        username: u?.username || u?.email || id.slice(0, 8),
        email: u?.email || null,
        roleLabel: u?.role === Role.ADMIN ? 'Platform Admin' : 'Bolt user',
      };
    });

    const enrichedLogs = logs.map((log) => {
      const store = log.storeId ? storeMap.get(log.storeId) : null;
      const actor = log.actorUserId ? userMap.get(log.actorUserId) : null;
      return {
        ...log,
        metadata: auditMetadata(log.entityType, log.metadata ?? {}),
        storeName: store?.name || log.metadata?.storeName || null,
        actorName:
          actor?.username ||
          actor?.email ||
          log.metadata?.actorEmail ||
          (log.actorUserId
            ? `User (${log.actorUserId.slice(0, 8)})`
            : 'Rendszer / Ismeretlen'),
        actorEmail: actor?.email || log.metadata?.actorEmail || null,
      };
    });

    return {
      logs: enrichedLogs,
      stores: includeStores
        ? allStores.map((s) => ({ id: s.id, name: s.name }))
        : [],
      actors,
    };
  }
}
