import Stripe from 'stripe';
import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import { IPaymentProvider, PaymentIntentState } from '../payment.interface';
import { UnifiedWebhookEvent } from '../../webhook-event/dto/unified-webhook.dto';

type StripePaymentIntent = Awaited<
  ReturnType<Stripe.Stripe['paymentIntents']['retrieve']>
>;

const INTENT_ID = /^pi_[A-Za-z0-9_]{1,252}$/;
const ACCOUNT_ID = /^acct_[A-Za-z0-9]{1,250}$/;
const STATUSES = new Set([
  'requires_payment_method',
  'requires_confirmation',
  'requires_action',
  'processing',
  'requires_capture',
  'canceled',
  'succeeded',
]);

function validIntentId(value: unknown): value is string {
  return typeof value === 'string' && INTENT_ID.test(value);
}

// A platform kizárólag destination charge típusú bolti fizetést indít.
// A hiányzó vagy hibás célfiók soha nem jelent platformfiókos fallbacket.
export function requireStripeDestination(config: unknown): string {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new BadRequestException('A Stripe célfiók nincs beállítva.');
  }
  const descriptor = Object.getOwnPropertyDescriptor(
    config,
    'destinationAccountId',
  );
  const destination: unknown =
    descriptor && 'value' in descriptor ? descriptor.value : undefined;
  if (typeof destination !== 'string' || !ACCOUNT_ID.test(destination)) {
    throw new BadRequestException(
      'A Stripe célfiók nincs beállítva vagy érvénytelen.',
    );
  }
  return destination;
}

function stripeRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function readStripeEventObject(
  payload: unknown,
): Record<string, unknown> | undefined {
  return stripeRecord(stripeRecord(stripeRecord(payload)?.data)?.object);
}

export class StripeProvider implements IPaymentProvider {
  private stripe: Stripe.Stripe;

  constructor() {
    const secretKey = process.env.STRIPE_SECRET_KEY;
    if (!secretKey?.trim() || secretKey !== secretKey.trim()) {
      throw new ServiceUnavailableException(
        'A fizetési szolgáltató nincs megfelelően beállítva.',
      );
    }
    this.stripe = new Stripe(secretKey, {
      apiVersion: '2023-10-16' as any,
      timeout: 15000,
      maxNetworkRetries: 0,
    });
  }

  async createPaymentIntent(
    orderId: string,
    amount: number,
    currency: string = 'huf',
    config?: unknown,
  ): Promise<{ clientSecret: string; paymentIntentId: string }> {
    if (typeof orderId !== 'string' || !isUUID(orderId)) {
      throw new BadRequestException('Érvénytelen rendelési azonosító.');
    }
    if (
      currency !== 'huf' ||
      !Number.isSafeInteger(amount) ||
      amount <= 0 ||
      !Number.isSafeInteger(amount * 100)
    ) {
      throw new BadRequestException(
        'Érvénytelen fizetési összeg vagy pénznem.',
      );
    }
    const finalAmount = amount * 100;
    const destination = requireStripeDestination(config);
    let intent: StripePaymentIntent;
    try {
      intent = await this.stripe.paymentIntents.create(
        {
          amount: finalAmount,
          currency,
          payment_method_types: ['card'],
          metadata: { order_id: orderId, session_id: orderId },
          transfer_data: { destination },
        },
        { idempotencyKey: `order-payment:v1:${orderId}` },
      );
    } catch {
      // A hiba bizonytalan külső eredményt is jelenthet. A hívó megtartja a
      // foglalást; az újrapróbálás ugyanazt az idempotenciakulcsot használja.
      throw new ServiceUnavailableException(
        'A fizetés indításának eredménye nem igazolható.',
      );
    }
    const state = this.toPaymentState(intent);
    const actualDestination: unknown = intent.transfer_data?.destination;
    const actualId =
      typeof actualDestination === 'string'
        ? actualDestination
        : actualDestination &&
            typeof actualDestination === 'object' &&
            'id' in actualDestination
          ? actualDestination.id
          : undefined;
    const secret = intent.client_secret;
    const prefix = `${state.id}_secret_`;
    if (
      state.amount !== finalAmount ||
      state.currency !== currency ||
      state.orderId !== orderId ||
      state.sessionId !== orderId ||
      actualId !== destination ||
      typeof secret !== 'string' ||
      !secret.startsWith(prefix) ||
      !/^[A-Za-z0-9_]+$/.test(secret.slice(prefix.length))
    ) {
      throw new ServiceUnavailableException(
        'A fizetési szolgáltató válasza nem igazolható.',
      );
    }
    return { clientSecret: secret, paymentIntentId: state.id };
  }

