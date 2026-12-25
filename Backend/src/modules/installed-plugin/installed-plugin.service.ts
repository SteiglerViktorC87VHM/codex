import { Order } from '../order/entities/order.entity';
import { shipmentInput } from '../shipping/shipping.interface';
import {
  TrackerRejected,
  shippingKey,
} from '../shipping/providers/easypost.provider';
import { auditedTransaction } from '../audit-log/audited-transaction';
import { ShippingFactory } from '../shipping/shipping.factory';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, EntityManager } from 'typeorm';
import { isUUID } from 'class-validator';
import { InstalledPlugin } from './entities/installed-plugin.entity';
import { Plugin } from '../plugin/entities/plugin.entity';
import { Store } from '../store/entities/store.entity';
import {
  validatePluginConfig,
  validatePluginEnabled,
} from '../plugin/plugin-json-validation';
import { CreateInstalledPluginDto } from './dto/create-installed-plugin.dto';
import { UpdateInstalledPluginDto } from './dto/update-installed-plugin.dto';
import { StoreService } from '../store/store.service';
import { StoreAccessService } from '../store-team/store-access.service';
import type { StoreActor } from '../store-team/store-access.service';
import {
  pluginConfigObject,
  readPluginConfig,
  writePluginConfig,
} from './plugin-config-encryption';
import { NotificationService } from '../notification/notification.service';
import { AuditLogService } from '../audit-log/audit-log.service';

type PluginActor = StoreActor & { username?: string; email?: string };

const credentialKeys = new Set([
  'apikey',
  'secretkey',
  'accesstoken',
  'refreshtoken',
  'clientsecret',
  'password',
  'privatekey',
  'webhooksecret',
  'token',
  'secret',
  'apitoken',
  'bearertoken',
  'clienttoken',
  'clientkey',
  'accesskey',
  'authorization',
  'xapikey',
]);

function isCredentialKey(key: string): boolean {
  return credentialKeys.has(key.toLowerCase().replace(/[-_]/g, ''));
}

function containsCredential(value: unknown): boolean {
  const pending = [value];
  while (pending.length > 0) {
    const entry = pending.pop();
    if (entry === null || typeof entry !== 'object') continue;
    for (const [key, child] of Object.entries(entry)) {
      if (isCredentialKey(key)) return true;
      pending.push(child);
    }
  }
  return false;
}

@Injectable()
export class InstalledPluginService {
  constructor(
    @InjectRepository(InstalledPlugin)
    private readonly installedRepo: Repository<InstalledPlugin>,
    _storeService: StoreService,
    private readonly notificationService: NotificationService,
    private readonly auditLogService: AuditLogService,
    private readonly storeAccess: StoreAccessService,
  ) {}

  private requireActor(
    user: PluginActor,
  ): asserts user is PluginActor & { userId: string; role: string } {
    if (
      typeof user?.userId !== 'string' ||
      !user.userId.trim() ||
      typeof user.role !== 'string' ||
      !user.role.trim()
    ) {
      throw new ForbiddenException('Érvényes bejelentkezés szükséges!');
    }
  }

  private requireUuid(value: unknown): asserts value is string {
    if (typeof value !== 'string' || !isUUID(value)) {
      throw new BadRequestException('Érvénytelen azonosító!');
    }
  }

  private async ensureStoreAccess(
    storeId: string,
    user: PluginActor,
    manager?: EntityManager,
  ): Promise<void> {
    this.requireActor(user);
    this.requireUuid(storeId);
    if (
      (manager
        ? await this.storeAccess.validateStoreAccess(
            storeId,
            user,
            'canManagePlugins',
            manager,
          )
        : await this.storeAccess.validateStoreAccess(
            storeId,
            user,
            'canManagePlugins',
          )) !== true
    ) {
      throw new ForbiddenException('Nincs plugin kezelési jogosultságod!');
    }
  }

