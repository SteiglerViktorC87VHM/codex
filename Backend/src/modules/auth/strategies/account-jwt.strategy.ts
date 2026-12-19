import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'node:crypto';
import { isUUID } from 'class-validator';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { Repository } from 'typeorm';
import { User } from '../../user/entities/user.entity';
import type { AccessTokenRequest } from '../access-token-session';
import { getJwtSecret } from '../jwt.config';

const extractBearer = ExtractJwt.fromAuthHeaderAsBearerToken();

@Injectable()
export class AccountJwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {
    super({
      jwtFromRequest: extractBearer,
      ignoreExpiration: false,
      secretOrKey: getJwtSecret(config),
      algorithms: ['HS256'],
      passReqToCallback: true,
    });
  }

  async validate(
    req: AccessTokenRequest,
    payload: {
      sub?: string;
      role?: string;
      pv?: number;
      exp?: number;
      iat?: number;
    },
  ) {
    const bearer = extractBearer(req);
    if (
      !bearer ||
      typeof payload?.sub !== 'string' ||
      !isUUID(payload.sub) ||
      typeof payload.exp !== 'number' ||
      !Number.isSafeInteger(payload.exp) ||
      payload.exp <= Date.now() / 1000
    ) {
      return null;
    }
    // Hash the signed portion as well as the signature's bytes so alternate
    // Base64 encodings of the same signature share a revocation record.
    const [header, claims, signature] = bearer.split('.');
    const tokenHash = createHash('sha256')
      .update(`${header}.${claims}.`)
      .update(Buffer.from(signature, 'base64url'))
      .digest('hex');
    const account = await this.users
      .createQueryBuilder('account')
      .select([
        'account.id',
        'account.email',
        'account.role',
        'account.passwordVersion',
      ])
      .where('account.id = :accountId', { accountId: payload.sub })
      .andWhere('account.disabledAt IS NULL')
      .andWhere(
        `NOT EXISTS (
        SELECT 1 FROM revoked_access_tokens WHERE token_hash = :tokenHash AND expires_at > CURRENT_TIMESTAMP
      )`,
        { tokenHash },
      )
      .getOne();
    if (
      !account ||
      account.role !== payload.role ||
      account.passwordVersion !== (payload.pv ?? 0)
    ) {
      return null;
    }
    req.accessTokenSession = {
      tokenHash,
      expiresAt: new Date(payload.exp * 1000),
      accountVersion: account.passwordVersion,
      ...(Number.isSafeInteger(payload.iat)
        ? { authenticatedAt: payload.iat }
        : {}),
    };
    return { userId: account.id, email: account.email, role: account.role };
  }
}
