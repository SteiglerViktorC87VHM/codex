import { Module, Global } from '@nestjs/common';
import { MailerModule } from '@nestjs-modules/mailer';
import { HandlebarsAdapter } from '@nestjs-modules/mailer/dist/adapters/handlebars.adapter';
import { MailService } from './mail.service';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { join } from 'path';

@Global()
@Module({
  imports: [
    MailerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        transport: {
          host: config.get('SMTP_HOST', '127.0.0.1'),
          port: Number(config.get('SMTP_PORT', '1025')),
          secure: config.get('SMTP_SECURE') === 'true',
          requireTLS:
            config.get('NODE_ENV') === 'production' &&
            config.get('SMTP_SECURE') !== 'true',
          connectionTimeout: 5000,
          socketTimeout: 10000,
          auth:
            config.get('SMTP_USER') && config.get('SMTP_PASS')
              ? {
                  user: config.get<string>('SMTP_USER')!,
                  pass: config.get<string>('SMTP_PASS')!,
                }
              : undefined,
        },
        defaults: {
          from: config.get(
            'SMTP_FROM',
            '"Modular Platform" <noreply@modular.hu>',
          ),
        },
        template: {
          dir: join(__dirname, 'templates'), // Ide kerülnek a HTML sablonok
          adapter: new HandlebarsAdapter(),
          options: {
            strict: true,
          },
        },
      }),
    }),
  ],
  providers: [MailService],
  exports: [MailService], // Exportáljuk, hogy az OrderService tudja használni
})
export class MailModule {}
