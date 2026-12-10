export const emptyCheckoutShipping = {
  customerName: '', customerEmail: '', phone: '', shippingZip: '', city: '', address: '',
};

type CheckoutShipping = typeof emptyCheckoutShipping;

export function checkoutProfileFields(payload: unknown): CheckoutShipping {
  const values = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
  const field = (key: string) => typeof values[key] === 'string' ? values[key].trim() : '';
  return {
    customerName: field('fullName'), customerEmail: field('email'), phone: field('phone'),
    shippingZip: field('zip'), city: field('city'), address: field('address'),
  };
}

export function fillUntouchedShipping(
  current: CheckoutShipping,
  defaults: CheckoutShipping,
  touched: ReadonlySet<keyof CheckoutShipping>,
): CheckoutShipping {
  const filled = { ...current };
  for (const field of Object.keys(current) as (keyof CheckoutShipping)[]) {
    if (!touched.has(field) && !current[field]) filled[field] = defaults[field];
  }
  return filled;
}
