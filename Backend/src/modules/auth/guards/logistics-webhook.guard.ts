import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';

// Custom platform-to-platform logistics callback, not a native EasyPost signature.
@Injectable()
export class LogisticsWebhookGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const deny = () => {
      throw new UnauthorizedException(
        'Érvénytelen logisztikai webhook hitelesítés!',
      );
    };
    const storeId = req.headers['x-logistics-store-id'];
    const timestamp = req.headers['x-logistics-timestamp'];
    const signature = req.headers['x-logistics-signature'];
    if (
      typeof storeId !== 'string' ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(storeId) ||
      typeof timestamp !== 'string' ||
      !/^\d{10}$/.test(timestamp) ||
      typeof signature !== 'string' ||
      !/^[0-9a-f]{64}$/.test(signature) ||
      !Buffer.isBuffer(req.rawBody) ||
      !req.rawBody.length ||
      Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 300
    )
      return deny();
    let keys: Record<string, unknown>;
    try {
      keys = JSON.parse(process.env.LOGISTICS_WEBHOOK_SECRETS ?? '{}');
    } catch {
      return deny();
    }
    if (
      !keys ||
      typeof keys !== 'object' ||
      Array.isArray(keys) ||
      !Object.prototype.hasOwnProperty.call(keys, storeId)
    )
      return deny();
    const key = keys[storeId];
    if (
      typeof key !== 'string' ||
      !/^[0-9a-f]{64}$/.test(key) ||
      Object.values(keys).filter((value) => value === key).length !== 1
    )
      return deny();
    const expected = createHmac('sha256', Buffer.from(key, 'hex'))
      .update(`logistics:v1\n${storeId}\n${timestamp}\n`)
      .update(req.rawBody)
      .digest();
    if (!timingSafeEqual(expected, Buffer.from(signature, 'hex')))
      return deny();
    req.verifiedLogisticsStoreId = storeId;
    return true;
  }
}
