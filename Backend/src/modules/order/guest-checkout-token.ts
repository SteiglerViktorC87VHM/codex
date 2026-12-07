import { createHmac, timingSafeEqual } from 'node:crypto';

const TTL_SECONDS = 30 * 60;
const CONTEXT = 'guest-checkout:v1';

function signature(orderId: string, storeId: string, expires: number): Buffer {
  const secret = process.env.JWT_SECRET;
  if (typeof secret !== 'string' || secret.trim().length < 32) {
    throw new Error('JWT_SECRET must contain at least 32 characters');
  }
  // Elkülönített HMAC-kulcs és célhoz kötött üzenet: nem hozzáférési JWT.
  const key = createHmac('sha256', secret).update(CONTEXT).digest();
  return createHmac('sha256', key)
    .update(JSON.stringify([CONTEXT, orderId, storeId, expires]))
    .digest();
}

export function issueGuestCheckoutToken(
  orderId: string,
  storeId: string,
  createdAt?: Date,
): string {
  if (!orderId || !storeId) throw new Error('Missing guest checkout context');
  const issued =
    createdAt === undefined ? Date.now() : new Date(createdAt).getTime();
  if (!Number.isFinite(issued))
    throw new Error('Invalid guest checkout creation time');
  const expires = Math.floor(Math.min(issued, Date.now()) / 1000) + TTL_SECONDS;
  return `${expires}.${signature(orderId, storeId, expires).toString('hex')}`;
}

export function verifyGuestCheckoutToken(
  token: unknown,
  orderId: string,
  storeId: string,
): boolean {
  if (typeof token !== 'string' || !orderId || !storeId || token.length > 96)
    return false;
  const match = /^(\d{1,12})\.([a-f0-9]{64})$/.exec(token);
  if (!match) return false;
  const expires = Number(match[1]);
  const now = Math.floor(Date.now() / 1000);
  if (
    !Number.isSafeInteger(expires) ||
    expires <= now ||
    expires > now + TTL_SECONDS
  )
    return false;
  return timingSafeEqual(
    Buffer.from(match[2], 'hex'),
    signature(orderId, storeId, expires),
  );
}
