import { UnifiedWebhookEvent } from '../webhook-event/dto/unified-webhook.dto';

export interface PaymentIntentState {
  id: string;
  status: string;
  amount: number;
  amountReceived: number;
  currency: string;
  orderId?: string;
  sessionId?: string;
}

export interface IPaymentProvider {
  createPaymentIntent(
    orderId: string,
    amount: number, 
    currency?: string, 
    config?: any // <--- Itt már a plugin specifikus config objektum érkezik be
  ): Promise<{ clientSecret: string; paymentIntentId: string }>;

  retrievePaymentIntent?(intentId: string): Promise<PaymentIntentState>;
  cancelPaymentIntent?(intentId: string): Promise<PaymentIntentState>;

  mapWebhookEvent(rawPayload: any): UnifiedWebhookEvent | null;
}