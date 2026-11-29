import { Injectable, Inject, forwardRef, ForbiddenException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { AuditLog } from './entities/audit-log.entity';
import { User } from '../user/entities/user.entity';
import { Store } from '../store/entities/store.entity';
import { StoreTeamService } from '../store-team/store-team.service';
import { Role } from '../user/enum/role.enum';

export interface RecordAuditLogInput {
  user?: any;
  storeId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, any>;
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
    @Inject(forwardRef(() => StoreTeamService))
    private readonly storeTeamService: StoreTeamService,
  ) {}

  private isAdmin(user: any): boolean {
    return typeof user?.role === 'string' && user.role.toLowerCase() === 'admin';
  }

  private metadataForAudit(entityType: string, metadata: Record<string, any> = {}) {
    if (entityType?.toUpperCase() !== 'INSTALLED_PLUGIN') return metadata;
    const redactConfig = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(redactConfig);
      if (value === null || typeof value !== 'object') return value;
      return Object.fromEntries(Object.entries(value).map(([key, entry]) => [
        key, key.toLowerCase() === 'config' ? { redacted: true } : redactConfig(entry),
      ]));
    };
    return redactConfig(metadata) as Record<string, any>;
  }

  async record(input: RecordAuditLogInput): Promise<void> {
    try {
      const actorUserId =
        input.user?.userId || input.user?.sub || input.user?.id || null;
      const rawRoles = input.user?.role || input.user?.roles;
      const actorRole = Array.isArray(rawRoles)
        ? rawRoles[0] || null
        : rawRoles || null;

      const entry = this.auditLogRepository.create({
        actorUserId,
        actorRole,
        storeId: input.storeId ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        metadata: this.metadataForAudit(input.entityType, input.metadata ?? {}),
        ipAddress: input.ipAddress ?? null,
      });

      await this.auditLogRepository.save(entry);
    } catch {
      console.error('Az auditnapló mentése sikertelen.');
    }
  }

  async findByStore(
    storeId: string,
    user: any,
    filters?: {
      actorUserId?: string;
      action?: string;
      entityType?: string;
      limit?: number;
    },
  ) {
    if (!this.isAdmin(user)) {
      if (!user?.userId || typeof user.role !== 'string' ||
          await this.storeTeamService.validateStoreAccess(storeId, user, 'canViewAuditLogs') !== true) {
        throw new ForbiddenException('Nincs jogosultságod a bolt tevékenységnaplójának megtekintéséhez.');
      }
    }

    const qb = this.auditLogRepository
      .createQueryBuilder('log')
      .where('log.storeId = :storeId', { storeId })
      .orderBy('log.createdAt', 'DESC')
      .take(filters?.limit && filters.limit > 0 ? Math.min(filters.limit, 500) : 150);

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
    const members = await this.storeTeamService.getMembers(storeId);

    const distinctActorRows = await this.auditLogRepository
      .createQueryBuilder('log')
      .select('DISTINCT log.actorUserId', 'actorUserId')
      .where('log.storeId = :storeId', { storeId })
      .andWhere('log.actorUserId IS NOT NULL')
      .getRawMany();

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
        metadata: this.metadataForAudit(log.entityType, log.metadata ?? {}),
        storeName: store?.name || null,
        actorName:
          actor?.username ||
          actor?.email ||
          log.metadata?.actorEmail ||
          (log.actorUserId ? `User (${log.actorUserId.slice(0, 8)})` : 'Rendszer / Ismeretlen'),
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
    actorUserId?: string;
    action?: string;
    entityType?: string;
    limit?: number;
  }) {
    const qb = this.auditLogRepository
      .createQueryBuilder('log')
      .where('log.storeId IS NOT NULL')
      .orderBy('log.createdAt', 'DESC')
      .take(filters?.limit && filters.limit > 0 ? Math.min(filters.limit, 500) : 250);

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

    const allStores = await this.storeRepository.find({
      order: { name: 'ASC' },
    });
    const storeMap = new Map(allStores.map((s) => [s.id, s]));

    const actorIds = Array.from(
      new Set(logs.map((l) => l.actorUserId).filter((id): id is string => Boolean(id))),
    );

    const users =
      actorIds.length > 0
        ? await this.userRepository.find({
            where: { id: In(actorIds) },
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
        metadata: this.metadataForAudit(log.entityType, log.metadata ?? {}),
        storeName: store?.name || log.metadata?.storeName || null,
        actorName:
          actor?.username ||
          actor?.email ||
          log.metadata?.actorEmail ||
          (log.actorUserId ? `User (${log.actorUserId.slice(0, 8)})` : 'Rendszer / Ismeretlen'),
        actorEmail: actor?.email || log.metadata?.actorEmail || null,
      };
    });

    return {
      logs: enrichedLogs,
      stores: allStores.map((s) => ({ id: s.id, name: s.name })),
      actors,
    };
  }
}