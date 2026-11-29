import { Injectable } from '@nestjs/common';
import { MailerService } from '@nestjs-modules/mailer';

@Injectable()
export class MailService {
  constructor(private mailerService: MailerService) {}

  async sendPasswordReset(email: string, url: string) {
    await this.mailerService.sendMail({
      to: email,
      subject: 'Jelszó visszaállítása',
      text: `A jelszavad módosításához nyisd meg ezt a 30 percig érvényes hivatkozást: ${url}`,
    });
  }

  async sendOrderConfirmation(email: string, customerName: string, orderData: any) {
    try {
      await this.mailerService.sendMail({
        to: email,
        subject: `Rendelés visszaigazolása - ${orderData.trackingNumber}`,
        template: './order-confirmation', // Kiterjesztés nélkül, a 'templates' mappából
        context: { 
          // Ezeket az adatokat kapja meg a HTML sablon
          customerName: customerName,
          trackingNumber: orderData.trackingNumber,
          totalPrice: orderData.totalPrice,
          items: orderData.items, 
        },
      });
      console.log(`✅ Visszaigazoló e-mail elküldve: ${email}`);
    } catch (error) {
      console.error('❌ Hiba az e-mail küldésekor:', error);
    }
  }
}