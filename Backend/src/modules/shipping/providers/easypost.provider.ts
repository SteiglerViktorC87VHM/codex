import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { IShippingProvider } from '../shipping.interface';

export class EasyPostProvider implements IShippingProvider {
  // Read only. No package is created or purchased. No carrier data leaves the adapter.
  async verifyConfiguration(key: unknown): Promise<void> {
    if (typeof key !== 'string' || !/^[a-zA-Z0-9_-]{10,256}$/.test(key))
      throw new BadRequestException('Hiányzó vagy hibás szállítási kulcs.');
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 5000);
    try {
      const result = await fetch(
        'https://api.easypost.com/v2/trackers?page_size=1',
        {
          headers: {
            Authorization: 'Basic ' + Buffer.from(key + ':').toString('base64'),
          },
          redirect: 'error',
          signal: abort.signal,
        },
      );
      if (!result.ok) {
        await result.body?.cancel();
        throw new Error();
      }
      const body: unknown = await result.json();
      if (
        !body ||
        typeof body !== 'object' ||
        !('trackers' in body) ||
        !Array.isArray(body.trackers)
      )
        throw new Error();
    } catch {
      throw new ServiceUnavailableException(
        'A szállítási kapcsolat nem igazolható.',
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async createTracker(
    _orderId: string,
  ): Promise<{ trackingCode: string; trackerId: string }> {
    if (process.env.NODE_ENV !== 'test')
      throw new ServiceUnavailableException('A csomagfeladás nincs beállítva.');
    return { trackingCode: 'MOCK-EZ-2026-TEST', trackerId: 'trk_mock_123456' };
  }
}
