import {
  IInvoiceProvider,
  InvoiceConfig,
  InvoiceResult,
  InvoiceAttemptError,
  InvoiceLookupExpectation,
  invoiceRecord,
} from '../invoice.interface';

import { invoiceDocumentId } from '../invoice-attempt-binding';
import { buildInvoiceItems } from '../invoice-pricing';

export class BillingoProvider implements IInvoiceProvider {
  private readonly baseUrl = 'https://api.billingo.hu/v3';

  async retrieveInvoice(
    documentId: string,
    expected: InvoiceLookupExpectation,
    config: InvoiceConfig,
  ): Promise<InvoiceResult | null> {
    if (
      !invoiceDocumentId(documentId) ||
      typeof config?.apiKey !== 'string' ||
      !config.apiKey.trim() ||
      !Number.isSafeInteger(Number(config.blockId)) ||
      Number(config.blockId) <= 0
    )
      return null;
    const cents = (value: unknown): number | null => {
      if (
        typeof value !== 'number' &&
        (typeof value !== 'string' || !/^\d+(\.\d{1,2})?$/.test(value))
      )
        return null;
      const n = Number(value),
        amount = Math.round(n * 100);
      return Number.isSafeInteger(amount) &&
        amount > 0 &&
        Math.abs(n * 100 - amount) <= 0.00001
        ? amount
        : null;
    };
    const total = cents(expected.total);
    if (
      total === null ||
      !expected.orderId ||
      !['cash', 'bankcard', 'online_bankcard'].includes(expected.paymentMethod)
    )
      return null;
    try {
      const response = await fetch(`${this.baseUrl}/documents/${documentId}`, {
        method: 'GET',
        headers: { 'X-API-KEY': config.apiKey, Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error();
      const data = invoiceRecord(await response.json());
      if (
        !data ||
        data.id !== Number(documentId) ||
        data.type !== 'invoice' ||
        data.cancelled !== false ||
        data.block_id !== Number(config.blockId) ||
        data.currency !== 'HUF' ||
        cents(data.gross_total) !== total ||
        invoiceRecord(data.settings)?.order_number !== expected.orderId ||
        data.payment_method !== expected.paymentMethod ||
        typeof data.invoice_number !== 'string' ||
        !data.invoice_number.trim() ||
        data.invoice_number.length > 255
      )
        return null;
      // Do not trust a URL supplied by the remote document or request; only restore the reference.
      return {
        invoiceNumber: data.invoice_number,
        providerDocumentId: documentId,
      };
    } catch {
      throw new Error('A számlázó dokumentuma nem ellenőrizhető.');
    }
  }

  async generateInvoice(
    orderInput: unknown,
    customerInput: unknown,
    config: InvoiceConfig,
  ): Promise<InvoiceResult> {
    // Minden helyi validáció még a számlakiállító POST előtt történik.
    const safeError = () => new InvoiceAttemptError('SAFE_TO_RETRY');
    const order = invoiceRecord(orderInput);
    const customer = invoiceRecord(customerInput);
    const nonempty = (value: unknown): value is string =>
      typeof value === 'string' && value.trim().length > 0;
    const blockId = Number(config?.blockId);
    if (
      !order ||
      !customer ||
      !nonempty(order.id) ||
      !nonempty(config?.apiKey) ||
      !Number.isSafeInteger(blockId) ||
      blockId <= 0 ||
      !nonempty(customer?.name) ||
      !nonempty(customer?.email) ||
      !nonempty(customer?.city) ||
      !nonempty(customer?.address) ||
      typeof customer?.postCode !== 'string' ||
      !/^\d{4}$/.test(customer.postCode) ||
      typeof order.paymentMethod !== 'string' ||
      !['cash', 'bankcard', 'wire_transfer', 'online_bankcard'].includes(
        order.paymentMethod,
      ) ||
      !Array.isArray(order?.items) ||
      !order.items.length
    )
      throw safeError();
    // A mentett kuponhatókör alapján osztjuk fel a kedvezményt; a
    // számlasorok bruttó összege centpontosan egyezik a mentett végösszeggel.
    const items = buildInvoiceItems(order);
    const headers = {
      'X-API-KEY': config.apiKey,
      'Content-Type': 'application/json',
    };
    let partnerId: number;
    try {
      const response = await fetch(`${this.baseUrl}/partners`, {
        method: 'POST',
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          name: customer.name,
          address: {
            country_code: 'HU',
            post_code: customer.postCode,
            city: customer.city,
            address: customer.address,
          },
          emails: [customer.email],
        }),
      });
      if (!response.ok) throw safeError();
      const data = invoiceRecord(await response.json());
      if (
        typeof data?.id !== 'number' ||
        !Number.isSafeInteger(data.id) ||
        data.id <= 0
      )
        throw safeError();
      partnerId = data.id;
    } catch {
      throw safeError();
    } // Partnerhívás nem állít ki számlát.

    const today = new Date().toISOString().split('T')[0];
    // A számlakiállító POST-tól kezdve minden hibát bizonytalannak tekintünk.
    // A szolgáltató dokumentált idempotenciagaranciáját nem feltételezzük.
    try {
      const response = await fetch(`${this.baseUrl}/documents`, {
        method: 'POST',
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          partner_id: partnerId,
          block_id: blockId,
          type: 'invoice',
          fulfillment_date: today,
          due_date: today,
          payment_method: order.paymentMethod,
          language: 'hu',
          currency: 'HUF',
          electronic: true,
          paid: order.paymentMethod === 'online_bankcard',
          settings: { order_number: order.id },
          items,
        }),
      });
      if (!response.ok) throw new Error();
      const data = invoiceRecord(await response.json());
      if (
        typeof data?.id !== 'number' ||
        !Number.isSafeInteger(data.id) ||
        data.id <= 0 ||
        typeof data.invoice_number !== 'string' ||
        !data.invoice_number.trim()
      )
        throw new Error();
      return {
        invoiceNumber: data.invoice_number,
        providerDocumentId: String(data.id),
        downloadUrl:
          typeof data.download_url === 'string' && data.download_url
            ? data.download_url
            : undefined,
      };
    } catch {
      throw new InvoiceAttemptError('RECONCILIATION_REQUIRED');
    }
  }
}
