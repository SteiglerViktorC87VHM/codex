import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, ILike, FindOptionsWhere, EntityManager } from 'typeorm';
import { Plugin } from './entities/plugin.entity';
import { validatePluginManifest } from './plugin-json-validation';
import { CreatePluginDto } from './dto/create-plugin.dto';
import { UpdatePluginDto } from './dto/update-plugin.dto';
import { isUUID } from 'class-validator';
import { Role } from '../user/enum/role.enum';
import { NotificationService } from '../notification/notification.service';

export type PluginActor = { userId?: unknown; role?: unknown };

const pluginActorRoles: readonly string[] = Object.values(Role);

function hasDatabaseCode(error: unknown, code: string): boolean {
  if (typeof error !== 'object' || error === null) return false;
  if ('code' in error && error.code === code) return true;
  if (!('driverError' in error)) return false;
  const driver = error.driverError;
  return (
    typeof driver === 'object' &&
    driver !== null &&
    'code' in driver &&
    driver.code === code
  );
}

@Injectable()
export class PluginService {
  constructor(
    @InjectRepository(Plugin)
    private readonly pluginRepository: Repository<Plugin>,
    private readonly notificationService: NotificationService,
  ) {}

  private isAdmin(user: PluginActor | undefined): boolean {
    return (
      typeof user?.role === 'string' &&
      user.role.toLowerCase() === String(Role.ADMIN)
    );
  }

  private requireActor(user: PluginActor | undefined): void {
    if (
      typeof user?.userId !== 'string' ||
      !user.userId.trim() ||
      typeof user.role !== 'string'
    ) {
      throw new ForbiddenException('Érvénytelen felhasználói jogosultság.');
    }
    const role = user.role.toLowerCase();
    if (!pluginActorRoles.includes(role)) {
      throw new ForbiddenException('Érvénytelen felhasználói jogosultság.');
    }
  }

  private requireAdmin(user: PluginActor | undefined): void {
    this.requireActor(user);
    if (!this.isAdmin(user))
      throw new ForbiddenException('Adminisztrátori jogosultság szükséges.');
  }

  private requireId(id: string): void {
    if (typeof id !== 'string' || !isUUID(id))
      throw new BadRequestException('Érvénytelen pluginazonosító.');
  }

  // Explicit allowlist: lifecycle flags, primary keys and relations are never client-writable here.
  private metadata(
    dto: CreatePluginDto | UpdatePluginDto,
    creating: boolean,
  ): Partial<Plugin> {
    if (!dto || typeof dto !== 'object' || Array.isArray(dto))
      throw new BadRequestException('Érvénytelen pluginadatok.');
    const result: Partial<Plugin> = {};
    for (const key of [
      'name',
      'identifier',
      'version',
      'sdk_version',
      'category',
    ] as const) {
      const value = dto[key];
      if (!creating && value === undefined) continue;
      if (typeof value !== 'string' || !value.trim() || value.length > 255) {
        throw new BadRequestException(`Érvénytelen mező: ${key}`);
      }
      if (
        key === 'category' &&
        !['payment', 'invoice', 'logistics', 'marketing', 'other'].includes(
          value,
        )
      ) {
        throw new BadRequestException('Érvénytelen pluginkategória.');
      }
      result[key] = value;
    }
    if (dto.description !== undefined) {
      if (
        dto.description !== null &&
        (typeof dto.description !== 'string' || dto.description.length > 10000)
      ) {
        throw new BadRequestException('Érvénytelen pluginleírás.');
      }
      result.description = dto.description;
    }
    if (dto.ui_manifest !== undefined) {
      validatePluginManifest(dto.ui_manifest);
      result.ui_manifest = dto.ui_manifest;
    }
    return result;
  }

  private async savePlugin(
    plugin: Plugin,
    repo = this.pluginRepository,
  ): Promise<Plugin> {
    try {
      return await repo.save(plugin);
    } catch (error) {
      if (hasDatabaseCode(error, '23505')) {
        throw new ConflictException(
          'A plugin neve vagy azonosítója már foglalt.',
        );
      }
      throw error;
    }
  }

  async create(createDto: CreatePluginDto, user?: PluginActor) {
    this.requireAdmin(user);
    const newPlugin = this.pluginRepository.create({
      ...this.metadata(createDto, true),
      is_active: true,
      is_archived: false,
    });
    return this.savePlugin(newPlugin);
  }

