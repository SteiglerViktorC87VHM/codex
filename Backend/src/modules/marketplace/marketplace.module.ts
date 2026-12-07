import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Store } from 'src/modules/store/entities/store.entity';
import { Product } from 'src/modules/product/entities/product.entity';
import { ArukeresoXmlAdapter } from './marketplace-adapters';
import { MarketplaceController } from './marketplace.controller';
import { MarketplaceService } from './marketplace.service';

@Module({
  imports: [TypeOrmModule.forFeature([Store, Product])],
  controllers: [MarketplaceController],
  providers: [ArukeresoXmlAdapter, MarketplaceService],
  exports: [MarketplaceService],
})
export class MarketplaceModule {}
