import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, LessThanOrEqual, MoreThan, Repository } from 'typeorm';
import { createHash, randomBytes } from 'node:crypto';
import * as bcrypt from 'bcrypt';
import { User } from '../user/entities/user.entity';
import { MailService } from '../mail/mail.service';

const resetHash = (token: string) =>
  createHash('sha256').update(token).digest('hex');

@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly mail: MailService,
  ) {}

  async request(email: unknown) {
    if (typeof email !== 'string' || email.length > 254 || !email.trim())
      return;
    try {
      const user = await this.users.findOne({
        where: { email: email.trim(), disabledAt: IsNull() },
        select: { id: true, email: true, passwordVersion: true },
      });
      if (!user) return;
      const token = randomBytes(32).toString('hex');
      const expires = new Date(Date.now() + 30 * 60_000);
      const account = {
        id: user.id,
        passwordVersion: user.passwordVersion,
        disabledAt: IsNull(),
      };
      const result = await this.users.update(
        [
          { ...account, passwordResetExpiresAt: IsNull() },
          {
            ...account,
            passwordResetExpiresAt: LessThanOrEqual(
              new Date(expires.getTime() - 60_000),
            ),
          },
        ],
        {
          passwordResetHash: resetHash(token),
          passwordResetExpiresAt: expires,
        },
      );
      if (result.affected !== 1) return;
      const url = new URL(
        '/forgot-password',
        process.env.FRONTEND_URL ?? 'http://localhost:3001',
      );
      url.hash = new URLSearchParams({ token }).toString();
      await this.mail.sendPasswordReset(user.email, url.href);
    } catch {
      this.logger.warn(
        'A jelszó-visszaállítási kérést nem sikerült feldolgozni.',
      );
    }
  }

  async confirm(token: unknown, password: unknown) {
    if (
      typeof token !== 'string' ||
      !/^[a-f0-9]{64}$/.test(token) ||
      typeof password !== 'string' ||
      password.length < 6 ||
      Buffer.byteLength(password, 'utf8') > 72
    ) {
      throw new BadRequestException('Érvénytelen visszaállítási adat.');
    }
    const hash = resetHash(token);
    const account = await this.users.findOne({
      where: {
        disabledAt: IsNull(),
        passwordResetHash: hash,
        passwordResetExpiresAt: MoreThan(new Date()),
      },
      select: { id: true },
    });
    if (!account)
      throw new BadRequestException(
        'A visszaállítási hivatkozás érvénytelen vagy lejárt.',
      );

    const passwordHash = await bcrypt.hash(password, 12);
    const result = await this.users.update(
      {
        id: account.id,
        disabledAt: IsNull(),
        passwordResetHash: hash,
        passwordResetExpiresAt: MoreThan(new Date()),
      },
      {
        password: passwordHash,
        passwordVersion: () => '"passwordVersion" + 1',
        passwordResetHash: null,
        passwordResetExpiresAt: null,
      },
    );
    if (result.affected !== 1) {
      throw new BadRequestException(
        'A visszaállítási hivatkozás érvénytelen vagy lejárt.',
      );
    }
    return { success: true };
  }
}
