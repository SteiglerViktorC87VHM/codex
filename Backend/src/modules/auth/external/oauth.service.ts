import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
  HttpException,
  HttpStatus,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { DataSource, type EntityManager, MoreThan } from 'typeorm';
import { isEmail } from 'class-validator';
import { MailService } from '../../mail/mail.service';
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
  log: (
    manager: EntityManager,
    action: 'link' | 'unlink',
    provider: string,
    user: User,
  ) => Promise<void>;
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

interface Enrollment {
  binding: string;
  identity: ProviderIdentity;
  returnTo: string | null;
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
    private readonly mail: MailService,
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
      scope: config.scope,
      redirect_uri: config.callback,
      state,
      ...(config.oidc
        ? {
            nonce: flow.nonce,
            code_challenge: digest(flow.verifier),
            code_challenge_method: 'S256',
            prompt: 'select_account',
          }
        : {}),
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
    if (user) return { user, returnTo: flow.returnTo };
    const ticket = random();
    const enrollment: Enrollment = {
      binding: challenge,
      identity,
      returnTo: flow.returnTo,
    };
    await this.state.put(`enroll:${provider}:${ticket}`, enrollment);
    return {
      verification: { ticket, suggestedEmail: identity.email },
      returnTo: flow.returnTo,
    };
  }

  async sendEmail(provider: string, body: Record<string, unknown>) {
    if (!this.providers.get(provider)) throw new NotFoundException();
    const { ticket, proof, email } = body;
    if (
      !validSecret(ticket) ||
      !validSecret(proof) ||
      typeof email !== 'string' ||
      email.length > 254 ||
      !isEmail(email)
    ) {
      throw new BadRequestException(
        'Érvényes e-mail-cím és böngészőmunkamenet szükséges.',
      );
    }
    const normalized = email.toLowerCase();
    const enrollment = await this.state.take<Enrollment>(
      `enroll:${provider}:${ticket}`,
      digest(proof),
    );
    if (!enrollment)
      throw new UnauthorizedException('Az e-mail-ellenőrzés lejárt.');
    const exists = await this.data
      .getRepository(User)
      .createQueryBuilder('account')
      .where('lower(account.email) = :email', { email: normalized })
      .getExists();
    if (exists)
      throw new ConflictException(
        'Jelentkezz be a meglévő fiókodba, és kapcsold össze a profilodban.',
      );
    if (!(await this.state.allowEmail(digest(normalized)))) {
      throw new HttpException(
        'A megerősítő e-mail nemrég elküldésre került.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const code = String(randomInt(100_000_000)).padStart(8, '0');
    const emailTicket = random();
    const verification = {
      ...enrollment,
      identity: { ...enrollment.identity, email: normalized },
      answer: digest(`${emailTicket}:${code}`),
    };
    await this.state.put(`email:${provider}:${emailTicket}`, verification);
    try {
      await this.mail.sendExternalVerification(normalized, code);
    } catch {
      throw new ServiceUnavailableException(
        'A megerősítő e-mail küldése sikertelen.',
      );
    }
    return { ticket: emailTicket };
  }

  async verifyEmail(provider: string, body: Record<string, unknown>) {
    if (!this.providers.get(provider)) throw new NotFoundException();
    const { ticket, proof, code } = body;
    if (
      !validSecret(ticket) ||
      !validSecret(proof) ||
      typeof code !== 'string' ||
      !/^\d{8}$/.test(code)
    ) {
      throw new UnauthorizedException('Érvénytelen megerősítő kód.');
    }
    const enrollment = await this.state.take<Enrollment>(
      `email:${provider}:${ticket}`,
      digest(proof),
      digest(`${ticket}:${code}`),
    );
    if (!enrollment?.identity.email)
      throw new UnauthorizedException('A megerősítő kód hibás vagy lejárt.');
    const user = await this.resolveAccount(provider, {
      ...enrollment.identity,
      emailVerified: true,
    });
    if (!user) throw new UnauthorizedException('A regisztráció sikertelen.');
    return { user, returnTo: enrollment.returnTo };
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
          if (link) await link.log(manager, 'link', provider, user);
          return user;
        }
        if (!identity.email || !identity.emailVerified) return;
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
    return this.data.transaction(async (manager) => {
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
      await link.log(manager, 'unlink', provider, user);
      return true;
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
