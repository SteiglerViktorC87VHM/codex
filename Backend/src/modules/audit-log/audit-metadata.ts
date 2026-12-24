const secrets = new Set([
  'password',
  'passwordhash',
  'passwordreset',
  'passwordresettoken',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'authorization',
  'apikey',
  'secret',
  'clientsecret',
  'secretkey',
  'webhooksecret',
  'cardnumber',
  'pan',
  'cvv',
  'cvc',
  'carddata',
  'cookie',
  'setcookie',
  'privatekey',
  'paymentmethoddetails',
]);
const contacts = new Set([
  'customeremail',
  'customername',
  'customerphone',
  'customeraddress',
  'phone',
  'email',
  'address',
  'city',
  'postcode',
  'postalcode',
  'zipcode',
  'billingaddress',
  'shippingaddress',
  'invoicebillingdetails',
  'taxnumber',
]);

export function auditMetadata(
  entityType: string,
  metadata: Record<string, unknown> = {},
): Record<string, unknown> {
  const type = entityType?.toUpperCase();
  const clean = (value: unknown, depth: number): unknown => {
    if (depth > 32) return { redacted: true };
    if (Array.isArray(value))
      return value.map((item) => clean(item, depth + 1));
    if (value === null || typeof value !== 'object' || value instanceof Date)
      return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => {
        const name = key.toLowerCase().replace(/[^a-z0-9]/g, '');
        const redact =
          secrets.has(name) ||
          (type === 'INSTALLED_PLUGIN' && name === 'config') ||
          (type === 'ORDER' && contacts.has(name));
        return [key, redact ? { redacted: true } : clean(entry, depth + 1)];
      }),
    );
  };
  return clean(metadata, 0) as Record<string, unknown>;
}
