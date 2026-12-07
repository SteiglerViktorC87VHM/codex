import { StorePermissionGuard } from '../auth/guards/store-permission.guard';
import { MaintenanceGuard } from '../auth/guards/maintenance.guard';
import { Test, TestingModule } from '@nestjs/testing';
import { OrderController } from './order.controller';
import { OrderService } from './order.service';

describe('OrderController', () => {
  let controller: OrderController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [OrderController],
      providers: [{ provide: OrderService, useValue: {} }],
    })
      .overrideGuard(MaintenanceGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(StorePermissionGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<OrderController>(OrderController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
