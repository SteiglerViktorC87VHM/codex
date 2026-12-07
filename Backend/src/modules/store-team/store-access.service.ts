import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { Store } from '../store/entities/store.entity';
import { StoreMember } from './entities/store-member.entity';

export interface StoreActor {
  userId?: string;
  role?: string;
}

// Explicit list: only real boolean permissions can be delegated.
export const TEAM_PERMISSIONS = [
  'canManageOrders',
  'canManageProducts',
  'canEditBuilder',
  'canManageTeam',
  'canManageAnalytics',
  'canManagePlugins',
  'canManageStore',
  'canManageCustomers',
  'canManageReviews',
  'canViewAuditLogs',
] as const;
export type TeamPermission = (typeof TEAM_PERMISSIONS)[number];

@Injectable()
export class StoreAccessService {
  constructor(
    @InjectRepository(Store) private readonly storeRepo: Repository<Store>,
    @InjectRepository(StoreMember)
    private readonly memberRepo: Repository<StoreMember>,
  ) {}

  // --- UNIVERZÁLIS JOGOSULTSÁG ELLENŐRZŐ (Ezt hívja a StorePermissionGuard a kapuban!) ---
  async validateStoreAccess(
    storeId: string,
    currentUser: StoreActor | undefined,
    requiredPermission?: TeamPermission,
    manager?: EntityManager,
  ) {
    const isAdmin =
      typeof currentUser?.role === 'string' &&
      currentUser.role.toUpperCase() === 'ADMIN';

    if (isAdmin) return true;
    if (!currentUser?.userId)
      throw new ForbiddenException('Nincs megfelelő felhasználói kontextus.');

    const storeRepo = manager ? manager.getRepository(Store) : this.storeRepo;
    const memberRepo = manager
      ? manager.getRepository(StoreMember)
      : this.memberRepo;
    const store = await storeRepo.findOne({
      where: { id: storeId },
      relations: ['owner'],
    });
    if (!store) throw new NotFoundException('Bolt nem található');

    if (store.owner.id === currentUser.userId) return true;

    const member = await memberRepo.findOne({
      where: { store: { id: storeId }, user: { id: currentUser.userId } },
      relations: ['role'],
    });

    if (!member) {
      throw new ForbiddenException('Nem vagy tagja ennek a boltnak!');
    }

    if (requiredPermission) {
      if (!member.role || member.role[requiredPermission] !== true) {
        throw new ForbiddenException(
          `Nincs megfelelő jogosultságod ehhez a művelethez! (Hiányzó jog: ${requiredPermission})`,
        );
      }
    }

    return true;
  }

  // Read-only, server-side gate for management pages. Never accepts arbitrary permission keys.
  async assertManagementAccess(
    storeId: string,
    section: string,
    user: StoreActor | undefined,
  ): Promise<void> {
    if (
      section !== 'builder' &&
      section !== 'products' &&
      section !== 'audit-logs'
    ) {
      throw new BadRequestException('Ismeretlen kezelőfelület.');
    }
    if (
      typeof user?.userId !== 'string' ||
      !user.userId ||
      typeof user.role !== 'string'
    ) {
      throw new ForbiddenException('Nincs megfelelő felhasználói kontextus.');
    }
    if (section === 'builder') {
      // Page/Component write endpoints currently allow only the actual owner or platform admin.
      // Do not grant a team member write access merely to make the editor visible.
      const store = await this.storeRepo.findOne({
        where: { id: storeId },
        relations: ['owner'],
      });
      if (!store) throw new NotFoundException('Bolt nem található');
      const role = user.role.toLowerCase();
      if (
        role !== 'admin' &&
        (role !== 'store_owner' || store.owner?.id !== user.userId)
      ) {
        throw new ForbiddenException(
          'Nincs jogosultságod a boltépítő használatához.',
        );
      }
      return;
    }
    const permission =
      section === 'products' ? 'canManageProducts' : 'canViewAuditLogs';
    if ((await this.validateStoreAccess(storeId, user, permission)) !== true) {
      throw new ForbiddenException('Nincs megfelelő jogosultságod.');
    }
  }

  findMembers(storeId: string) {
    return this.memberRepo.find({
      where: { store: { id: storeId } },
      relations: ['user', 'role'],
      order: { joinedAt: 'ASC' },
    });
  }
}