  private configVisibility(
    config: Record<string, unknown>,
    manifest: unknown,
    identifier?: string,
  ) {
    // Keep containers that hold credentials together when an unrelated field is edited.
    const credentials = new Set(
      Object.entries(config)
        .filter(
          ([key, value]) => isCredentialKey(key) || containsCredential(value),
        )
        .map(([key]) => key),
    );
    const fields: unknown[] | undefined =
      pluginConfigObject(manifest) &&
      manifest.authType === 'API_KEY' &&
      Array.isArray(manifest.fields)
        ? manifest.fields
        : undefined;
    const allowed = new Set<string>();
    for (const field of fields ?? []) {
      if (!pluginConfigObject(field) || typeof field.name !== 'string')
        continue;
      if (field.type === 'password') credentials.add(field.name);
      else if (
        ['text', 'number', 'email', 'url', 'tel'].some(
          (type) => type === field.type,
        )
      )
        allowed.add(field.name);
    }
    const builtIn =
      identifier === 'billingo-invoice' || identifier === 'stripe-payment';
    if (identifier === 'billingo-invoice') allowed.add('blockId');
    if (identifier === 'stripe-payment') allowed.add('destinationAccountId');
    const hidden = new Set(credentials);
    if (fields?.length || builtIn) {
      for (const name of Object.keys(config)) {
        if (!allowed.has(name)) hidden.add(name);
      }
    }
    return { credentials, hidden };
  }

  private managementView(
    install: InstalledPlugin,
    manifest: unknown = install.plugin?.ui_manifest,
    identifier = install.plugin?.identifier,
  ) {
    const { store, plugin, config: _storedConfig, ...fields } = install;
    const value = readPluginConfig(install);
    const config = pluginConfigObject(value) ? value : {};
    const { credentials, hidden } = this.configVisibility(
      config,
      manifest,
      identifier,
    );
    return {
      ...fields,
      config:
        value == null
          ? value
          : Object.fromEntries(
              Object.entries(config).filter(([key]) => !hidden.has(key)),
            ),
      configuredSecrets: [...credentials].filter(
        (key) => Object.hasOwn(config, key) && config[key],
      ),
      ...(store
        ? {
            store: {
              id: store.id,
              name: store.name,
              slug: store.slug,
              ...(store.owner
                ? {
                    owner: {
                      id: store.owner.id,
                      username: store.owner.username,
                    },
                  }
                : {}),
            },
          }
        : {}),
      ...(plugin
        ? {
            plugin: {
              id: plugin.id,
              name: plugin.name,
              identifier: plugin.identifier,
              version: plugin.version,
              sdk_version: plugin.sdk_version,
              description: plugin.description,
              category: plugin.category,
              ui_manifest: plugin.ui_manifest,
              is_active: plugin.is_active,
              is_archived: plugin.is_archived,
              created_at: plugin.created_at,
            },
          }
        : {}),
    };
  }

  private buildPluginDiff(
    beforeState: { enabled: boolean; config: unknown },
    afterState: { enabled: boolean; config: unknown },
  ) {
    const diff: Record<string, { before: unknown; after: unknown }> = {};

    if (beforeState.enabled !== afterState.enabled) {
      diff.enabled = { before: beforeState.enabled, after: afterState.enabled };
    }

    if (
      JSON.stringify(beforeState.config ?? null) !==
      JSON.stringify(afterState.config ?? null)
    ) {
      diff.config = {
        before: beforeState.config ?? null,
        after: afterState.config ?? null,
      };
    }

    return Object.keys(diff).length > 0 ? diff : null;
  }

  private hasDestination(config: unknown): boolean {
    return (
      config != null &&
      typeof config === 'object' &&
      'destinationAccountId' in config
    );
  }

