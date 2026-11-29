import { getRepositoryToken } from '@nestjs/typeorm';
import { SystemSettingsService } from '../system-settings/system-settings.service';
import { Store } from './entities/store.entity';
import { StoreConfig } from './entities/store-config';
import { Test, TestingModule } from '@nestjs/testing';
import { StoreService } from './store.service';

describe('StoreService', () => {
  let service: StoreService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [StoreService,
        { provide: SystemSettingsService, useValue: {} },
        { provide: getRepositoryToken(Store), useValue: {} },
        { provide: getRepositoryToken(StoreConfig), useValue: {} },
      ],
    }).compile();

    service = module.get<StoreService>(StoreService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
