import { BadRequestException, ConflictException } from '@nestjs/common';
import { isEmail } from 'class-validator';

export interface InvoiceBillingDetails {
  name: string;
  email: string;
  postCode: string;
  city: string;
  address: string;
}
type ExistingDetails = { [K in keyof InvoiceBillingDetails]: string | null };
const fields = ['name', 'email', 'postCode', 'city', 'address'] as const;
const limits = { name: 255, email: 254, postCode: 4, city: 128, address: 512 };
function object(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}
function exactKeys(
  value: Record<string, unknown>,
  keys: readonly string[],
): boolean {
  return (
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.prototype.hasOwnProperty.call(value, key))
  );
}
function readExisting(value: unknown): ExistingDetails {
  if (
    !object(value) ||
    !exactKeys(value, fields) ||
    fields.some((k) => value[k] !== null && typeof value[k] !== 'string')
  ) {
    throw new BadRequestException('Érvénytelen korábbi számlázási adatok.');
  }
  return Object.fromEntries(
    fields.map((k) => [k, value[k]]),
  ) as ExistingDetails;
}
export function validateBillingDetails(value: unknown): InvoiceBillingDetails {
  const input = readExisting(value);
  const result: Record<string, string> = {};
  for (const key of fields) {
    const v = input[key];
    if (
      typeof v !== 'string' ||
      !v.trim() ||
      v.length > limits[key] ||
      /[\x00-\x1f\x7f]/.test(v)
    )
      throw new BadRequestException('Érvénytelen számlázási adat: ' + key);
    result[key] = v.trim();
  }
  if (!/^\d{4}$/.test(result.postCode) || !isEmail(result.email))
    throw new BadRequestException('Érvénytelen irányítószám vagy e-mail-cím.');
  return result as unknown as InvoiceBillingDetails;
}
export function effectiveBillingDetails(order: {
  invoiceBillingDetails?: InvoiceBillingDetails | null;
  customerName?: string | null;
  customerEmail?: string | null;
  shippingZip?: string | null;
  city?: string | null;
  address?: string | null;
}): ExistingDetails {
  if (order.invoiceBillingDetails != null) {
    try {
      return validateBillingDetails(order.invoiceBillingDetails);
    } catch {
      throw new ConflictException(
        'A mentett számlázási adatpillanatkép nem érvényes.',
      );
    }
  }
  return {
    name: order.customerName ?? null,
    email: order.customerEmail ?? null,
    postCode: order.shippingZip ?? null,
    city: order.city ?? null,
    address: order.address ?? null,
  };
}
export function parseBillingCorrection(body: unknown) {
  if (
    !object(body) ||
    !exactKeys(body, ['expected', 'details', 'reason']) ||
    (body.reason !== 'MISSING_DATA' && body.reason !== 'CUSTOMER_CORRECTION')
  ) {
    throw new BadRequestException(
      'A korábbi és az új számlázási adatok, valamint a javítás oka szükséges.',
    );
  }
  return {
    expected: readExisting(body.expected),
    details: validateBillingDetails(body.details),
    reason: body.reason,
  };
}
export function changedBillingFields(a: ExistingDetails, b: ExistingDetails) {
  return fields.filter((key) => a[key] !== b[key]);
}