  // 1. PIACTÉR VÉGPONT: Mindenkinek (még az adminnak is a boltjában) csak az aktívakat adja!
  async findAllActive(user?: PluginActor) {
    this.requireActor(user);
    return await this.pluginRepository.find({
      where: {
        is_active: true,
        is_archived: false,
      },
      order: { name: 'ASC' },
    });
  }

  // 2. ADMIN KATALÓGUS VÉGPONT
  async findAllForAdmin(
    search?: string,
    isArchived: boolean = false,
    user?: PluginActor,
  ) {
    this.requireAdmin(user);
    if (
      typeof isArchived !== 'boolean' ||
      (search !== undefined &&
        (typeof search !== 'string' || search.length > 200))
    ) {
      throw new BadRequestException('Érvénytelen katalógusszűrő.');
    }
    search = search?.trim();
    const baseWhere: FindOptionsWhere<Plugin> = { is_archived: isArchived };
    let finalWhere: FindOptionsWhere<Plugin> | FindOptionsWhere<Plugin>[] =
      baseWhere;

    if (search) {
      const searchLower = search.toLowerCase().trim();

      // 1. TRÜKK: Levágjuk a "v" betűt az elejéről, ha azzal kezdődik (v1.0.0 -> 1.0.0)
      const versionSearch =
        searchLower.startsWith('v') && searchLower.length > 1
          ? searchLower.substring(1)
          : searchLower;
      const literal = (value: string) => value.replace(/[\\%_]/g, '\\$&');

      finalWhere = [
        { ...baseWhere, name: ILike(`%${literal(search)}%`) },
        { ...baseWhere, identifier: ILike(`%${literal(search)}%`) },
        { ...baseWhere, description: ILike(`%${literal(search)}%`) },
        // FIGYELEM: Ha az entitásodban 'sdk_version' néven van a mező, cseréld ki a 'version'-t arra!
        { ...baseWhere, version: ILike(`%${literal(versionSearch)}%`) },
      ];

      // 2. TRÜKK: Okos kategória fordítás a VAGY (OR) listába
      // Ha a beírt szöveg egyezik a magyar nevükkel, rászűrünk az angol DB kulcsra is
      if ('fizetés'.includes(searchLower))
        finalWhere.push({ ...baseWhere, category: 'payment' });
      if ('számlázás'.includes(searchLower))
        finalWhere.push({ ...baseWhere, category: 'invoice' });
      if ('logisztika'.includes(searchLower))
        finalWhere.push({ ...baseWhere, category: 'logistics' });
      if ('marketing'.includes(searchLower))
        finalWhere.push({ ...baseWhere, category: 'marketing' });
      if ('egyéb'.includes(searchLower))
        finalWhere.push({ ...baseWhere, category: 'other' });
    }

    return await this.pluginRepository.find({
      where: finalWhere,
      order: { name: 'ASC' },
    });
  }

  // 3. Egy konkrét plugin keresése UUID alapján
  async findOne(id: string, user?: PluginActor) {
    this.requireActor(user);
    this.requireId(id);
    const where = this.isAdmin(user)
      ? { id }
      : { id, is_active: true, is_archived: false };
    const plugin = await this.pluginRepository.findOne({ where });
    if (!plugin) {
      throw new NotFoundException(`Plugin with ID ${id} not found`);
    }
    return plugin;
  }

