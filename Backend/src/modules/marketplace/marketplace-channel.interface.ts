export interface FeedProductItem {
  id: string;
  sku?: string;
  name: string;
  description: string;
  price: number;
  netPrice?: number;
  currency: string;
  stock: number;
  category?: string;
  manufacturer?: string;
  imageUrl?: string;
  productUrl: string;
  deliveryTime?: string;
  deliveryCost?: number;
}

export interface MarketplaceChannelAdapter {
  readonly channelKey: string;
  readonly displayName: string;
  readonly description: string;
  readonly contentType: string;
  serialize(storeName: string, items: FeedProductItem[]): string;
}
