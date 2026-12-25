import {
  EasyPostProvider,
  TrackerRejected,
} from './providers/easypost.provider';
import { shipmentInput } from './shipping.interface';
import { StripeController } from '../payment/stripe.controller';
import type Stripe from 'stripe';
const input = { trackingCode: 'EZ1000000001', carrier: 'USPS' };
const key = 'local_test_only';
const adapter = new EasyPostProvider();
const valid = {
  id: 'trk_1234567',
  carrier: 'usps',
  tracking_code: input.trackingCode,
};
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});
it.each([
  {},
  null,
  { ...input, carrier: 'a?b' },
  { ...input, trackerId: '../secrets' },
  { ...input, storeId: 'wrong' },
  { ...input, trackingCode: 'x@y.com' },
])('rejects invalid tracking input %j', (body) => {
  expect(() => shipmentInput(body)).toThrow();
});
it('POST only shares the parcel identifiers and GET only restores an exact match', async () => {
  const stub = jest
    .spyOn(global, 'fetch')
    .mockImplementation(async () => Response.json(valid));
  await expect(adapter.register(key, input)).resolves.toBe(valid.id);
  expect(stub).toHaveBeenNthCalledWith(
    1,
    'https://api.easypost.com/v2/trackers',
    expect.objectContaining({
      method: 'POST',
      redirect: 'error',
      body: JSON.stringify({
        tracker: { tracking_code: input.trackingCode, carrier: input.carrier },
      }),
      headers: expect.objectContaining({
        Authorization: 'Basic ' + Buffer.from(key + ':').toString('base64'),
      }),
    }),
  );
  await expect(
    adapter.register(key, { ...input, trackerId: valid.id }),
  ).resolves.toBe(valid.id);
  expect(stub).toHaveBeenNthCalledWith(
    2,
    'https://api.easypost.com/v2/trackers/' + valid.id,
    expect.objectContaining({ redirect: 'error' }),
  );
  expect(stub.mock.calls[1][1]?.body).toBeUndefined();
});
it.each([
  { id: 'trk_7654321' },
  { carrier: 'DHL' },
  { tracking_code: 'OTHER' },
  { id: null },
])('rejects mismatched evidence %j', async (patch) => {
  jest
    .spyOn(global, 'fetch')
    .mockResolvedValue(Response.json({ ...valid, ...patch }));
  await expect(
    adapter.register(key, { ...input, trackerId: valid.id }),
  ).rejects.toMatchObject({ status: 503 });
});
it.each([400, 401, 403, 422])(
  'classifies a definitive POST rejection %i',
  async (status) => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(Response.json({ private: key }, { status }));
    await expect(adapter.register(key, input)).rejects.toBeInstanceOf(
      TrackerRejected,
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  },
);
it.each([429, 500, 502, 504])(
  'does not retry or expose provider response %i',
  async (status) => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(Response.json({ private: key }, { status }));
    await expect(adapter.register(key, input)).rejects.toMatchObject({
      status: 503,
      message: 'A szállítási kapcsolat nem igazolható.',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  },
);
it('aborts a stalled registration after five seconds', async () => {
  jest.useFakeTimers();
  jest
    .spyOn(global, 'fetch')
    .mockImplementation(
      (_url, opts) =>
        new Promise((_r, reject) =>
          opts?.signal?.addEventListener('abort', () => reject(new Error(key))),
        ),
    );
  const check = expect(adapter.register(key, input)).rejects.toMatchObject({
    status: 503,
  });
  await jest.advanceTimersByTimeAsync(5000);
  await check;
  expect(fetch).toHaveBeenCalledTimes(1);
});
it('limits Stripe Connect SDK requests like payments', () => {
  const old = process.env.STRIPE_SECRET_KEY;
  try {
    process.env.STRIPE_SECRET_KEY = 'sk_test_synthetic';
    const controller = new StripeController(
      {} as never,
      {} as never,
      {} as never,
    );
    const client = (controller as unknown as { stripe: Stripe }).stripe;
    expect(client.getApiField('timeout')).toBe(15000);
    expect(client.getMaxNetworkRetries()).toBe(0);
  } finally {
    if (old === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = old;
  }
});
