import { CanActivate, ExecutionContext, Injectable, BadRequestException, UnauthorizedException, RawBodyRequest } from '@nestjs/common';
import { Request } from 'express';
import Stripe from 'stripe';

@Injectable()
export class PaymentWebhookGuard implements CanActivate {
  // --- STRIPE KONFIGURÁCIÓ ---
  private stripe = new Stripe('sk_test_51TSML0R3uPrenGxa597oBq6CU2ljqFarv8sQU6T22EqiN3XXPnVTffaH3H9FmCyrPmTmShbPLeVEiLMnbDRx0UzG008mu5PVgO', {
    apiVersion: '2023-10-16' as any,
  });
  private endpointSecret = 'whsec_IDE_JON_A_TE_WEBHOOK_TITKOS_KULCSOD';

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
          throw new BadRequestException(`Nincs biztonsági protokoll ehhez a szolgáltatóhoz: ${provider}`);
      }
    } catch (error: any) {
      console.error(`❌ [WEBHOOK GUARD] Hamisított vagy érvénytelen hívás (${provider}):`, error.message);
      throw new UnauthorizedException(`Érvénytelen webhook aláírás! Hozzáférés megtagadva.`);
    }
  }

  // --- 1. STRIPE BIZTONSÁGI ELLENŐRZÉS (A te tökéletes kódod!) ---
  private verifyStripeSignature(req: RawBodyRequest<Request>): boolean {
    const signature = req.headers['stripe-signature'];

    if (!signature) {
      throw new Error('Hiányzó Stripe aláírás a fejlécben!');
    }

    // Itt történik a kriptográfiai hitelesítés a nyers (raw) body alapján
    const event = this.stripe.webhooks.constructEvent(
      req.rawBody as Buffer, 
      signature as string,
      this.endpointSecret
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