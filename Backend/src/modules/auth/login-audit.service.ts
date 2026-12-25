import type { Request } from 'express';
import { isIP } from 'node:net';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type EntityManager } from 'typeorm';
import { LoginAuditLog } from './entities/login-audit-log.entity';

type LoginAuditRequest = Partial<Pick<Request, 'ip' | 'headers'>> & {
  socket?: Pick<Request['socket'], 'remoteAddress'>;
};

export interface GeoLocationInfo {
  country: string | null;
  region: string | null;
  city: string | null;
}

@Injectable()
export class LoginAuditService {
  constructor(
    @InjectRepository(LoginAuditLog)
    private readonly loginAuditRepo: Repository<LoginAuditLog>,
  ) {}

  extractIp(req: LoginAuditRequest | null | undefined): string | null {
    const ip = req?.ip ?? req?.socket?.remoteAddress;
    if (typeof ip !== 'string') return null;
    const normalized = ip.replace(/^::ffff:/i, '');
    return isIP(normalized) ? normalized : null;
  }

  private isPrivateOrLocalIp(ip: string | null): boolean {
    if (!ip) return true;
    const normalized = ip.trim().toLowerCase();
    if (
      normalized === '::1' ||
      normalized === 'localhost' ||
      normalized.startsWith('127.') ||
      normalized.startsWith('10.') ||
      normalized.startsWith('192.168.') ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd')
    ) {
      return true;
    }

    // 172.16.0.0 - 172.31.255.255 tartomány
    if (normalized.startsWith('172.')) {
      const secondOctet = Number(normalized.split('.')[1]);
      if (secondOctet >= 16 && secondOctet <= 31) {
        return true;
      }
    }

    return false;
  }

  async resolveGeoLocation(ip: string | null): Promise<GeoLocationInfo> {
    if (!ip || this.isPrivateOrLocalIp(ip)) {
      return {
        country: 'Helyi hálózat',
        region: null,
        city: 'Localhost',
      };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1800);

    try {
      const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, {
        signal: controller.signal,
      });
      if (!res.ok) {
        return { country: null, region: null, city: null };
      }
      const data: unknown = await res.json();
      if (
        typeof data !== 'object' ||
        data === null ||
        ('success' in data && data.success === false)
      ) {
        return { country: null, region: null, city: null };
      }
      return {
        country:
          'country' in data && typeof data.country === 'string'
            ? data.country || null
            : null,
        region:
          'region' in data && typeof data.region === 'string'
            ? data.region || null
            : null,
        city:
          'city' in data && typeof data.city === 'string'
            ? data.city || null
            : null,
      };
    } catch {
      return { country: null, region: null, city: null };
    } finally {
      clearTimeout(timeout);
    }
  }

  summarizeUserAgent(ua: string | null): string {
    if (!ua) return 'Ismeretlen eszköz';

    const os = /windows nt/i.test(ua)
      ? 'Windows'
      : /mac os x|macintosh/i.test(ua)
        ? 'macOS'
        : /android/i.test(ua)
          ? 'Android'
          : /iphone|ipad|ipod/i.test(ua)
            ? 'iOS'
            : /linux/i.test(ua)
              ? 'Linux'
              : 'Egyéb OS';

    const browser = /edg\//i.test(ua)
      ? 'Edge'
      : /opr\/|opera/i.test(ua)
        ? 'Opera'
        : /chrome\//i.test(ua)
          ? 'Chrome'
          : /firefox\//i.test(ua)
            ? 'Firefox'
            : /safari\//i.test(ua)
              ? 'Safari'
              : 'Egyéb böngésző';

    return `${browser} · ${os}`;
  }

  async recordLoginAttempt(
    params: {
      req: LoginAuditRequest;
      attemptedEmail?: string | null;
      user?: {
        id?: string;
        email?: string | null;
        username?: string | null;
        role?: string | null;
      } | null;
      success: boolean;
      failureReason?: string | null;
      external?: {
        action: NonNullable<LoginAuditLog['externalAction']>;
        provider: string;
      };
    },
    tx?: EntityManager,
  ): Promise<void> {
    try {
      const ipAddress = this.extractIp(params.req);
      const userAgent =
        typeof params.req?.headers?.['user-agent'] === 'string'
          ? params.req.headers['user-agent']
          : null;
      const deviceSummary = this.summarizeUserAgent(userAgent);
      const geo =
        !tx && process.env.LOGIN_GEO_LOOKUP === 'true'
          ? await this.resolveGeoLocation(ipAddress)
          : { country: null, region: null, city: null };

      const entry = this.loginAuditRepo.create({
        userId: params.user?.id ?? null,
        attemptedEmail:
          params.user?.email ||
          params.attemptedEmail?.trim().toLowerCase() ||
          null,
        username: params.user?.username ?? null,
        role: params.user?.role ?? null,
        success: params.success,
        failureReason: params.success
          ? null
          : (params.failureReason ?? 'INVALID_CREDENTIALS'),
        ...(params.external
          ? {
              externalAction: params.external.action,
              externalProvider: ['google', 'microsoft', 'facebook'].includes(
                params.external.provider,
              )
                ? params.external.provider
                : null,
            }
          : {}),
        ipAddress,
        country: geo.country,
        region: geo.region,
        city: geo.city,
        deviceSummary,
        userAgent: null,
      });

      await (tx?.getRepository(LoginAuditLog) ?? this.loginAuditRepo).save(
        entry,
      );
    } catch {
      console.error('A bejelentkezési auditnapló mentése sikertelen.');
      if (
        tx ||
        (params.success &&
          (!params.external || params.external.action === 'login'))
      ) {
        throw new ServiceUnavailableException(
          'A sikeres belépés nem naplózható.',
        );
      }
    }
  }

  async findAllForAdmin(filters?: {
    search?: string;
    ip?: string;
    city?: string;
    success?: string;
    limit?: number;
  }) {
    const qb = this.loginAuditRepo
      .createQueryBuilder('log')
      .orderBy('log.createdAt', 'DESC')
      .take(
        filters?.limit && filters.limit > 0
          ? Math.min(filters.limit, 500)
          : 200,
      );

    if (filters?.success === 'true' || filters?.success === 'false') {
      qb.andWhere('log.success = :success', {
        success: filters.success === 'true',
      });
    }

    if (filters?.ip?.trim()) {
      qb.andWhere('LOWER(log.ipAddress) LIKE :ip', {
        ip: `%${filters.ip.trim().toLowerCase()}%`,
      });
    }

    if (filters?.city?.trim()) {
      qb.andWhere("LOWER(COALESCE(log.city, '')) LIKE :city", {
        city: `%${filters.city.trim().toLowerCase()}%`,
      });
    }

    if (filters?.search?.trim()) {
      const q = `%${filters.search.trim().toLowerCase()}%`;
      qb.andWhere(
        `(LOWER(COALESCE(log.attemptedEmail, '')) LIKE :q
          OR LOWER(COALESCE(log.username, '')) LIKE :q
          OR LOWER(COALESCE(log.ipAddress, '')) LIKE :q
          OR LOWER(COALESCE(log.city, '')) LIKE :q
          OR LOWER(COALESCE(log.country, '')) LIKE :q
          OR LOWER(COALESCE(log.deviceSummary, '')) LIKE :q)`,
        { q },
      );
    }

    return (await qb.getMany()).map((row) => ({ ...row, userAgent: null }));
  }
}
