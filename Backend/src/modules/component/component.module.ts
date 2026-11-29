import { Module } from '@nestjs/common';
import { ComponentService } from './component.service';
import { ComponentController } from './component.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Component } from './entities/component.entity';
import { PageModule } from '../page/page.module';

@Module({
  imports: [TypeOrmModule.forFeature([Component]),
  PageModule],
  controllers: [ComponentController],
  providers: [ComponentService],
})
export class ComponentModule {}
