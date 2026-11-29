import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import Stripe from 'stripe';

import { PaymentWebhookGuard } from './guards/payment-webhook.guard';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { WebhookEventController } from '../webhook-event/webhook-event.controller';
import { WebhookEventService } from '../webhook-event/webhook-event.service';

describe('HTTP webhook signature verification (mock persistence)', () => {
  let app: INestApplication;
  let errorLog: jest.SpyInstance;

  // Offline, artificial credentials. No Stripe API requests are made.
  const stripe = new Stripe('sk_test_local_signature_only', {
    apiVersion: '2023-10-16' as any,
  });
  const testSecret = 'whsec_local_test_only';
  const webhookService = {
    processPaymentWebhook: jest.fn(),
    processLogisticsWebhook: jest.fn(),
  };
  const event = {
    id: 'evt_local_test',
    type: 'payment_intent.succeeded',
    data: {
      object: {
        id: 'pi_local_test',
        amount: 700000,
        amount_received: 700000,
        currency: 'huf',
        metadata: { order_id: 'order-1', session_id: 'order-1' },
      },
    },
  };
  const payload = JSON.stringify(event);

  const sign = (secret = testSecret, timestamp?: number) =>
    stripe.webhooks.generateTestHeaderString({
      payload,
      secret,
      ...(timestamp === undefined ? {} : { timestamp }),
    });

  const postWebhook = (provider: string, body = payload, signature?: string) => {
    const req = request(app.getHttpServer())
      .post(`/webhook-events/payment/${provider}`)
      .set('Content-Type', 'application/json');
    if (signature !== undefined) req.set('Stripe-Signature', signature);
    return req.send(body);
  };

  beforeAll(async () => {
    errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
    // Reuse real guard methods, without constructing a client with the
    // hardcoded production-source credentials. Only its configuration is replaced.
    const guard: PaymentWebhookGuard = Object.assign(
      Object.create(PaymentWebhookGuard.prototype),
      { stripe, endpointSecret: testSecret },
    );

    const module = await Test.createTestingModule({
      controllers: [WebhookEventController],
      providers: [
        PaymentWebhookGuard,
        JwtAuthGuard,
        RolesGuard,
        { provide: WebhookEventService, useValue: webhookService },
      ],
    })
      .overrideProvider(PaymentWebhookGuard).useValue(guard)
      .overrideGuard(PaymentWebhookGuard).useValue(guard)
      .compile();

    app = module.createNestApplication({ rawBody: true });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    webhookService.processPaymentWebhook.mockResolvedValue({ received: true });
  });

  afterAll(async () => {
    try { if (app) await app.close(); } finally { errorLog?.mockRestore(); }
  });

  it('HTTP-WHK-01: accepts a correctly signed Stripe event', async () => {
    await postWebhook('stripe', payload, sign()).expect(201);
    expect(webhookService.processPaymentWebhook).toHaveBeenCalledTimes(1);
    expect(webhookService.processPaymentWebhook).toHaveBeenCalledWith(
      'stripe', expect.objectContaining(event),
    );
  });

  it('HTTP-WHK-02: rejects a missing signature', async () => {
    await postWebhook('stripe').expect(401);
    expect(webhookService.processPaymentWebhook).not.toHaveBeenCalled();
  });

  it('HTTP-WHK-03: rejects a signature made with another key', async () => {
    await postWebhook('stripe', payload, sign('whsec_different_test_key')).expect(401);
    expect(webhookService.processPaymentWebhook).not.toHaveBeenCalled();
  });

  it('HTTP-WHK-04: rejects a body modified after signing', async () => {
    const modified = JSON.stringify({ ...event, id: 'evt_changed' });
    await postWebhook('stripe', modified, sign()).expect(401);
    expect(webhookService.processPaymentWebhook).not.toHaveBeenCalled();
  });

  it('HTTP-WHK-05: rejects an expired signature timestamp', async () => {
    const oldTimestamp = Math.floor(Date.now() / 1000) - 600;
    await postWebhook('stripe', payload, sign(testSecret, oldTimestamp)).expect(401);
    expect(webhookService.processPaymentWebhook).not.toHaveBeenCalled();
  });

  it('HTTP-WHK-06: rejects an unsupported payment provider', async () => {
    await postWebhook('unknown-provider').expect(401);
    expect(webhookService.processPaymentWebhook).not.toHaveBeenCalled();
  });

  it.each([
    ['HTTP-WHK-07', 'paypal'],
    ['HTTP-WHK-08', 'simplepay'],
  ])('%s: rejects an unverified %s event', async (_, provider) => {
    // Until a provider has a verifier, its endpoint must fail closed.
    await postWebhook(provider).expect(401);
    expect(webhookService.processPaymentWebhook).not.toHaveBeenCalled();
  });
});
