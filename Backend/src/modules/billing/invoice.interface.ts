export interface InvoiceConfig {
  apiKey: string;
  blockId?: string | number; // Pl. Billingónál kell, Számlázz.hu-nál máshogy van
  [key: string]: unknown; // Bármilyen jövőbeli plugin-specifikus extra adat
}

export interface InvoiceResult {
  invoiceNumber: string;
  downloadUrl?: string;
  providerDocumentId?: string;
}

export interface InvoiceLookupExpectation {
  orderId: string;
  total: number | string;
  paymentMethod: string;
}

export interface IInvoiceProvider {
  // Read-only recovery. Unsupported adapters must never fall back to issuance.
  retrieveInvoice?(
    documentId: string,
    expected: InvoiceLookupExpectation,
    config: InvoiceConfig,
  ): Promise<InvoiceResult | null>;
  /**
   * Minden számlázó adapternek ezt az egy metódust kell kötelezően implementálnia.
   */
  generateInvoice(
    order: unknown,
    customer: unknown,
    config: InvoiceConfig,
  ): Promise<InvoiceResult>;
}
export class InvoiceAttemptError extends Error {
  constructor(
    public readonly disposition: 'SAFE_TO_RETRY' | 'RECONCILIATION_REQUIRED',
  ) {
    super(
      disposition === 'SAFE_TO_RETRY'
        ? 'Számlakiállítás előtt megszakadt művelet.'
        : 'Számlázási egyeztetés szükséges.',
    );
    this.name = 'InvoiceAttemptError';
  }
}

// Shared conservative predicate for the recovery API and the locked invoice claim.
// Any existing document reference is evidence of possible issuance.
export function canDispatchInvoice(order: {
  invoiceNumber?: string | null;
  invoiceProviderDocumentId?: string | null;
  invoiceDownloadUrl?: string | null;
  invoiceAttemptState?: string | null;
  invoicePaymentMethod?: string | null;
  paymentMethod: string;
  status: string;
}): boolean {
  if (
    order.invoiceNumber != null ||
    order.invoiceProviderDocumentId != null ||
    !!order.invoiceDownloadUrl ||
    !['READY', 'RETRYABLE'].includes(order.invoiceAttemptState ?? '')
  )
    return false;
  if (order.paymentMethod === 'card') {
    return (
      ['PROCESSING', 'SHIPPED', 'DELIVERED'].includes(order.status) &&
      order.invoicePaymentMethod === 'online_bankcard'
    );
  }
  return (
    ['cash', 'cod'].includes(order.paymentMethod) &&
    order.status === 'DELIVERED' &&
    ['cash', 'bankcard'].includes(order.invoicePaymentMethod ?? '')
  );
}

export function invoiceRecord(
  value: unknown,
): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