  // Catalog writers serialize on the catalog row. Installation writers and
  // Stripe onboarding take store -> catalog -> installation in that order.
  private async lockPlugin(
    manager: EntityManager,
    id: string,
  ): Promise<Plugin> {
    const plugin = await manager.findOne(Plugin, {
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!plugin) throw new NotFoundException('A plugin nem található.');
    return plugin;
  }

  async update(id: string, updateDto: UpdatePluginDto, user?: PluginActor) {
    this.requireAdmin(user);
    this.requireId(id);
    const metadata = this.metadata(updateDto, false);
    return this.pluginRepository.manager.transaction(async (manager) => {
      const plugin = await this.lockPlugin(manager, id);
      if (
        metadata.identifier !== undefined &&
        metadata.identifier !== plugin.identifier
      ) {
        throw new ConflictException(
          'A plugin technikai azonosítója nem módosítható.',
        );
      }
      if (
        metadata.category !== undefined &&
        metadata.category !== plugin.category &&
        ((await manager.count('InstalledPlugin', {
          where: { plugin_id: id },
        })) > 0 ||
          (await manager.count('WebhookEvent', { where: { plugin_id: id } })) >
            0)
      ) {
        throw new ConflictException(
          'Használatban lévő plugin kategóriája nem módosítható.',
        );
      }
      return this.savePlugin(
        { ...plugin, ...metadata },
        manager.getRepository(Plugin),
      );
    });
  }

  async remove(id: string, user?: PluginActor) {
    this.requireAdmin(user);
    this.requireId(id);
    try {
      return await this.pluginRepository.manager.transaction(
        async (manager) => {
          const plugin = await this.lockPlugin(manager, id);
          if (
            (await manager.count('InstalledPlugin', {
              where: { plugin_id: id },
            })) > 0 ||
            (await manager.count('WebhookEvent', {
              where: { plugin_id: id },
            })) > 0
          ) {
            throw new ConflictException(
              'A pluginhoz telepítések vagy események tartoznak. Archiváld törlés helyett.',
            );
          }
          return manager.getRepository(Plugin).remove(plugin);
        },
      );
    } catch (error) {
      if (hasDatabaseCode(error, '23503')) {
        throw new ConflictException('A pluginhoz kapcsolódó adatok tartoznak.');
      }
      throw error;
    }
  }

  private async disableInstallations(
    manager: EntityManager,
    id: string,
  ): Promise<string[]> {
    const rows = await manager
      .createQueryBuilder()
      .select('installed.store_id', 'storeId')
      .from('InstalledPlugin', 'installed')
      .where('installed.plugin_id = :id', { id })
      .andWhere('installed.enabled = :enabled', { enabled: true })
      .getRawMany<{ storeId: string }>();
    await manager
      .createQueryBuilder()
      .update('InstalledPlugin')
      .set({ enabled: false })
      .where('plugin_id = :id', { id })
      .andWhere('enabled = :enabled', { enabled: true })
      .execute();
    return [...new Set<string>(rows.map((row) => row.storeId))];
  }

  private async changeLifecycle(
    id: string,
    user: PluginActor | undefined,
    kind: 'active' | 'archive',
    value: boolean,
  ) {
    this.requireAdmin(user);
    this.requireId(id);
    if (typeof value !== 'boolean')
      throw new BadRequestException('Érvénytelen pluginállapot.');
    const { saved, stores } = await this.pluginRepository.manager.transaction(
      async (manager) => {
        const plugin = await this.lockPlugin(manager, id);
        const wasUnavailable =
          plugin.is_active !== true || plugin.is_archived !== false;
        if (kind === 'active' && value && plugin.is_archived) {
          throw new ConflictException('Archivált plugin nem aktiválható.');
        }
        if (kind === 'active') plugin.is_active = value;
        else {
          // Restoring only leaves the archive. A separate activation is required.
          if (value || plugin.is_archived) plugin.is_active = false;
          plugin.is_archived = value;
        }
        const stores =
          wasUnavailable || !plugin.is_active || plugin.is_archived
            ? await this.disableInstallations(manager, id)
            : [];
        const saved = await this.savePlugin(
          plugin,
          manager.getRepository(Plugin),
        );
        return { saved, stores };
      },
    );
    // Notifications are best-effort AFTER commit; never report a committed
    // mutation as failed because an external side effect did not complete.
    if (stores.length) {
      try {
        await this.notificationService.sendToStores(
          stores,
          `⚠️ A(z) "${saved.name}" plugin állapota megváltozott. A bolti telepítés biztonsági okból kikapcsolásra került.`,
        );
      } catch {
        console.warn('A pluginállapot-értesítés küldése sikertelen.');
      }
    }
    return saved;
  }

  async toggleActive(id: string, isActive: boolean, user?: PluginActor) {
    return this.changeLifecycle(id, user, 'active', isActive);
  }

  async toggleArchive(id: string, isArchived: boolean, user?: PluginActor) {
    return this.changeLifecycle(id, user, 'archive', isArchived);
  }
}
