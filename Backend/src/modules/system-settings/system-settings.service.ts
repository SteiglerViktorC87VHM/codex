import { Injectable, Inject, Optional, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { CatalogCache } from '../catalog-cache';
import { SystemSetting } from './entities/system-setting.entity';

@Injectable()
export class SystemSettingsService {
  constructor(
    @Inject(CACHE_MANAGER) private readonly cacheManager: Cache,
    @InjectRepository(SystemSetting)
    private readonly settingsRepository: Repository<SystemSetting>,
    @Optional() private readonly catalogCache?: CatalogCache,
  ) {}

  async getSettings(): Promise<SystemSetting> {
    let settings = await this.settingsRepository.findOne({ where: { id: 1 } });

    if (!settings) {
      await this.settingsRepository.createQueryBuilder()
        .insert()
        .values({ id: 1 })
        .orIgnore()
        .execute();
      settings = await this.settingsRepository.findOneByOrFail({ id: 1 });
    }

    return settings;
  }

  async updateSettings(
    data: Partial<
      Pick<
        SystemSetting,
        | 'maintenance_mode'
        | 'maintenance_message'
        | 'allow_new_stores'
        | 'cart_reservation_minutes'
        | 'marketing_cooldown_days'
      >
    >,
  ): Promise<SystemSetting> {
    const changes: Partial<SystemSetting> = {};

    if (typeof data.maintenance_mode === 'boolean') {
      changes.maintenance_mode = data.maintenance_mode;
    }
    if (typeof data.maintenance_message === 'string') {
      changes.maintenance_message = data.maintenance_message;
    }
    if (typeof data.allow_new_stores === 'boolean') {
      changes.allow_new_stores = data.allow_new_stores;
    }
    if (typeof data.cart_reservation_minutes === 'number') {
      if (data.cart_reservation_minutes < 1 || data.cart_reservation_minutes > 1440) {
        throw new BadRequestException('A kosárfoglalási idő 1 és 1440 perc között lehet!');
      }
      changes.cart_reservation_minutes = Math.floor(data.cart_reservation_minutes);
    }
    if (typeof data.marketing_cooldown_days === 'number') {
      if (data.marketing_cooldown_days < 0 || data.marketing_cooldown_days > 365) {
        throw new BadRequestException('A marketing cooldown 0 és 365 nap között lehet!');
      }
      changes.marketing_cooldown_days = Math.floor(data.marketing_cooldown_days);
    }

    if (Object.keys(changes).length > 0) {
      await this.settingsRepository.createQueryBuilder().insert().values({ id: 1 }).orIgnore().execute();
      await this.settingsRepository.update({ id: 1 }, changes);
    }
    return this.getSettings();
  }

  async clearCache(): Promise<{ success: boolean; message: string }> {
    if (typeof (this.cacheManager as any).clear === 'function') {
      await (this.cacheManager as any).clear();
    } else if (typeof (this.cacheManager as any).reset === 'function') {
      await (this.cacheManager as any).reset();
    }

    await this.catalogCache?.invalidateAll();

    return {
      success: true,
      message: 'A rendszer gyorsítótára sikeresen kiürítve!',
    };
  }
}
