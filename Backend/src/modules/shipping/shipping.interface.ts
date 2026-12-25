import { BadRequestException } from '@nestjs/common';
export type Shipment = {
  trackingCode: string;
  carrier: string;
  trackerId?: string;
};
export function shipmentInput(body: unknown): Shipment {
  if (
    body &&
    typeof body === 'object' &&
    !Array.isArray(body) &&
    Object.keys(body).every((k) =>
      ['trackingCode', 'carrier', 'trackerId'].includes(k),
    )
  ) {
    const { trackingCode, carrier, trackerId } = body as Record<
      string,
      unknown
    >;
    if (
      typeof trackingCode === 'string' &&
      /^[A-Za-z0-9_-]{4,80}$/.test(trackingCode) &&
      typeof carrier === 'string' &&
      /^[A-Za-z0-9_-]{2,50}$/.test(carrier) &&
      (trackerId === undefined ||
        (typeof trackerId === 'string' &&
          /^trk_[A-Za-z0-9]{6,80}$/.test(trackerId)))
    )
      return { trackingCode, carrier, trackerId };
  }
  throw new BadRequestException('Hibás fuvarozó vagy nyomkövetési azonosító.');
}
export interface IShippingProvider {
  verifyConfiguration(key: unknown): Promise<void>;
  register(key: unknown, input: Shipment): Promise<string>;
}
