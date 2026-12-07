// src/modules/webhook-event/dto/unified-webhook.dto.ts

export type UnifiedPaymentStatus =
  | 'SUCCEEDED'
  | 'FAILED'
  | 'PENDING'
  | 'CANCELLED';
export type PaymentProvider = 'STRIPE' | 'PAYPAL' | 'SIMPLEPAY' | 'UNKNOWN';

export class UnifiedWebhookEvent {
  provider?: PaymentProvider;
  orderId?: string;
  sessionId?: string; // A készletzároláshoz
  status?: UnifiedPaymentStatus;
  rawPayload: unknown; // Eredeti adat megőrzése logoláshoz
}
