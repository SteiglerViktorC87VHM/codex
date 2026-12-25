import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { IShippingProvider, Shipment } from '../shipping.interface';
export class TrackerRejected extends BadRequestException {
  constructor() {
    super('A szolgáltató elutasította a nyomkövetés regisztrációját.');
  }
}
export function shippingKey(key: unknown) {
  if (typeof key !== 'string' || !/^[a-zA-Z0-9_-]{10,256}$/.test(key))
    throw new BadRequestException('Hiányzó vagy hibás szállítási kulcs.');
  return key;
}
export class EasyPostProvider implements IShippingProvider {
  private async request(
    key: unknown,
    path: string,
    body?: string,
  ): Promise<Record<string, unknown>> {
    const authorization =
      'Basic ' + Buffer.from(shippingKey(key) + ':').toString('base64');
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 5000);
    try {
      const result = await fetch(
        'https://api.easypost.com/v2/trackers' + path,
        {
          headers: {
            Authorization: authorization,
            ...(body ? { 'Content-Type': 'application/json' } : {}),
          },
          ...(body ? { method: 'POST', body } : {}),
          redirect: 'error',
          signal: abort.signal,
        },
      );
      if (!result.ok) {
        await result.body?.cancel();
        if (body && [400, 401, 403, 422].includes(result.status))
          throw new TrackerRejected();
        throw new Error();
      }
      const value: unknown = await result.json();
      if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new Error();
      return value as Record<string, unknown>;
    } catch (e) {
      if (e instanceof TrackerRejected) throw e;
      throw new ServiceUnavailableException(
        'A szállítási kapcsolat nem igazolható.',
      );
    } finally {
      clearTimeout(timer);
    }
  }
  async verifyConfiguration(key: unknown) {
    const result = await this.request(key, '?page_size=1');
    if (!Array.isArray(result.trackers))
      throw new ServiceUnavailableException(
        'A szállítási kapcsolat nem igazolható.',
      );
  }
  async register(key: unknown, { trackingCode, carrier, trackerId }: Shipment) {
    const result = trackerId
      ? await this.request(key, '/' + encodeURIComponent(trackerId))
      : await this.request(
          key,
          '',
          JSON.stringify({ tracker: { tracking_code: trackingCode, carrier } }),
        );
    if (
      typeof result.id !== 'string' ||
      !/^trk_[a-zA-Z0-9]{6,80}$/.test(result.id) ||
      (trackerId && trackerId !== result.id) ||
      result.tracking_code !== trackingCode ||
      typeof result.carrier !== 'string' ||
      result.carrier.toLowerCase() !== carrier.toLowerCase()
    )
      throw new ServiceUnavailableException(
        'A szállítási azonosító nem igazolható.',
      );
    return result.id;
  }
}
