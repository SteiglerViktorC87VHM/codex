import { BadRequestException } from '@nestjs/common';
import { IPaymentProvider, PaymentIntentState } from './payment.interface';
import { StripeProvider } from './providers/stripe.provider';

interface ProviderRegistration {
  create: () => IPaymentProvider;
  validIntent: (id: string) => boolean;
  // Only for authenticated events, after the provider-specific signature check.
  evidence: (raw: unknown) => PaymentIntentState | undefined;
}

export class PaymentFactory {
  static readonly legacy = 'stripe-payment';
  private static readonly registry = new Map<string, ProviderRegistration>([
    [
      PaymentFactory.legacy,
      {
        create: () => new StripeProvider(),
        validIntent: (id) => /^pi_[A-Za-z0-9_]{1,252}$/.test(id),
        // Stripe has an existing raw-event validation path.
        evidence: () => undefined,
      },
    ],
  ]);

  // Trusted startup code only. Neither request data nor plugin configuration
  // can supply a constructor or replace a registered provider.
  static register(key: string, registration: ProviderRegistration) {
    if (!/^[a-z][a-z0-9-]{0,55}-payment$/.test(key) || this.registry.has(key))
      throw new Error('Invalid or duplicate payment provider');
    this.registry.set(key, Object.freeze({ ...registration }));
  }

  static validIntent(key: string, id: unknown): id is string {
    return (
      typeof id === 'string' &&
      id.length > 0 &&
      id.length <= 255 &&
      this.registry.get(key)?.validIntent(id) === true
    );
  }

  static evidence(key: string, raw: unknown) {
    return this.registry.get(key)?.evidence(raw);
  }

  static getProvider(pluginIdentifier: string): IPaymentProvider {
    const registration =
      typeof pluginIdentifier === 'string'
        ? this.registry.get(pluginIdentifier.toLowerCase())
        : undefined;
    if (!registration)
      throw new BadRequestException('Nem támogatott fizetési szolgáltató.');
    return registration.create();
  }
}
