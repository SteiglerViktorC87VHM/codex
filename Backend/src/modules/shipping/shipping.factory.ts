import { IShippingProvider } from './shipping.interface';
import { EasyPostProvider } from './providers/easypost.provider';

export class ShippingFactory {
  static getProvider(method: string): IShippingProvider {
    switch (method.toUpperCase()) {
      case 'EASYPOST':
        return new EasyPostProvider();
      // Később jöhet ide pl.: case 'FOXPOST': return new FoxpostProvider();
      default:
        throw new Error(
          `Kritikus hiba: Ismeretlen szállítási mód kérése (${method})`,
        );
    }
  }
}
