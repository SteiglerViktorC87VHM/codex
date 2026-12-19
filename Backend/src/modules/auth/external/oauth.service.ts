import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { DataSource, type EntityManager, MoreThan } from 'typeorm';
import { User } from '../../user/entities/user.entity';
import { Role } from '../../user/enum/role.enum';
import { RevokedAccessToken } from '../entities/revoked-access-token.entity';
import { ExternalIdentity } from '../entities/external-identity.entity';
import { OAuthProviders, type ProviderIdentity } from './oauth-provider';
import { OAuthFlowStore } from './oauth-flow.store';

const random = () => randomBytes(32).toString('base64url');
export const digest = (value: string) =>
  createHash('sha256').update(value).digest('base64url');
const validSecret = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

interface LinkAccount {
  id: string;
  tokenHash: string;
  version: number;
}
interface Flow {
  binding: string;
  verifier: string;
  nonce: string;
  returnTo: string | null;
  link?: string;
}

export function oauthReturnPath(value: unknown): string | null {
  if (
    typeof value !== 'string' ||
    value.length > 1500 ||
    !/^\/(?!\/)/.test(value) ||
    /[\\\u0000-\u0020\u007f]/.test(value)
  )
    return null;
  const url = new URL(value, 'https://local.invalid');
  if (
    url.origin !== 'https://local.invalid' ||
    /^\/(?:\/|auth\/external\/)/.test(url.pathname)
  )
    return null;
  return url.pathname + url.search + url.hash;
}

@Injectable()
export class OAuthService {
  constructor(
    private readonly providers: OAuthProviders,
    private readonly state: OAuthFlowStore,
    private readonly data: DataSource,
  ) {}

  enabled() {
    return this.providers.enabled();
  }

  async begin(
    provider: string,
    body: Record<string, unknown>,
    account?: LinkAccount,
  ) {
    const config = this.providers.get(provider);
    if (!config) throw new NotFoundException();
    if (!validSecret(body.challenge))
      throw new BadRequestException('Érvénytelen böngészőmunkamenet.');
    const state = random();
    const flow: Flow = {
      binding: account
        ? `${body.challenge}:${account.tokenHash}`
        : body.challenge,
      verifier: random(),
      nonce: random(),
      returnTo: oauthReturnPath(body.returnTo),
      ...(account ? { link: account.id } : {}),
    };
    await this.state.put(`flow:${provider}:${state}`, flow);
    const url = new URL(config.authorization);
    url.search = new URLSearchParams({
      client_id: config.id,
      response_type: 'code',
      scope: 'openid email profile',
      redirect_uri: config.callback,
      state,
      nonce: flow.nonce,
      code_challenge: digest(flow.verifier),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    }).toString();
    return { authorizationUrl: url.href, state };
  }

  async complete(
    provider: string,
    body: Record<string, unknown>,
    account?: LinkAccount,
  ) {
    const config = this.providers.get(provider);
    if (!config) throw new NotFoundException();
    const { state, proof, code } = body;
    if (
      !validSecret(state) ||
      !validSecret(proof) ||
      typeof code !== 'string' ||
      !code ||
      code.length > 4096
    ) {
      throw new UnauthorizedException('Érvénytelen hitelesítési munkamenet.');
    }
    const challenge = digest(proof);
    const flow = await this.state.take<Flow>(
      `flow:${provider}:${state}`,
      account ? `${challenge}:${account.tokenHash}` : challenge,
    );
    if (!flow || flow.link !== account?.id)
      throw new UnauthorizedException(
        'A hitelesítési munkamenet lejárt vagy érvénytelen.',
      );
    const identity = await this.providers.exchange(
      config,
      code,
      flow.verifier,
      flow.nonce,
    );
    const user = await this.resolveAccount(provider, identity, account);
    return { user, returnTo: flow.returnTo };
  }

