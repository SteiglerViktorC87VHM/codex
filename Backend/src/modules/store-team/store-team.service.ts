import { auditedTransaction } from '../audit-log/audited-transaction';
import {
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StoreRole } from './entities/store-role.entity';
import { StoreMember } from './entities/store-member.entity';
import { Store } from '../../modules/store/entities/store.entity';
import { User } from '../../modules/user/entities/user.entity';
import { CreateStoreRoleDto } from './dto/create-role.dto';
import { InviteMemberDto } from './dto/invite-member.dto';
import { NotificationService } from '../notification/notification.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import {
  StoreAccessService,
  TEAM_PERMISSIONS,
  type StoreActor,
  type TeamPermission,
} from './store-access.service';

type TeamActor = StoreActor & { sub?: string; id?: string };

@Injectable()
export class StoreTeamService {
  private readonly logger = new Logger(StoreTeamService.name);
  constructor(
    @InjectRepository(StoreRole) private roleRepo: Repository<StoreRole>,
    @InjectRepository(StoreMember) private memberRepo: Repository<StoreMember>,
    @InjectRepository(Store) private storeRepo: Repository<Store>,
    @InjectRepository(User) private userRepo: Repository<User>,
    private readonly notificationService: NotificationService,
    private readonly auditLogService: AuditLogService,
    private readonly storeAccess: StoreAccessService,
  ) {}

  // A repository és az audit belső adatai változatlanok; a válaszban nincs jelszóhash.
  private withoutMemberPassword(member: StoreMember) {
    if (!member.user) return member;
    const { password, ...safeUser } = member.user;
    return { ...member, user: safeUser };
  }

  // A csapatkezelés nem jogosít fel a saját jogokon túli jogok kiosztására.
  // A boltot a hívó metódus már betöltötte a tulajdonossal együtt.
  private async getDelegationRole(
    store: Store,
    currentUser: TeamActor | undefined,
  ): Promise<StoreRole | null> {
    const isAdmin =
      typeof currentUser?.role === 'string' &&
      currentUser.role.toUpperCase() === 'ADMIN';
    if (isAdmin) return null;
    const actorId = currentUser?.userId;
    if (!actorId)
      throw new ForbiddenException('A művelethez bejelentkezés szükséges!');
    if (store.owner?.id === actorId) return null;

    const member = await this.memberRepo.findOne({
      where: { store: { id: store.id }, user: { id: actorId } },
      relations: ['role'],
    });
    if (member?.role?.canManageTeam !== true) {
      throw new ForbiddenException('Nincs csapatkezelési jogosultságod!');
    }
    return member.role;
  }

  private assertDelegablePermissions(
    actorRole: StoreRole | null,
    requested: Partial<Pick<StoreRole, TeamPermission>>,
  ): void {
    if (!actorRole) return; // Tulajdonos vagy platformadmin.
    for (const permission of TEAM_PERMISSIONS) {
      if (requested[permission] === true && actorRole[permission] !== true) {
        throw new ForbiddenException(
          `Nem oszthatsz ki olyan jogosultságot, amellyel nem rendelkezel: ${permission}`,
        );
      }
    }
  }

  // ==========================================
  // 1. SZEREPKÖRÖK (ROLES) KEZELÉSE
  // ==========================================

  async getRoles(storeId: string) {
    return await this.roleRepo.find({
      where: { store: { id: storeId } },
      order: { createdAt: 'ASC' },
    });
  }

  async createRole(
    storeId: string,
    dto: CreateStoreRoleDto,
    currentUser?: TeamActor,
  ) {
    const store = await this.storeRepo.findOne({
      where: { id: storeId },
      relations: ['owner'],
    });
    if (!store) throw new NotFoundException('A bolt nem található!');
    const actorRole = await this.getDelegationRole(store, currentUser);
    const permissions: Partial<Pick<StoreRole, TeamPermission>> = {};
    for (const permission of TEAM_PERMISSIONS) {
      const value = dto[permission];
      if (value === undefined) continue;
      if (typeof value !== 'boolean') {
        throw new BadRequestException(`Érvénytelen jogosultság: ${permission}`);
      }
      permissions[permission] = value;
    }
    this.assertDelegablePermissions(actorRole, permissions);

    const newRole = this.roleRepo.create({
      name: dto.name,
      description: dto.description,
      ...permissions,
      store: { id: store.id },
    });
    const savedRole = await auditedTransaction(
      this.roleRepo.manager,
      this.auditLogService,
      async (manager, emit) => {
        const savedRole = await manager.getRepository(StoreRole).save(newRole);
        emit({
          user: currentUser,
          storeId,
          action: 'STORE_ROLE_CREATED',
          entityType: 'STORE_ROLE',
          entityId: savedRole.id,
          metadata: {
            roleName: savedRole.name,
            description: savedRole.description ?? null,
            permissions: Object.fromEntries(
              TEAM_PERMISSIONS.map((key) => [key, Boolean(savedRole[key])]),
            ),
          },
        });
        return savedRole;
      },
    );

    return savedRole;
  }

