// src/payment/payment.factory.ts
import { BadRequestException } from '@nestjs/common';
import { IPaymentProvider } from './payment.interface';
import { StripeProvider } from './providers/stripe.provider';

export class PaymentFactory {
  // A paraméter most már a Plugin táblából jövő 'identifier' (pl. 'stripe-payment')
  static getProvider(pluginIdentifier: string): IPaymentProvider {
    if (typeof pluginIdentifier !== 'string')
      throw new BadRequestException('Nem támogatott fizetési szolgáltató.');
    switch (pluginIdentifier.toLowerCase()) {
      case 'stripe-payment':
        return new StripeProvider();
      // Később: case 'paypal-payment': return new PayPalProvider();
      default:
        throw new BadRequestException('Nem támogatott fizetési szolgáltató.');
    }
  }
}
