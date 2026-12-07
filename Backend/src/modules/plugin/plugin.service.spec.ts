import { getRepositoryToken } from '@nestjs/typeorm';
import { NotificationService } from '../notification/notification.service';
import { Plugin } from './entities/plugin.entity';
import { Test, TestingModule } from '@nestjs/testing';
import { PluginService } from './plugin.service';

describe('PluginService', () => {
  let service: PluginService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PluginService,
        { provide: NotificationService, useValue: {} },
        { provide: getRepositoryToken(Plugin), useValue: {} },
      ],
    }).compile();

    service = module.get<PluginService>(PluginService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