  private async lockStore(
    manager: EntityManager,
    storeId: string,
  ): Promise<Store> {
    const store = await manager.findOne(Store, {
      where: { id: storeId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!store) throw new NotFoundException('A bolt nem található!');
    return store;
  }

  private async lockPlugin(
    manager: EntityManager,
    where: { id: string } | { identifier: string },
  ): Promise<Plugin> {
    const plugin = await manager.findOne(Plugin, {
      where,
      lock: { mode: 'pessimistic_write' },
    });
    if (!plugin)
      throw new NotFoundException(
        'A plugin nem található a globális katalógusban!',
      );
    return plugin;
  }

  private requireAvailable(plugin: Plugin): void {
    if (plugin.is_active !== true || plugin.is_archived !== false) {
      throw new ConflictException('A plugin globálisan nem érhető el.');
    }
  }

  private async persist(
    repo: Repository<InstalledPlugin>,
    install: InstalledPlugin,
  ) {
    try {
      return await repo.save(install);
    } catch (error) {
      const code =
        error && typeof error === 'object' && 'code' in error
          ? error.code
          : undefined;
      const driver =
        error && typeof error === 'object' && 'driverError' in error
          ? error.driverError
          : undefined;
      if (
        code === '23505' ||
        (driver &&
          typeof driver === 'object' &&
          'code' in driver &&
          driver.code === '23505')
      ) {
        throw new ConflictException(
          'A plugin már telepítve van ebben a boltban.',
        );
      }
      throw error;
    }
  }

  private async bestEffort(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
    } catch {
      console.warn(
        'A pluginművelet utólagos naplózása vagy értesítése sikertelen.',
      );
    }
  }

  async upsertSystemPlugin(
    storeId: string,
    pluginIdentifier: string,
    config: unknown,
  ) {
    this.requireUuid(storeId);
    validatePluginConfig(config);
    if (
      typeof pluginIdentifier !== 'string' ||
      !pluginIdentifier.trim() ||
      pluginIdentifier.length > 255 ||
      pluginIdentifier === 'stripe-payment' ||
      this.hasDestination(config)
    ) {
      throw new BadRequestException(
        'Érvénytelen system-plugin vagy fenntartott fiókkötés.',
      );
    }
    return this.installedRepo.manager.transaction(async (manager) => {
      await this.lockStore(manager, storeId);
      const plugin = await this.lockPlugin(manager, {
        identifier: pluginIdentifier,
      });
      this.requireAvailable(plugin);
      const repo = manager.getRepository(InstalledPlugin);
      const where = { store_id: storeId, plugin_id: plugin.id };
      if ((await repo.count({ where })) > 1)
        throw new ConflictException('Többszörös plugintelepítés.');
      let installed = await repo.findOne({ where });
      if (!installed)
        installed = repo.create({ ...where, config, enabled: true });
      installed.config = writePluginConfig(installed, config);
      installed.enabled = true;
      return this.runtimeView(await this.persist(repo, installed));
    });
  }

  async create(createDto: CreateInstalledPluginDto, user: PluginActor) {
    this.requireActor(user);
    this.requireUuid(createDto?.store_id);
    this.requireUuid(createDto?.plugin_id);
    await this.ensureStoreAccess(createDto.store_id, user);
    validatePluginEnabled(createDto.enabled);
    if (createDto.config !== undefined) validatePluginConfig(createDto.config);
    if (this.hasDestination(createDto.config))
      throw new BadRequestException(
        'A destinationAccountId szerveroldali mező.',
      );
    const storeId = createDto.store_id,
      pluginId = createDto.plugin_id;
    const { savedPlugin, plugin } = await auditedTransaction(
      this.installedRepo.manager,
      this.auditLogService,
      async (manager, emit) => {
        await this.lockStore(manager, storeId);
        await this.ensureStoreAccess(storeId, user, manager);
        const plugin = await this.lockPlugin(manager, { id: pluginId });
        this.requireAvailable(plugin);
        const repo = manager.getRepository(InstalledPlugin);
        if (
          await repo.findOne({
            where: { store_id: storeId, plugin_id: pluginId },
          })
        ) {
          throw new BadRequestException(
            'Ez a plugin már telepítve van ebben a boltban!',
          );
        }
        const installation = repo.create({
          store_id: storeId,
          plugin_id: pluginId,
          ...(createDto.config !== undefined
            ? { config: createDto.config }
            : {}),
          ...(createDto.enabled !== undefined
            ? { enabled: createDto.enabled }
            : {}),
        });
        if (createDto.config !== undefined)
          installation.config = writePluginConfig(
            installation,
            createDto.config,
          );
        const savedPlugin = await this.persist(repo, installation);
        emit({
          user,
          storeId,
          action: 'PLUGIN_INSTALLED',
          entityType: 'INSTALLED_PLUGIN',
          entityId: savedPlugin.id,
          metadata: {
            pluginId,
            pluginName: plugin.name,
            pluginIdentifier: plugin.identifier,
            enabled: savedPlugin.enabled ?? true,
            config: savedPlugin.config ?? {},
          },
        });
        return { savedPlugin, plugin };
      },
    );
    const actionUser = user?.username || user?.email || 'Egy csapattag';
    await this.bestEffort(() =>
      this.notificationService.sendToStores(
        [storeId],
        `🔌 ${actionUser} sikeresen telepített egy új plugint a boltba.`,
        user?.userId,
      ),
    );

    return this.managementView(
      savedPlugin,
      plugin.ui_manifest,
      plugin.identifier,
    );
  }

  // 2. Összes telepítés (Globális Szuperadmin felületre)
  async findAll(user: PluginActor) {
    this.requireActor(user);
    if (user.role.toLowerCase() !== 'admin') {
      throw new ForbiddenException('Adminisztrátori jogosultság szükséges!');
    }
    const installed = await this.installedRepo.find({
      relations: ['store', 'store.owner', 'plugin'],
    });
    return installed.map((ip) => this.managementView(ip));
  }

  // HTTP/management entry point. Runtime billing/payment callers never use it.
  async findAllByStoreForActor(storeId: string, user: PluginActor) {
    await this.ensureStoreAccess(storeId, user);
    const installed = await this.listStoreInstallations(storeId);
    return installed.map((ip) => this.managementView(ip));
  }

  // 3. Belső, megbízható runtime lekérdezés (fizetés/számlázás). HTTP végpont nem hívhatja közvetlenül.
  private runtimeView(installation: InstalledPlugin) {
    const value = readPluginConfig(installation);
    return {
      ...installation,
      config: pluginConfigObject(value) ? value : null,
    };
  }

  async findAllByStore(storeId: string) {
    const installed = await this.listStoreInstallations(storeId);
    return installed.map((ip) => this.runtimeView(ip));
  }

  private async listStoreInstallations(storeId: string) {
    this.requireUuid(storeId);
    const installed = await this.installedRepo.find({
      where: { store_id: storeId },
      relations: ['plugin'],
    });

    return installed.filter(
      (ip) => ip.plugin && ip.plugin.is_active && !ip.plugin.is_archived,
    );
  }

  private shippingCredential(row: InstalledPlugin) {
    if (
      !row.enabled ||
      !row.plugin?.is_active ||
      row.plugin.is_archived ||
      // The admin catalog uses logistics. Keep existing shipping installations working.
      (row.plugin.category !== 'logistics' &&
        row.plugin.category !== 'shipping') ||
      row.plugin.identifier !== 'easypost-shipping'
    )
      throw new BadRequestException('Nincs aktív EasyPost-telepítés.');
    return shippingKey(this.runtimeView(row).config?.apiKey);
  }
  async checkShipping(id: string, user: PluginActor) {
    const key = this.shippingCredential(
      await this.getAuthorizedInstallation(id, user),
    );
    await ShippingFactory.getProvider('EASYPOST').verifyConfiguration(key);
    return { verified: true };
  }

  async registerShipment(
    id: string,
    orderId: string,
    body: unknown,
    user: PluginActor,
  ) {
    this.requireUuid(orderId);
    const input = shipmentInput(body);
    const original = await this.getAuthorizedInstallation(id, user);
    const storeId = original.store_id;
    const carrier = input.carrier.toLowerCase();
    const locked = async (manager: EntityManager) => {
      const { install } = await this.lockInstallation(manager, original, user);
      if (
        (await this.storeAccess.validateStoreAccess(
          storeId,
          user,
          'canManageOrders',
          manager,
        )) !== true
      )
        throw new ForbiddenException('Nincs rendeléskezelési jogosultságod.');
      const key = this.shippingCredential(install);
      const order = await manager.findOne(Order, {
        where: { id: orderId, store_id: storeId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!order) throw new NotFoundException('A rendelés nem található.');
      if (!['PROCESSING', 'SHIPPED'].includes(order.status))
        throw new ConflictException('Nem szállítható rendelés.');
      const [saved] = await manager.query<
        Array<{
          installation_id: string;
          carrier: string;
          tracking_code: string;
          tracker_id: string | null;
        }>
      >('SELECT * FROM shipping_attempts WHERE order_id=$1 AND store_id=$2', [
        orderId,
        storeId,
      ]);
      if (
        saved &&
        (saved.tracking_code !== input.trackingCode ||
          saved.carrier !== carrier ||
          (input.trackerId &&
            saved.tracker_id &&
            saved.tracker_id !== input.trackerId))
      )
        throw new ConflictException('Másik küldemény tartozik a rendeléshez.');
      if (
        (order.tracker_id || order.tracking_code) &&
        (!saved?.tracker_id ||
          saved.tracker_id !== order.tracker_id ||
          order.tracking_code !== input.trackingCode)
      )
        throw new ConflictException('A korábbi küldemény ellenőrzést igényel.');
      return { saved, key };
    };
    const event = (action: string) => ({
      action,
      entityType: 'ORDER',
      storeId,
      entityId: orderId,
      user,
      metadata: { carrier },
    });
    const db = this.installedRepo.manager;
    const reserved = await auditedTransaction(
      db,
      this.auditLogService,
      async (manager, emit) => {
        const { saved, key } = await locked(manager);
        if (saved?.tracker_id) return { key, done: saved.tracker_id };
        if (saved && !input.trackerId)
          throw new ConflictException(
            'Függő kísérlet. Az egyeztetéshez add meg a szolgáltatói azonosítót.',
          );
        if (!saved) {
          if (input.trackerId)
            throw new ConflictException('Nincs függő kísérlet.');
          const inserted = await manager.query<unknown[]>(
            'INSERT INTO shipping_attempts(order_id,store_id,installation_id,carrier,tracking_code) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING order_id',
            [orderId, storeId, id, carrier, input.trackingCode],
          );
          if (!inserted.length)
            throw new ConflictException('A küldeményt már hozzárendelték.');
          emit(event('TRACKING_REQUESTED'));
        }
        return { key, done: null };
      },
    );
    const response = (trackerId: string) => ({
      orderId,
      trackerId,
      trackingCode: input.trackingCode,
    });
    if (reserved.done) return response(reserved.done);
    // Do not hold a connection during remote I/O. Only an explicit rejection of
    // the original POST allows a fresh POST. Ambiguous outcomes require a GET.
    let trackerId: string;
    try {
      trackerId = await ShippingFactory.getProvider('EASYPOST').register(
        reserved.key,
        input,
      );
    } catch (error) {
      if (error instanceof TrackerRejected)
        await auditedTransaction(
          db,
          this.auditLogService,
          async (manager, emit) => {
            const { saved } = await locked(manager);
            if (saved && !saved.tracker_id && saved.installation_id === id) {
              await manager.query(
                'DELETE FROM shipping_attempts WHERE order_id=$1 AND tracker_id IS NULL',
                [orderId],
              );
              emit(event('TRACKING_REJECTED'));
            }
          },
        );
      throw error;
    }
    return auditedTransaction(
      db,
      this.auditLogService,
      async (manager, emit) => {
        const { saved, key } = await locked(manager);
        if (
          !saved ||
          key !== reserved.key ||
          (saved.tracker_id && saved.tracker_id !== trackerId)
        )
          throw new ConflictException('A szállítási kötés megváltozott.');
        if (!saved.tracker_id) {
          try {
            await manager.query(
              'UPDATE shipping_attempts SET tracker_id=$2, installation_id=$3 WHERE order_id=$1',
              [orderId, trackerId, id],
            );
          } catch (e) {
            if (e instanceof Error && 'code' in e && e.code === '23505')
              throw new ConflictException('A nyomkövető már használatban van.');
            throw e;
          }
          await manager.update(
            Order,
            { id: orderId, store_id: storeId },
            { tracking_code: input.trackingCode, tracker_id: trackerId },
          );
          emit(event('TRACKING_REGISTERED'));
        }
        return response(trackerId);
      },
    );
  }

  // 4. Egy konkrét telepítés adatai
  async findOne(id: string, user: PluginActor) {
    return this.managementView(await this.getAuthorizedInstallation(id, user));
  }

  private async getAuthorizedInstallation(id: string, user: PluginActor) {
    this.requireActor(user);
    this.requireUuid(id);
    const install = await this.installedRepo.findOne({
      where: { id },
      relations: ['plugin', 'store', 'store.owner'],
    });

    if (!install) {
      throw new NotFoundException(`A plugin telepítés nem található!`);
    }

    // Nem a kérésben megadott, hanem a telepítéshez tartozó bolt a mérvadó.
    await this.ensureStoreAccess(install.store_id, user);

    return install;
  }

  // Resolve the real tenant before locking. Re-read inside the transaction;
  // only the locked catalog and current installation may determine the write.
  private async lockInstallation(
    manager: EntityManager,
    original: InstalledPlugin,
    user: PluginActor,
  ) {
    const store = await this.lockStore(manager, original.store_id);
    await this.ensureStoreAccess(original.store_id, user, manager);
    const plugin = await this.lockPlugin(manager, { id: original.plugin_id });
    const repo = manager.getRepository(InstalledPlugin);
    const where = {
      id: original.id,
      store_id: original.store_id,
      plugin_id: original.plugin_id,
    };
    const row = await repo.findOne({
      where,
      relations: ['plugin', 'store', 'store.owner'],
    });
    if (
      !row ||
      row.id !== original.id ||
      row.store_id !== original.store_id ||
      row.plugin_id !== original.plugin_id
    ) {
      throw new ConflictException('A plugintelepítés megváltozott.');
    }
    // The catalog lock serializes this write with Stripe's target() and global
    // disable/archive; the actual UPDATE/DELETE also locks its own row.
    return { repo, install: { ...row, plugin }, store, where };
  }

  async update(
    id: string,
    updateDto: UpdateInstalledPluginDto,
    user: PluginActor,
  ) {
    const original = await this.getAuthorizedInstallation(id, user);
    if (
      !updateDto ||
      typeof updateDto !== 'object' ||
      Array.isArray(updateDto)
    ) {
      throw new BadRequestException('Érvénytelen pluginadatok.');
    }
    validatePluginEnabled(updateDto.enabled);
    if (updateDto.config !== undefined) validatePluginConfig(updateDto.config);
    if (
      (updateDto.store_id !== undefined &&
        updateDto.store_id !== original.store_id) ||
      (updateDto.plugin_id !== undefined &&
        updateDto.plugin_id !== original.plugin_id)
    ) {
      throw new BadRequestException(
        'A plugintelepítés boltja és pluginja nem módosítható!',
      );
    }
    if (this.hasDestination(updateDto.config))
      throw new BadRequestException(
        'A destinationAccountId szerveroldali mező.',
      );
    const { install, updated } = await auditedTransaction(
      this.installedRepo.manager,
      this.auditLogService,
      async (manager, emit) => {
        const { repo, install, where } = await this.lockInstallation(
          manager,
          original,
          user,
        );
        if (updateDto.enabled === true) this.requireAvailable(install.plugin);
        const stripe = install.plugin.identifier === 'stripe-payment';
        if (stripe && updateDto.config !== undefined) {
          throw new BadRequestException(
            'A Stripe fiókkötés csak ellenőrzött csatlakoztatással módosítható.',
          );
        }
        const previous = readPluginConfig(install);
        const before = {
          enabled: Boolean(install.enabled),
          config: previous ?? null,
        };
        let updated: InstalledPlugin;
        if (stripe) {
          if (updateDto.enabled !== undefined) {
            const result = await repo.update(where, {
              enabled: updateDto.enabled,
            });
            if (result.affected !== 1)
              throw new ConflictException('A Stripe telepítés megváltozott.');
          }
          const fresh = await repo.findOne({
            where,
            relations: ['plugin', 'store', 'store.owner'],
          });
          if (!fresh)
            throw new ConflictException('A Stripe telepítés megváltozott.');
          updated = { ...fresh, plugin: install.plugin };
        } else {
          let config = install.config;
          if (updateDto.config !== undefined) {
            const previousConfig = pluginConfigObject(previous) ? previous : {};
            const { hidden } = this.configVisibility(
              previousConfig,
              install.plugin.ui_manifest,
              install.plugin.identifier,
            );
            const retained = Object.fromEntries(
              Object.entries(previousConfig).filter(([key]) => hidden.has(key)),
            );
            const next = { ...retained, ...updateDto.config };
            validatePluginConfig(next);
            config = writePluginConfig(install, next);
          }
          updated = await this.persist(repo, {
            ...install,
            config,
            ...(updateDto.enabled !== undefined
              ? { enabled: updateDto.enabled }
              : {}),
          });
        }
        const after = {
          enabled: Boolean(updated.enabled),
          config: readPluginConfig(updated) ?? null,
        };
        const changes = this.buildPluginDiff(
          before,
          stripe ? { ...after, config: before.config } : after,
        );
        emit({
          user,
          storeId: install.store_id,
          action: 'PLUGIN_UPDATED',
          entityType: 'INSTALLED_PLUGIN',
          entityId: install.id,
          metadata: {
            pluginId: install.plugin_id,
            pluginName: install.plugin.name,
            pluginIdentifier: install.plugin.identifier,
            changes: changes ?? {},
          },
        });
        return { install, updated };
      },
    );
    const actionUser = user?.username || user?.email || 'Egy csapattag';
    if (
      updateDto.enabled !== undefined &&
      updateDto.enabled !== install.enabled
    ) {
      const state = updateDto.enabled ? 'bekapcsolta' : 'kikapcsolta';
      await this.bestEffort(() =>
        this.notificationService.sendToStores(
          [install.store_id],
          `⚙️ ${actionUser} ${state} a(z) ${install.plugin.name} plugint.`,
        ),
      );
    } else if (updateDto.config) {
      await this.bestEffort(() =>
        this.notificationService.sendToStores(
          [install.store_id],
          `⚙️ ${actionUser} módosította a(z) ${install.plugin.name} plugin beállításait.`,
        ),
      );
    }

    return this.managementView(updated);
  }

  async remove(id: string, user: PluginActor) {
    const original = await this.getAuthorizedInstallation(id, user);
    const install = await auditedTransaction(
      this.installedRepo.manager,
      this.auditLogService,
      async (manager, emit) => {
        const { repo, install, store } = await this.lockInstallation(
          manager,
          original,
          user,
        );
        const config = readPluginConfig(install);
        if (
          install.plugin.identifier === 'stripe-payment' &&
          ((pluginConfigObject(config) && config.destinationAccountId) ||
            store.stripe_account_id)
        ) {
          throw new ConflictException(
            'Csatlakoztatott Stripe fiók nem távolítható el. A plugint kikapcsolhatod.',
          );
        }
        // Preserve the snapshot for the post-commit audit (TypeORM remove may clear id).
        const snapshot = { ...install };
        await repo.remove(install);
        emit({
          user,
          storeId: snapshot.store_id,
          action: 'PLUGIN_UNINSTALLED',
          entityType: 'INSTALLED_PLUGIN',
          entityId: id,
          metadata: {
            pluginId: snapshot.plugin_id,
            pluginName: snapshot.plugin.name,
            pluginIdentifier: snapshot.plugin.identifier,
            removedSnapshot: {
              enabled: Boolean(snapshot.enabled),
              config: snapshot.config ?? null,
            },
          },
        });
        return snapshot;
      },
    );
    const actionUser = user?.username || user?.email || 'Egy csapattag';
    await this.bestEffort(() =>
      this.notificationService.sendToStores(
        [install.store_id],
        `🗑️ ${actionUser} eltávolította a(z) ${install.plugin.name} plugint a boltból.`,
      ),
    );

    return { message: 'Sikeres eltávolítás' };
  }
}
