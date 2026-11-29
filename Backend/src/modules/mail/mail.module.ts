import { Module, Global } from '@nestjs/common';
import { MailerModule } from '@nestjs-modules/mailer';
import { HandlebarsAdapter } from '@nestjs-modules/mailer/dist/adapters/handlebars.adapter';
import { MailService } from './mail.service';
import { join } from 'path';

@Global()
@Module({
  imports: [
    MailerModule.forRoot({
      // Ezt később a .env fájlból érdemes behúzni!
      transport: {
        host: 'sandbox.smtp.mailtrap.io', // vagy smtp.gmail.com
        port: 2525,
        auth: {
          user: 'TESZT_USER_IDE',
          pass: 'TESZT_PASS_IDE',
        },
      },
      defaults: {
        from: '"Modular Platform" <noreply@modular.hu>',
      },
      template: {
        dir: join(__dirname, 'templates'), // Ide kerülnek a HTML sablonok
        adapter: new HandlebarsAdapter(),
        options: {
          strict: true,
        },
      },
    }),
  ],
  providers: [MailService],
  exports: [MailService], // Exportáljuk, hogy az OrderService tudja használni
})
export class MailModule {}