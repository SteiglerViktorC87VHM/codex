import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { isUUID } from 'class-validator';
import { Repository } from 'typeorm';
import { User } from '../../user/entities/user.entity';
import { JwtStrategy } from './jwt.strategy';

@Injectable()
export class AccountJwtStrategy extends JwtStrategy {
  constructor(config: ConfigService, @InjectRepository(User) private readonly users: Repository<User>) {
    super(config);
  }

  async validate(payload: { sub?: string; role?: string; pv?: number }) {
    if (!payload?.sub || !isUUID(payload.sub)) return null;
    const account = await this.users.findOne({
      where: { id: payload.sub },
      select: { id: true, email: true, role: true, passwordVersion: true },
    });
    if (!account || account.role !== payload.role || account.passwordVersion !== (payload.pv ?? 0)) {
      return null;
    }
    return { userId: account.id, email: account.email, role: account.role };
  }
}
