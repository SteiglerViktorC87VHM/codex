export interface AppliedCoupon {
  code: string;
  discountType: 'PERCENTAGE' | 'FIXED';
  discountValue: number;
  subtotal: number;
  eligibleSubtotal?: number;
  eligibleUnitsCount?: number;
  discountAmount: number;
  finalTotal: number;
}
export function couponCartKey(storeId: string, items: { productId: string; quantity: number; priceSnapshot?: number }[]): string {
  return JSON.stringify([storeId, items.map(i => [i.productId, i.quantity, i.priceSnapshot ?? null])]);
}
export function couponQuoteKey(cartKey: string, code: string, revision: number): string {
  return JSON.stringify([cartKey, code, revision]);
}
export function currentCouponQuote(quote: { key: string; data: AppliedCoupon | null } | null, key: string): AppliedCoupon | null {
  return quote?.key === key ? quote.data : null;
}
export function parseCouponQuote(data: any, code: string): AppliedCoupon {
  const money = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  if (data?.valid !== true || data.code !== code || !['FIXED','PERCENTAGE'].includes(data.discountType) ||
      !money(data.discountValue) || !money(data.subtotal) || !money(data.discountAmount) || !money(data.finalTotal) ||
      data.discountAmount > data.subtotal || !Number.isSafeInteger(data.finalTotal) ||
      Math.max(0, Math.round(data.subtotal - data.discountAmount)) !== data.finalTotal) {
    throw new Error('A kuponellenőrzés válasza érvénytelen.');
  }
  return { code: data.code, discountType: data.discountType, discountValue: data.discountValue,
    subtotal: data.subtotal, eligibleSubtotal: data.eligibleSubtotal, eligibleUnitsCount: data.eligibleUnitsCount,
    discountAmount: data.discountAmount, finalTotal: data.finalTotal };
}

export function canAcceptCouponResponse(signal: Pick<AbortSignal, 'aborted'>, version: number, currentVersion: number): boolean {
  return !signal.aborted && version === currentVersion;
}
