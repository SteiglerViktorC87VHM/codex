import { createHash } from 'node:crypto';
import { InvoiceConfig } from './invoice.interface';

// Conservative binding to the exact account credential and invoice block.
// Key rotation deliberately requires separate operator verification.
export function invoiceAttemptBinding(
  storeId: string,
  identifier: string,
  config: InvoiceConfig,
): string | null {
  const raw = config?.blockId;
  const block =
    typeof raw === 'number' ||
    (typeof raw === 'string' && /^[1-9][0-9]*$/.test(raw))
      ? Number(raw)
      : NaN;
  if (
    identifier !== 'billingo-invoice' ||
    typeof config?.apiKey !== 'string' ||
    !config.apiKey.trim() ||
    !Number.isSafeInteger(block) ||
    block <= 0
  )
    return null;
  return createHash('sha256')
    .update(
      JSON.stringify([
        'invoice-attempt-v1',
        storeId,
        identifier,
        block,
        config.apiKey,
      ]),
    )
    .digest('hex');
}

export function invoiceDocumentId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[1-9][0-9]*$/.test(value) &&
    Number.isSafeInteger(Number(value))
  );
}
