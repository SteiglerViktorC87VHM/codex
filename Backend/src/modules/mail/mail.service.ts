import type { Order } from '../order/entities/order.entity';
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

  async sendExternalVerification(email: string, code: string) {
    await this.mailerService.sendMail({
      to: email,
      subject: 'E-mail-cím megerősítése',
      text: `A böngészőben megkezdett regisztráció megerősítő kódja: ${code}. A kód tíz percig használható.`,
    });
  }

  async sendStoreContact(
    recipient: string,
    storeName: string,
    input: { name: string; email: string; message: string },
  ) {
    await this.mailerService.sendMail({
      to: recipient,
      replyTo: input.email,
      subject: 'Üzenet a webáruház kapcsolatfelvételi űrlapjáról',
      text: `${storeName}\n\nFeladó: ${input.name} (${input.email})\n\n${input.message}`,
    });
  }

  async sendOrderConfirmation(
    email: string,
    customerName: string,
    order: Order,
  ) {
    try {
      await this.mailerService.sendMail({
        to: email,
        subject: `Rendelés visszaigazolása - ${order.id}`,
        template: './order-confirmation',
        context: {
          customerName,
          trackingNumber: order.id,
          totalPrice: order.total,
          items: order.items.map((item) => ({
            name: item.product_name,
            quantity: item.quantity,
            price: item.unit_price,
          })),
        },
      });
    } catch {
      console.error('A rendelés visszaigazoló e-mail küldése sikertelen.');
    }
  }
}
