import { Injectable } from '@nestjs/common';
import type { User } from '../user/entities/user.entity';
import { UserService } from '../user/user.service';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RevokedAccessToken } from './entities/revoked-access-token.entity';
import type { AccessTokenSession } from './access-token-session';
import * as bcrypt from 'bcrypt';

@Injectable()
export class AuthService {
  constructor(
    private userService: UserService,
    private jwtService: JwtService,
    @InjectRepository(RevokedAccessToken)
    private readonly revokedTokens: Repository<RevokedAccessToken>,
  ) {}

  async validateUser(
    email: string,
    pass: string,
  ): Promise<Omit<User, 'password'> | null> {
    if (!email || !pass) return null;
    const user = await this.userService.findOneByEmail(email);
    if (
      user?.password &&
      !user.disabledAt &&
      (await bcrypt.compare(pass, user.password))
    ) {
      const { password: _password, ...result } = user;
      return result;
    }
    return null;
  }

  async logout(session: AccessTokenSession) {
    await this.revokedTokens.query(
      `
      WITH expired AS (
        DELETE FROM revoked_access_tokens
        WHERE token_hash IN (
          SELECT token_hash FROM revoked_access_tokens
          WHERE expires_at <= CURRENT_TIMESTAMP ORDER BY expires_at LIMIT 500
          FOR UPDATE SKIP LOCKED
        )
      )
      INSERT INTO revoked_access_tokens (token_hash, expires_at)
      VALUES ($1, $2) ON CONFLICT (token_hash) DO NOTHING
    `,
      [session.tokenHash, session.expiresAt],
    );
  }

  async login(
    user: Pick<User, 'id' | 'email' | 'role'> &
      Partial<Pick<User, 'username' | 'passwordVersion'>>,
  ) {
    const payload = {
      email: user.email,
      sub: user.id,
      role: user.role,
      username: user.username,
      pv: user.passwordVersion ?? 0,
      jti: randomUUID(),
    };

    return {
      access_token: this.jwtService.sign(payload),
    };
  }
}