  async deleteRole(storeId: string, roleId: string, currentUser?: TeamActor) {
    const role = await this.roleRepo.findOne({
      where: { id: roleId, store: { id: storeId } },
    });
    if (!role) throw new NotFoundException('Szerepkör nem található!');

    const deletedSnapshot = {
      id: role.id,
      name: role.name,
      description: role.description ?? null,
      permissions: Object.fromEntries(
        TEAM_PERMISSIONS.map((key) => [key, Boolean(role[key])]),
      ),
    };

    const removedRole = await auditedTransaction(
      this.roleRepo.manager,
      this.auditLogService,
      async (manager, emit) => {
        const removedRole = await manager.getRepository(StoreRole).remove(role);
        emit({
          user: currentUser,
          storeId,
          action: 'STORE_ROLE_DELETED',
          entityType: 'STORE_ROLE',
          entityId: roleId,
          metadata: {
            roleName: deletedSnapshot.name,
            deletedSnapshot,
          },
        });
        return removedRole;
      },
    );

    return removedRole;
  }

  // ==========================================
  // 2. CSAPATTAGOK (MEMBERS) KEZELÉSE
  // ==========================================

  async getMembers(storeId: string) {
    const members = await this.storeAccess.findMembers(storeId);
    return members.map((member) => this.withoutMemberPassword(member));
  }

  async inviteMember(
    storeId: string,
    dto: InviteMemberDto,
    currentUser?: TeamActor,
  ) {
    const store = await this.storeRepo.findOne({
      where: { id: storeId },
      relations: ['owner'],
    });
    if (!store) throw new NotFoundException('A bolt nem található!');
    const actorRole = await this.getDelegationRole(store, currentUser);

    const userToInvite = await this.userRepo.findOne({
      where: { email: dto.email },
    });
    if (!userToInvite) {
      throw new NotFoundException(
        'Ezzel az email címmel nem regisztráltak még fiókot a rendszerben!',
      );
    }

    if (userToInvite.id === store.owner.id) {
      throw new BadRequestException(
        'A bolt tulajdonosát nem lehet meghívni, ő alapból Szuperadmin!',
      );
    }

    const existingMember = await this.memberRepo.findOne({
      where: { store: { id: storeId }, user: { id: userToInvite.id } },
    });
    if (existingMember) {
      throw new BadRequestException('Ez a felhasználó már a csapat tagja!');
    }

    let role: StoreRole | null = null;
    if (dto.roleId) {
      role = await this.roleRepo.findOne({
        where: { id: dto.roleId, store: { id: storeId } },
      });
      if (!role)
        throw new NotFoundException(
          'A megadott szerepkör nem létezik ebben a boltban!',
        );
    }

    if (role) this.assertDelegablePermissions(actorRole, role);

    const newMember = this.memberRepo.create({
      store: { id: store.id },
      user: { id: userToInvite.id },
      role: role ? { id: role.id } : undefined,
    });

    const savedMember = await auditedTransaction(
      this.memberRepo.manager,
      this.auditLogService,
      async (manager, emit) => {
        const savedMember = await manager
          .getRepository(StoreMember)
          .save(newMember);
        emit({
          user: currentUser,
          storeId,
          action: 'STORE_MEMBER_INVITED',
          entityType: 'STORE_MEMBER',
          entityId: savedMember.id,
          metadata: {
            invitedUserId: userToInvite.id,
            invitedEmail: userToInvite.email ?? null,
            invitedUsername: userToInvite.username ?? null,
            roleId: role?.id ?? null,
            roleName: role?.name ?? null,
          },
        });
        return savedMember;
      },
    );

    // --- ÚJ: ÉRTESÍTÉS A CSAPATNAK (Kivéve a meghívót) ---
    const invitedUserName =
      userToInvite.username || userToInvite.email || 'Új felhasználó';

    // Lekérjük a cselekmény végzőjének az ID-ját (ha van átadva currentUser)
    const actorUserId =
      currentUser?.userId || currentUser?.sub || currentUser?.id;

    try {
      await this.notificationService.sendToStores(
        [storeId],
        `👥 Új csapattag érkezett: ${invitedUserName} csatlakozott a bolthoz.`,
        actorUserId,
      );
    } catch {
      this.logger.warn(
        'A csapattag mentése sikerült, a csapatértesítés küldése sikertelen.',
      );
    }

    return this.withoutMemberPassword(savedMember);
  }

  async removeMember(
    storeId: string,
    memberId: string,
    currentUser?: TeamActor,
  ) {
    const member = await this.memberRepo.findOne({
      where: { id: memberId, store: { id: storeId } },
      relations: ['user', 'role'],
    });
    if (!member) throw new NotFoundException('A csapattag nem található!');

    const removedSnapshot = {
      memberId: member.id,
      userId: member.user?.id ?? null,
      email: member.user?.email ?? null,
      username: member.user?.username ?? null,
      roleId: member.role?.id ?? null,
      roleName: member.role?.name ?? null,
    };

    const removedMember = await auditedTransaction(
      this.memberRepo.manager,
      this.auditLogService,
      async (manager, emit) => {
        const removedMember = await manager
          .getRepository(StoreMember)
          .remove(member);
        emit({
          user: currentUser,
          storeId,
          action: 'STORE_MEMBER_REMOVED',
          entityType: 'STORE_MEMBER',
          entityId: memberId,
          metadata: {
            removedUserId: removedSnapshot.userId,
            removedEmail: removedSnapshot.email,
            removedUsername: removedSnapshot.username,
            roleId: removedSnapshot.roleId,
            roleName: removedSnapshot.roleName,
            removedSnapshot,
          },
        });
        return removedMember;
      },
    );

    return this.withoutMemberPassword(removedMember);
  }
}
