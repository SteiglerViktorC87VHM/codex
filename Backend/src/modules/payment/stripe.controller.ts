import type { Response } from 'express';
import type { StoreActor } from '../store-team/store-access.service';
import {
  BadRequestException,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Query,
  Request,
  Res,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { isUUID } from 'class-validator';
import { DataSource, EntityManager } from 'typeorm';
import Stripe from 'stripe';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { InstalledPluginService } from '../installed-plugin/installed-plugin.service';
import {
  pluginConfigObject,
  readPluginConfig,
  writePluginConfig,
} from '../installed-plugin/plugin-config-encryption';
import { InstalledPlugin } from '../installed-plugin/entities/installed-plugin.entity';
import { Plugin } from '../plugin/entities/plugin.entity';
import { Store } from '../store/entities/store.entity';
import { User } from '../user/entities/user.entity';
import { StoreAccessService } from '../store-team/store-access.service';
import { StripeConnectAttempt } from './entities/stripe-connect-attempt.entity';

const IDENTIFIER = 'stripe-payment';
const TTL = 60 * 60 * 1000;
const uuid = (v: unknown): v is string => typeof v === 'string' && isUUID(v);
const accountId = (v: unknown): v is string =>
  typeof v === 'string' && /^acct_[A-Za-z0-9]{1,250}$/.test(v);
const digest = (state: string) =>
  createHash('sha256').update(state).digest('hex');

@Controller('stripe')
export class StripeController {
  private stripe: Stripe.Stripe;

  constructor(
    // Keep the existing DI entry point; the verified binding is written directly
    // with the attempt in one transaction, never through the generic upsert.
    _installedPluginService: InstalledPluginService,
    private readonly dataSource: DataSource,
    private readonly team: StoreAccessService,
  ) {
    const secretKey = process.env.STRIPE_SECRET_KEY;
    if (!secretKey) throw new Error('A STRIPE_SECRET_KEY hiányzik!');
    this.stripe = new Stripe(secretKey, {
      apiVersion: '2023-10-16' as any,
      timeout: 15000,
      maxNetworkRetries: 0,
    });
  }

  private baseUrl(name: 'FRONTEND_URL' | 'BACKEND_URL'): string {
    try {
      const url = new URL(process.env[name] ?? '');
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      if (
        !(url.protocol === 'https:' || (local && url.protocol === 'http:')) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        url.pathname !== '/'
      )
        throw new Error();
      return url.origin;
    } catch {
      throw new ServiceUnavailableException(
        'A Stripe átirányítási URL beállítása hibás.',
      );
    }
  }

  private async authorize(
    manager: EntityManager,
    storeId: string,
    actorId: string,
  ) {
    // Callback is not authenticated by Stripe or JWT. Use the original actor's
    // current DB identity/role, rather than trusting an old role claim.
    const user = await manager.findOne(User, {
      where: { id: actorId },
      select: { id: true, role: true },
    });
    if (
      !user ||
      typeof user.role !== 'string' ||
      (await this.team.validateStoreAccess(
        storeId,
        { userId: user.id, role: user.role },
        'canManagePlugins',
        manager,
      )) !== true
    ) {
      throw new ForbiddenException('Nincs Stripe csatlakoztatási jogosultság.');
    }
  }

  private async target(
    manager: EntityManager,
    storeId: string,
    actorId: string,
  ) {
    const store = await manager.findOne(Store, {
      where: { id: storeId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!store) throw new NotFoundException('A bolt nem található.');
    await this.authorize(manager, storeId, actorId);
    const plugin = await manager.findOne(Plugin, {
      where: { identifier: IDENTIFIER },
      lock: { mode: 'pessimistic_write' },
    });
    if (
      !plugin ||
      plugin.is_active !== true ||
      plugin.is_archived !== false ||
      plugin.category !== 'payment'
    ) {
      throw new ConflictException('A Stripe plugin nem érhető el.');
    }
    const rows = await manager.find(InstalledPlugin, {
      where: { store_id: storeId, plugin_id: plugin.id },
      take: 2,
    });
    if (rows.length !== 1)
      throw new ConflictException('Egy aktív Stripe telepítés szükséges.');
    const install = await manager.findOne(InstalledPlugin, {
      where: { id: rows[0].id, store_id: storeId, plugin_id: plugin.id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!install || install.enabled !== true)
      throw new ConflictException('A Stripe telepítés nem aktív.');
    const config = readPluginConfig(install);
    if (config != null && !pluginConfigObject(config)) {
      throw new ConflictException('A Stripe konfiguráció hibás.');
    }
    if (
      (config?.destinationAccountId != null &&
        config.destinationAccountId !== '') ||
      store.stripe_account_id
    ) {
      throw new ConflictException(
        'Már létezik Stripe fiókkötés. A csere külön egyeztetést igényel.',
      );
    }
    return { install, config };
  }

  private validateAttempt(
    attempt: StripeConnectAttempt | null,
    hash: string,
  ): StripeConnectAttempt {
    if (
      !attempt ||
      attempt.stateHash !== hash ||
      attempt.completedAt ||
      !(attempt.expiresAt instanceof Date) ||
      !(attempt.expiresAt.getTime() > Date.now()) ||
      !uuid(attempt.storeId) ||
      !uuid(attempt.actorId) ||
      !uuid(attempt.installationId) ||
      !uuid(attempt.attemptId)
    ) {
      throw new BadRequestException(
        'Érvénytelen vagy lejárt Stripe csatlakoztatás.',
      );
    }
    return attempt;
  }

  private async provider<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch {
      throw new ServiceUnavailableException(
        'A Stripe átmenetileg nem érhető el. Próbáld újra.',
      );
    }
  }

  @UseGuards(JwtAuthGuard)
  @Get('connect')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  async connectStripe(
    @Query('storeId') storeId: string,
    @Request() req: { user?: StoreActor },
  ) {
    if (!uuid(storeId))
      throw new BadRequestException('Érvénytelen boltazonosító.');
    if (
      !uuid(req?.user?.userId) ||
      typeof req.user.role !== 'string' ||
      !req.user.role.trim()
    ) {
      throw new ForbiddenException('Érvényes bejelentkezés szükséges.');
    }
    storeId = storeId.toLowerCase();
    const actorId = req.user.userId.toLowerCase();
    const frontend = this.baseUrl('FRONTEND_URL'),
      backend = this.baseUrl('BACKEND_URL');
    const state = randomBytes(32).toString('hex');
    const stateHash = digest(state);
    const attempt = await this.dataSource.transaction(async (manager) => {
      const { install } = await this.target(manager, storeId, actorId);
      const old = await manager.findOne(StripeConnectAttempt, {
        where: { storeId },
        lock: { mode: 'pessimistic_write' },
      });
      if (old?.completedAt)
        throw new ConflictException('A Stripe fiók már csatlakoztatva volt.');
      const same =
        old && old.actorId === actorId && old.installationId === install.id;
      if (old && !same && old.expiresAt.getTime() > Date.now())
        throw new ConflictException('Másik csatlakoztatás folyamatban van.');
      // Same actor can refresh an incomplete onboarding using the same provider account
      // and stable idempotency key. Rotating state invalidates the previous link.
      const next = manager.create(StripeConnectAttempt, {
        storeId,
        actorId,
        installationId: install.id,
        attemptId: same ? old!.attemptId : randomUUID(),
        accountId: same ? old!.accountId : null,
        stateHash,
        expiresAt: new Date(Date.now() + TTL),
        completedAt: null,
      });
      return manager.save(StripeConnectAttempt, next);
    });
    let bound = attempt.accountId;
    if (!bound) {
      const account = await this.provider(() =>
        this.stripe.accounts.create(
          {
            type: 'standard',
            metadata: {
              platform_store_id: storeId,
              platform_connect_attempt: attempt.attemptId,
            },
          },
          { idempotencyKey: `store-stripe-connect:v1:${attempt.attemptId}` },
        ),
      );
      if (!accountId(account?.id))
        throw new ServiceUnavailableException('Érvénytelen Stripe válasz.');
      bound = account.id;
    }
    if (!accountId(bound))
      throw new ConflictException('A Stripe fiókazonosító hibás.');
    const savedAccount = bound;
    await this.dataSource.transaction(async (manager) => {
      const { install } = await this.target(manager, storeId, actorId);
      const current = this.validateAttempt(
        await manager.findOne(StripeConnectAttempt, {
          where: { storeId },
          lock: { mode: 'pessimistic_write' },
        }),
        stateHash,
      );
      if (
        current.attemptId !== attempt.attemptId ||
        current.installationId !== install.id ||
        current.actorId !== actorId ||
        (current.accountId !== null && current.accountId !== savedAccount)
      )
        throw new ConflictException('A Stripe csatlakoztatás megváltozott.');
      current.accountId = savedAccount;
      await manager.save(StripeConnectAttempt, current);
    });
    const link = await this.provider(() =>
      this.stripe.accountLinks.create({
        account: savedAccount,
        refresh_url: `${frontend}/stores/${storeId}/plugins?stripe=retry`,
        return_url: `${backend}/stripe/callback?state=${state}`,
        type: 'account_onboarding',
      }),
    );
    try {
      const url = new URL(link.url);
      if (
        url.protocol !== 'https:' ||
        url.host !== 'connect.stripe.com' ||
        url.username ||
        url.password
      )
        throw new Error();
      return { url: link.url };
    } catch {
      throw new ServiceUnavailableException('Érvénytelen Stripe átirányítás.');
    }
  }

  @Get('callback')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  async handleStripeCallback(
    @Query('storeId') legacyStoreId: unknown,
    @Query('accountId') legacyAccountId: unknown,
    @Res() res: Response,
    @Query('state') state: unknown,
  ) {
    if (
      legacyStoreId !== undefined ||
      legacyAccountId !== undefined ||
      typeof state !== 'string' ||
      !/^[a-f0-9]{64}$/.test(state)
    ) {
      throw new BadRequestException('Érvénytelen Stripe visszatérési kérés.');
    }
    const frontend = this.baseUrl('FRONTEND_URL');
    const hash = digest(state);
    const attempt = this.validateAttempt(
      await this.dataSource.manager.findOne(StripeConnectAttempt, {
        where: { stateHash: hash },
      }),
      hash,
    );
    if (!accountId(attempt.accountId))
      throw new BadRequestException('Nincs rögzített Stripe fiók.');
    await this.authorize(
      this.dataSource.manager,
      attempt.storeId,
      attempt.actorId,
    );
    // No remote I/O under a database write lock. Recheck all local state before commit.
    const account: unknown = await this.provider(() =>
      this.stripe.accounts.retrieve(attempt.accountId!),
    );
    if (
      !pluginConfigObject(account) ||
      account.deleted ||
      typeof account.id !== 'string' ||
      account.id !== attempt.accountId ||
      account.type !== 'standard' ||
      !pluginConfigObject(account.metadata) ||
      account.metadata.platform_store_id !== attempt.storeId ||
      account.metadata.platform_connect_attempt !== attempt.attemptId
    ) {
      throw new BadRequestException(
        'A Stripe fiók nem egyezik a csatlakoztatási kéréssel.',
      );
    }
    const redirect = `${frontend}/stores/${attempt.storeId}/plugins`;
    if (
      account.details_submitted !== true ||
      !pluginConfigObject(account.capabilities) ||
      account.capabilities.transfers !== 'active' ||
      account.payouts_enabled !== true
    ) {
      return res.redirect(`${redirect}?stripe=incomplete`);
    }
    await this.dataSource.transaction(async (manager) => {
      const { install, config } = await this.target(
        manager,
        attempt.storeId,
        attempt.actorId,
      );
      const current = this.validateAttempt(
        await manager.findOne(StripeConnectAttempt, {
          where: { storeId: attempt.storeId },
          lock: { mode: 'pessimistic_write' },
        }),
        hash,
      );
      if (
        current.attemptId !== attempt.attemptId ||
        current.accountId !== account.id ||
        current.actorId !== attempt.actorId ||
        current.installationId !== install.id ||
        current.installationId !== attempt.installationId
      ) {
        throw new ConflictException('A Stripe csatlakoztatás megváltozott.');
      }
      const updated = await manager.update(
        InstalledPlugin,
        {
          id: install.id,
          store_id: attempt.storeId,
          plugin_id: install.plugin_id,
          enabled: true,
        },
        {
          config: writePluginConfig(install, {
            ...config,
            destinationAccountId: account.id,
          }),
        },
      );
      if (updated.affected !== 1)
        throw new ConflictException('A Stripe telepítés megváltozott.');
      current.completedAt = new Date();
      await manager.save(StripeConnectAttempt, current);
    });
    return res.redirect(`${redirect}?stripe=success`);
  }
}
