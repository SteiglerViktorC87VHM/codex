import { Injectable, BadRequestException } from '@nestjs/common';
import { IInvoiceProvider } from './invoice.interface';
import { BillingoProvider } from './providers/billingo.provider';
// import { SzamlazzHuProvider } from './szamlazz-hu.provider';

@Injectable()
export class InvoiceFactory {
  getProvider(pluginIdentifier: string): IInvoiceProvider {
    switch (pluginIdentifier) {
      case 'billingo-invoice':
        return new BillingoProvider();

      // case 'szamlazz-hu-invoice':
      //   return new SzamlazzHuProvider();

      default:
        throw new BadRequestException(
          `Ismeretlen számlázó plugin: ${pluginIdentifier}`,
        );
    }
  }
}