  private async resolveAccount(
    provider: string,
    identity: ProviderIdentity,
    link?: LinkAccount,
  ) {
    try {
      return await this.data.transaction(async (manager) => {
        // Serialize callbacks for the same provider identity before inspecting account state.
        await manager.query(
          'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
          [`oauth:${provider}:${identity.subject}`],
        );
        const identities = manager.getRepository(ExternalIdentity);
        const users = manager.getRepository(User);
        const existing = await identities.findOneBy({
          provider,
          subject: identity.subject,
        });
        if (link && existing && existing.userId !== link.id)
          throw new ConflictException('Ez a külső fiók már használatban van.');
        const userId = link?.id ?? existing?.userId;
        if (userId) {
          const user = await users
            .createQueryBuilder('account')
            .addSelect(['account.disabledAt', 'account.passwordVersion'])
            .where('account.id = :userId', { userId })
            .setLock('pessimistic_write')
            .getOne();
          if (!user || user.disabledAt)
            throw new UnauthorizedException('A fiók nem érhető el.');
          if (link) await this.ensureCurrentSession(manager, user, link);
          else if (
            !(await identities.existsBy({
              provider,
              subject: identity.subject,
              userId,
            }))
          ) {
            throw new UnauthorizedException(
              'A külső kapcsolat időközben megszűnt.',
            );
          }
          if (!existing)
            await identities.insert({
              provider,
              subject: identity.subject,
              userId,
            });
          return user;
        }
        if (!identity.email || !identity.emailVerified)
          throw new UnauthorizedException(
            'A regisztrációhoz igazolt e-mail-cím szükséges.',
          );
        // Serialize registrations from different providers sharing this email.
        await manager.query(
          'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
          [`oauth-email:${identity.email}`],
        );
        if (
          await users
            .createQueryBuilder('account')
            .where('lower(account.email) = :email', { email: identity.email })
            .getExists()
        ) {
          throw new ConflictException(
            'Jelentkezz be a meglévő fiókodba, és kapcsold össze a profilodban.',
          );
        }
        const user = await users.save(
          users.create({
            email: identity.email,
            fullName: identity.name,
            role: Role.USER,
            password: null,
          }),
        );
        await identities.insert({
          provider,
          subject: identity.subject,
          userId: user.id,
        });
        return user;
      });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === '23505') {
        throw new ConflictException(
          'A fiók már létezik vagy a szolgáltató már össze van kapcsolva.',
        );
      }
      throw error;
    }
  }

  async connections(userId: string) {
    const set = await this.data
      .getRepository(ExternalIdentity)
      .find({ where: { userId }, select: { provider: true } });
    return set.map(({ provider }) => provider).sort();
  }

  async unlink(link: LinkAccount, provider: string) {
    const userId = link.id;
    await this.data.transaction(async (manager) => {
      const user = await manager
        .getRepository(User)
        .createQueryBuilder('account')
        .addSelect([
          'account.password',
          'account.disabledAt',
          'account.passwordVersion',
        ])
        .where('account.id = :userId', { userId })
        .setLock('pessimistic_write')
        .getOne();
      if (!user || user.disabledAt)
        throw new UnauthorizedException('A fiók nem érhető el.');
      await this.ensureCurrentSession(manager, user, link);
      const identities = manager.getRepository(ExternalIdentity);
      const connections = await identities.findBy({ userId });
      if (!connections.some((connection) => connection.provider === provider))
        return;
      if (
        !user.password &&
        !connections.some(
          (connection) =>
            connection.provider !== provider &&
            this.providers.get(connection.provider),
        )
      ) {
        throw new ConflictException(
          'Legalább egy használható bejelentkezési módnak meg kell maradnia.',
        );
      }
      await identities.delete({ userId, provider });
    });
  }
  private async ensureCurrentSession(
    manager: EntityManager,
    user: User,
    link: LinkAccount,
  ) {
    if (
      user.passwordVersion !== link.version ||
      (await manager.getRepository(RevokedAccessToken).existsBy({
        tokenHash: link.tokenHash,
        expiresAt: MoreThan(new Date()),
      }))
    )
      throw new UnauthorizedException(
        'Ehhez jelentkezz be újra, majd ismételd meg a műveletet.',
      );
  }
}