  private toPaymentState(intent: StripePaymentIntent): PaymentIntentState {
    if (
      !intent ||
      intent.object !== 'payment_intent' ||
      !validIntentId(intent.id) ||
      !STATUSES.has(intent.status) ||
      !Number.isSafeInteger(intent.amount) ||
      intent.amount <= 0 ||
      !Number.isSafeInteger(intent.amount_received) ||
      intent.amount_received < 0 ||
      intent.amount_received > intent.amount ||
      typeof intent.currency !== 'string' ||
      !/^[a-z]{3}$/.test(intent.currency)
    ) {
      throw new ServiceUnavailableException(
        'A fizetési szolgáltató válasza nem igazolható.',
      );
    }
    return {
      id: intent.id,
      status: intent.status,
      amount: intent.amount,
      amountReceived: intent.amount_received,
      currency: intent.currency,
      orderId: intent.metadata?.order_id,
      sessionId: intent.metadata?.session_id,
    };
  }

  // Egyeztetéskor a korábban mentett PaymentIntent azonosítója szükséges,
  // nem a pillanatnyi pluginkonfiguráció: régi fizetések is lezárhatók.
  private async readOrCancel(
    intentId: string,
    cancel: boolean,
  ): Promise<PaymentIntentState> {
    if (!validIntentId(intentId))
      throw new BadRequestException('Érvénytelen fizetési azonosító.');
    let intent: StripePaymentIntent;
    try {
      intent = cancel
        ? await this.stripe.paymentIntents.cancel(
            intentId,
            {},
            { idempotencyKey: `order-cancel:v1:${intentId}` },
          )
        : await this.stripe.paymentIntents.retrieve(intentId);
    } catch {
      throw new ServiceUnavailableException(
        'A fizetés állapota nem igazolható.',
      );
    }
    const state = this.toPaymentState(intent);
    if (state.id !== intentId)
      throw new ServiceUnavailableException(
        'A fizetési szolgáltató válasza nem igazolható.',
      );
    return state;
  }

  async retrievePaymentIntent(intentId: string): Promise<PaymentIntentState> {
    return this.readOrCancel(intentId, false);
  }

  async cancelPaymentIntent(intentId: string): Promise<PaymentIntentState> {
    return this.readOrCancel(intentId, true);
  }

  mapWebhookEvent(rawPayload: unknown): UnifiedWebhookEvent | null {
    const eventType = stripeRecord(rawPayload)?.type;
    const intent = readStripeEventObject(rawPayload);
    if (
      typeof eventType !== 'string' ||
      !eventType ||
      intent?.object !== 'payment_intent'
    )
      return null;
    const metadata = stripeRecord(intent.metadata);
    let status: UnifiedWebhookEvent['status'] = 'PENDING';
    if (eventType === 'payment_intent.succeeded') status = 'SUCCEEDED';
    else if (eventType === 'payment_intent.payment_failed') status = 'FAILED';
    else if (eventType === 'payment_intent.canceled') status = 'CANCELLED';
    return {
      provider: 'STRIPE',
      orderId:
        typeof metadata?.order_id === 'string' ? metadata.order_id : undefined,
      sessionId:
        typeof metadata?.session_id === 'string'
          ? metadata.session_id
          : undefined,
      status,
      rawPayload,
    };
  }
}
