import { IShippingProvider } from '../shipping.interface';

export class EasyPostProvider implements IShippingProvider {
  async createTracker(
    orderId: string,
  ): Promise<{ trackingCode: string; trackerId: string }> {
    console.log(`--- 🛠️ MOCK SZÁLLÍTÁS INDÍTÁSA (${orderId}) ---`);

    // Szimulálunk egy sikeres választ API hívás nélkül
    return {
      trackingCode: 'MOCK-EZ-2026-TEST',
      trackerId: 'trk_mock_123456',
    };
  }
}
