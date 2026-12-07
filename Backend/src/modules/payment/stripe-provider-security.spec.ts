import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import Stripe from 'stripe';
import { StripeProvider } from './providers/stripe.provider';
import { PaymentFactory } from './payment.factory';

// Neither the actual SDK nor a real network request is used by this suite.
jest.mock('stripe', () => ({ __esModule: true, default: jest.fn() }));

describe('Stripe provider safety (real adapter and factory; mock Stripe SDK)', () => {
  const orderId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const intentId = 'pi_Test123';
  const destination = 'acct_Test123';
  const secret = `${intentId}_secret_fixture123`;
  const originalKey = process.env.STRIPE_SECRET_KEY;
  const create = jest.fn();
  const retrieve = jest.fn();
  const cancel = jest.fn();
  let provider: StripeProvider;
  const valid = () => ({
    object: 'payment_intent',
    id: intentId,
    status: 'requires_payment_method',
    amount: 123400,
    amount_received: 0,
    currency: 'huf',
    metadata: { order_id: orderId, session_id: orderId },
    transfer_data: { destination },
    client_secret: secret,
  });
  const run = (config: any = { destinationAccountId: destination }) =>
    provider.createPaymentIntent(orderId, 1234, 'huf', config);
  beforeEach(() => {
    jest.resetAllMocks();
    process.env.STRIPE_SECRET_KEY = 'sk_test_unit_fixture_not_a_real_key';
    (Stripe as any).mockImplementation(() => ({
      paymentIntents: { create, retrieve, cancel },
    }));
    create.mockResolvedValue(valid());
    retrieve.mockResolvedValue(valid());
    cancel.mockResolvedValue({ ...valid(), status: 'canceled' });
    provider = new StripeProvider();
  });
  afterAll(() => {
    if (originalKey === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = originalKey;
  });
  it.each([
    { label: 'undefined', value: undefined },
    { label: 'null', value: null },
    { label: 'empty object', value: {} },
    { label: 'array', value: [] },
    { label: 'string', value: destination },
    { label: 'empty id', value: { destinationAccountId: '' } },
    { label: 'null id', value: { destinationAccountId: null } },
    { label: 'numeric id', value: { destinationAccountId: 1 } },
    { label: 'wrong prefix', value: { destinationAccountId: 'pi_Test123' } },
    { label: 'whitespace', value: { destinationAccountId: ' acct_Test123' } },
    {
      label: 'oversized id',
      value: { destinationAccountId: 'acct_' + 'a'.repeat(251) },
    },
    {
      label: 'inherited id',
      value: Object.create({ destinationAccountId: destination }),
    },
  ])(
    'SP-01 rejects invalid destination $label before provider call',
    async ({ value }) => {
      await expect(
        provider.createPaymentIntent(orderId, 1234, 'huf', value),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(create).not.toHaveBeenCalled();
    },
  );
  it('SP-02 does not evaluate an accessor in config', async () => {
    const getter = jest.fn(() => destination);
    const config = Object.defineProperty({}, 'destinationAccountId', {
      get: getter,
    });
    await expect(run(config)).rejects.toBeInstanceOf(BadRequestException);
    expect(getter).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });
  it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER, '1234', null])(
    'SP-03 invalid amount %p rejected before call',
    async (amount) => {
      await expect(
        provider.createPaymentIntent(orderId, amount as any, 'huf', {
          destinationAccountId: destination,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(create).not.toHaveBeenCalled();
    },
  );
  it.each(['usd', 'HUF', '', null])(
    'SP-04 invalid currency %p rejected',
    async (currency) => {
      await expect(
        provider.createPaymentIntent(orderId, 1234, currency as any, {
          destinationAccountId: destination,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(create).not.toHaveBeenCalled();
    },
  );
  it.each(['', 'invalid', null])(
    'SP-05 invalid order id %p rejected',
    async (id) => {
      await expect(
        provider.createPaymentIntent(id as any, 1234, 'huf', {
          destinationAccountId: destination,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(create).not.toHaveBeenCalled();
    },
  );
  it('SP-06 valid destination charge uses exact cents, metadata and stable key', async () => {
    expect(await run()).toEqual({
      clientSecret: secret,
      paymentIntentId: intentId,
    });
    expect(create).toHaveBeenCalledWith(
      {
        amount: 123400,
        currency: 'huf',
        payment_method_types: ['card'],
        metadata: { order_id: orderId, session_id: orderId },
        transfer_data: { destination },
      },
      { idempotencyKey: `order-payment:v1:${orderId}` },
    );
    await run();
    expect(create.mock.calls[0]).toEqual(create.mock.calls[1]);
  });
  it('SP-07 config cannot override amount, metadata or currency', async () => {
    await run({
      destinationAccountId: destination,
      amount: 1,
      currency: 'usd',
      metadata: { order_id: 'other' },
      transfer_data: { destination: 'acct_Other' },
    });
    expect(create).toHaveBeenCalledWith(
      {
        amount: 123400,
        currency: 'huf',
        payment_method_types: ['card'],
        metadata: { order_id: orderId, session_id: orderId },
        transfer_data: { destination },
      },
      { idempotencyKey: `order-payment:v1:${orderId}` },
    );
  });
  it.each([
    { label: 'wrong object', patch: { object: 'charge' } },
    { label: 'bad id', patch: { id: 'bad' } },
    { label: 'wrong amount', patch: { amount: 123401 } },
    { label: 'wrong currency', patch: { currency: 'usd' } },
    {
      label: 'wrong order',
      patch: { metadata: { order_id: 'other', session_id: orderId } },
    },
    {
      label: 'wrong session',
      patch: { metadata: { order_id: orderId, session_id: 'other' } },
    },
    { label: 'missing metadata', patch: { metadata: null } },
    { label: 'missing destination', patch: { transfer_data: null } },
    {
      label: 'wrong destination',
      patch: { transfer_data: { destination: 'acct_Other' } },
    },
    { label: 'missing client secret', patch: { client_secret: null } },
    {
      label: 'unrelated client secret',
      patch: { client_secret: 'pi_Other_secret_fixture' },
    },
    {
      label: 'empty secret suffix',
      patch: { client_secret: `${intentId}_secret_` },
    },
    { label: 'secret whitespace', patch: { client_secret: `${secret} ` } },
    { label: 'unknown status', patch: { status: 'unexpected' } },
    { label: 'negative received', patch: { amount_received: -1 } },
    { label: 'excess received', patch: { amount_received: 123401 } },
    { label: 'noninteger received', patch: { amount_received: 1.5 } },
  ])('SP-08 refuses unverified response $label', async ({ patch }) => {
    create.mockResolvedValue({ ...valid(), ...patch });
    await expect(run()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
  it('SP-09 null response is a sanitized 503', async () => {
    create.mockResolvedValue(null);
    await expect(run()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
  it('SP-10 expanded destination response is supported', async () => {
    create.mockResolvedValue({
      ...valid(),
      transfer_data: { destination: { id: destination, object: 'account' } },
    });
    expect(await run()).toEqual({
      clientSecret: secret,
      paymentIntentId: intentId,
    });
  });
  it('SP-11 an idempotent replay of a succeeded intent remains readable', async () => {
    create.mockResolvedValue({
      ...valid(),
      status: 'succeeded',
      amount_received: 123400,
    });
    expect(await run()).toEqual({
      clientSecret: secret,
      paymentIntentId: intentId,
    });
  });
  it('SP-12 remote failure is sanitized without changing retry key', async () => {
    create.mockRejectedValue(new Error('private provider payload'));
    await expect(run()).rejects.toBeInstanceOf(ServiceUnavailableException);
    create.mockResolvedValue(valid());
    await run();
    expect(create.mock.calls[0]).toEqual(create.mock.calls[1]);
  });
  it('SP-13 SDK uses bounded timeout and explicit retry policy', () => {
    expect(Stripe).toHaveBeenCalledWith('sk_test_unit_fixture_not_a_real_key', {
      apiVersion: '2023-10-16',
      timeout: 15000,
      maxNetworkRetries: 0,
    });
  });
  it.each(['', 'acct_Test123', null])(
    'SP-14 retrieve and cancel reject malformed intent id %p before remote call',
    async (id) => {
      await expect(
        provider.retrievePaymentIntent(id as any),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        provider.cancelPaymentIntent(id as any),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(retrieve).not.toHaveBeenCalled();
      expect(cancel).not.toHaveBeenCalled();
    },
  );
  it.each([
    { id: 'pi_Other' },
    { object: 'charge' },
    { status: 'bad' },
    { amount: 1.5 },
    { amount_received: -1 },
    { amount_received: 123401 },
    { currency: null },
  ])('SP-15 malformed read/cancel response %p rejected', async (patch) => {
    retrieve.mockResolvedValue({ ...valid(), ...patch });
    cancel.mockResolvedValue({ ...valid(), ...patch });
    await expect(
      provider.retrievePaymentIntent(intentId),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(provider.cancelPaymentIntent(intentId)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
  it('SP-16 existing legacy intent can be retrieved and canceled without current destination', async () => {
    retrieve.mockResolvedValue({
      ...valid(),
      transfer_data: null,
      client_secret: null,
    });
    cancel.mockResolvedValue({
      ...valid(),
      transfer_data: null,
      client_secret: null,
      status: 'canceled',
    });
    expect(await provider.retrievePaymentIntent(intentId)).toEqual({
      id: intentId,
      status: 'requires_payment_method',
      amount: 123400,
      amountReceived: 0,
      currency: 'huf',
      orderId,
      sessionId: orderId,
    });
    expect(await provider.cancelPaymentIntent(intentId)).toEqual({
      id: intentId,
      status: 'canceled',
      amount: 123400,
      amountReceived: 0,
      currency: 'huf',
      orderId,
      sessionId: orderId,
    });
    expect(cancel).toHaveBeenCalledWith(
      intentId,
      {},
      { idempotencyKey: `order-cancel:v1:${intentId}` },
    );
  });
  it('SP-17 remote read/cancel errors are sanitized', async () => {
    retrieve.mockRejectedValue(new Error('private retrieve'));
    cancel.mockRejectedValue(new Error('private cancel'));
    await expect(
      provider.retrievePaymentIntent(intentId),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(provider.cancelPaymentIntent(intentId)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
  it.each(['stripe-payment', 'STRIPE-payment'])(
    'SP-18 factory preserves supported routing %p',
    (identifier) => {
      expect(PaymentFactory.getProvider(identifier)).toBeInstanceOf(
        StripeProvider,
      );
    },
  );
  it.each([
    { identifier: 'paypal-payment' },
    { identifier: 'unrecognized' },
    { identifier: null },
    { identifier: [] },
  ])('SP-19 unsupported factory route %p rejected', ({ identifier }) => {
    expect(() => PaymentFactory.getProvider(identifier as any)).toThrow(
      BadRequestException,
    );
  });
  it.each(['', ' ', ' sk_test_fixture '])(
    'SP-20 malformed SDK secret %p rejected before SDK construction',
    (key) => {
      process.env.STRIPE_SECRET_KEY = key;
      expect(() => new StripeProvider()).toThrow(ServiceUnavailableException);
      expect(Stripe).toHaveBeenCalledTimes(1);
    },
  );
  it('does not expose malformed metadata as order or reservation identifiers', () => {
    const raw = {
      type: 'payment_intent.succeeded',
      data: {
        object: {
          object: 'payment_intent',
          metadata: { order_id: 23, session_id: ['fixture'] },
        },
      },
    };
    expect(provider.mapWebhookEvent(raw)).toMatchObject({
      provider: 'STRIPE',
      status: 'SUCCEEDED',
      orderId: undefined,
      sessionId: undefined,
    });
    expect(provider.mapWebhookEvent(null)).toBeNull();
  });
  it('SP-21 webhook event mapping remains compatible', () => {
    const raw = {
      type: 'payment_intent.succeeded',
      data: { object: { ...valid(), status: 'succeeded' } },
    };
    expect(provider.mapWebhookEvent(raw)).toEqual({
      provider: 'STRIPE',
      orderId,
      sessionId: orderId,
      status: 'SUCCEEDED',
      rawPayload: raw,
    });
    expect(
      provider.mapWebhookEvent({
        type: 'other',
        data: { object: { object: 'charge' } },
      }),
    ).toBeNull();
  });
});
