import {
  CanActivate,
  ExecutionContext,
  Injectable,
  BadRequestException,
  UnauthorizedException,
  RawBodyRequest,
} from '@nestjs/common';
import { Request } from 'express';
import Stripe from 'stripe';

@Injectable()
export class PaymentWebhookGuard implements CanActivate {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    // 1. Kinyerjük a Requestet és az URL-ben lévő paramétert (pl. 'stripe')
    const req = context.switchToHttp().getRequest<RawBodyRequest<Request>>();
    const provider = req.params.provider;

    if (!provider) {
      throw new BadRequestException('Hiányzó fizetési szolgáltató az URL-ben!');
    }

    try {
      // 2. Dinamikusan a megfelelő biztonsági ellenőrzést hívjuk meg
      switch (String(provider).toLowerCase()) {
        case 'stripe':
          return this.verifyStripeSignature(req);
        case 'paypal':
          return this.verifyPaypalSignature(req);
        case 'simplepay':
          return this.verifySimplepaySignature(req);
        default:
          throw new BadRequestException(
            `Nincs biztonsági protokoll ehhez a szolgáltatóhoz: ${provider}`,
          );
      }
    } catch {
      // Signature errors may contain the request payload and signature header.
      console.warn('A fizetési webhook hitelesítése sikertelen.');
      throw new UnauthorizedException(
        `Érvénytelen webhook aláírás! Hozzáférés megtagadva.`,
      );
    }
  }

  // --- 1. STRIPE BIZTONSÁGI ELLENŐRZÉS (A te tökéletes kódod!) ---
  private verifyStripeSignature(req: RawBodyRequest<Request>): boolean {
    const signature = req.headers['stripe-signature'];

    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (
      typeof signature !== 'string' ||
      !signature ||
      !secret ||
      !Buffer.isBuffer(req.rawBody)
    ) {
      throw new Error('Hiányzó Stripe aláírás a fejlécben!');
    }

    // Itt történik a kriptográfiai hitelesítés a nyers (raw) body alapján
    const event = Stripe.webhooks.constructEvent(
      req.rawBody,
      signature,
      secret,
    );

    // Ha a hívás sikeres, kicseréljük a body-t az ellenőrzött adatra, amit a Service majd használ
    req.body = event;
    return true;
  }

  // --- 2. PAYPAL BIZTONSÁGI ELLENŐRZÉS (Jövőbeli hely) ---
  private verifyPaypalSignature(req: RawBodyRequest<Request>): boolean {
    throw new UnauthorizedException(
      'A PayPal webhook hitelesítése még nem támogatott!',
    );
  }

  private verifySimplepaySignature(req: RawBodyRequest<Request>): boolean {
    throw new UnauthorizedException(
      'A SimplePay webhook hitelesítése még nem támogatott!',
    );
  }
}
