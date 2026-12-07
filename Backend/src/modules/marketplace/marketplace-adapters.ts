import { Injectable } from '@nestjs/common';
import {
  FeedProductItem,
  MarketplaceChannelAdapter,
} from './marketplace-channel.interface';

function escapeXml(value: string | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

@Injectable()
export class ArukeresoXmlAdapter implements MarketplaceChannelAdapter {
  readonly channelKey = 'arukereso-xml';
  readonly displayName = 'Árukereső / Univerzális Termékfeed (XML)';
  readonly description =
    'Szabványos Árukereső-kompatibilis XML feed (identifier, name, product_url, price, image_url, category, description, készlet és szállítási adatokkal).';
  readonly contentType = 'application/xml; charset=utf-8';

  serialize(storeName: string, items: FeedProductItem[]): string {
    const productsXml = items
      .map(
        (item) => `  <product>
    <identifier>${escapeXml(item.id)}</identifier>
    ${item.sku ? `<ean_code>${escapeXml(item.sku)}</ean_code>` : ''}
    ${item.manufacturer ? `<manufacturer>${escapeXml(item.manufacturer)}</manufacturer>` : ''}
    <name>${escapeXml(item.name)}</name>
    <product_url>${escapeXml(item.productUrl)}</product_url>
    <price>${item.price}</price>
    <net_price>${item.netPrice ?? Math.round(item.price / 1.27)}</net_price>
    <currency>${escapeXml(item.currency)}</currency>
    ${item.imageUrl ? `<image_url>${escapeXml(item.imageUrl)}</image_url>` : ''}
    ${item.category ? `<category>${escapeXml(item.category)}</category>` : ''}
    <description>${escapeXml(item.description)}</description>
    <delivery_time>${escapeXml(item.deliveryTime ?? (item.stock > 0 ? '1-2 munkanap' : 'Rendelésre (3-5 munkanap)'))}</delivery_time>
    <delivery_cost>${item.deliveryCost ?? 0}</delivery_cost>
    <stock>${item.stock}</stock>
  </product>`,
      )
      .join('\n');

    return `<?xml version="1.0" encoding="UTF-8"?>
<products store="${escapeXml(storeName)}" generated_at="${new Date().toISOString()}" count="${items.length}">
${productsXml}
</products>`;
  }
}
