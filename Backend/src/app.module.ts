import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { CacheModule } from '@nestjs/cache-manager';
import { createKeyv } from '@keyv/redis';

import { StoreModule } from './modules/store/store.module'; 
import { CategoryModule } from './modules/category/category.module';
import { ProductModule } from './modules/product/product.module'; 
import { UserModule } from './modules/user/user.module';
import { AuthModule } from './modules/auth/auth.module';
import { PageModule } from './modules/page/page.module';
import { ComponentModule } from './modules/component/component.module';
import { WebhookEventModule } from './modules/webhook-event/webhook-event.module';
import { PluginModule } from './modules/plugin/plugin.module';
import { OrderModule } from './modules/order/order.module';
import { InstalledPluginModule } from './modules/installed-plugin/installed-plugin.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { MailModule } from './modules/mail/mail.module';
import { StripeController } from './modules/payment/stripe.controller';
import { NotificationModule } from './modules/notification/notification.module';
import { StoreTeamModule } from './modules/store-team/store-team.module';
import { CouponModule } from './modules/coupon/coupon.module';
import { ReviewModule } from './modules/review/review.module';
import { LoginAuditLog } from './modules/auth/entities/login-audit-log.entity';


@Module({
  imports: [
   ConfigModule.forRoot({ isGlobal: true,
    envFilePath: '.env',
    }),



// ... az imports tömbben:
CacheModule.registerAsync({
  isGlobal: true,
  imports: [ConfigModule], // <-- Biztos ami biztos, hogy lássa a környezetet
  useFactory: async () => {
    const redisHost = process.env.REDIS_HOST || 'localhost';
    const redisPort = process.env.REDIS_PORT || 6379;

    return {
      stores: [
        createKeyv(`redis://${redisHost}:${redisPort}`),
      ],
      ttl: 60000,
    };
  },
}),



TypeOrmModule.forRootAsync({
  imports: [ConfigModule],
  inject: [ConfigService],
  useFactory: (config: ConfigService) => ({
    type: 'postgres',
    host: config.getOrThrow<string>('DATABASE_HOST'),
    port: Number(config.getOrThrow('DATABASE_PORT')),
    username: config.getOrThrow<string>('DATABASE_USER'),
    password: config.getOrThrow<string>('DATABASE_PASS'),
    database: config.getOrThrow<string>('DATABASE_NAME'),
    autoLoadEntities: true,
    synchronize: true,
    ssl: false,
  }),
}),

    StoreModule,
    CategoryModule,
    ProductModule,
    UserModule,
    PageModule,
    ComponentModule,
    WebhookEventModule,
    PluginModule,
    InstalledPluginModule,
    OrderModule,
    AuthModule,
    AnalyticsModule,
    MailModule,
    NotificationModule,
    StoreTeamModule,
    CouponModule,
    ReviewModule,
    LoginAuditLog,
    
  ],
  controllers: [StripeController],
})
export class AppModule {}