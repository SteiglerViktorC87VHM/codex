import { InvoiceAttemptError, invoiceRecord } from './invoice.interface';

interface GrossInvoiceItem {
  name: string;
  unit_price: number;
  unit_price_type: 'gross';
  quantity: number;
  unit: 'db';
  vat: '27%';
}
const invalid = () => new InvoiceAttemptError('SAFE_TO_RETRY');
function cents(value: unknown): bigint {
  // DB decimal values can be strings. Reject coercion, non-finite values and sub-cent precision.
  if (typeof value !== 'number' && typeof value !== 'string') throw invalid();
  const text = String(value);
  if (!/^\d+(\.\d{1,2})?$/.test(text)) throw invalid();
  const [whole, fraction = ''] = text.split('.');
  // Order.total, discountAmount and unit_price are decimal(10,2).
  if (whole.length > 8) throw invalid();
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

/** Pure, deterministic allocation. No product/coupon reads, no per-unit expansion. */
export function buildInvoiceItems(input: unknown): GrossInvoiceItem[] {
  const order = invoiceRecord(input);
  const itemsInput: unknown[] = Array.isArray(order?.items) ? order.items : [];
  if (!order || !itemsInput.length) throw invalid();
  const discount =
    order.discountAmount === undefined ? 0n : cents(order.discountAmount);
  const total = cents(order.total);
  if (
    total <= 0n ||
    (discount > 0n &&
      (typeof order.couponCode !== 'string' || !order.couponCode.trim()))
  )
    throw invalid();
  const rows: {
    name: string;
    qty: bigint;
    unit: bigint;
    eligible: bigint;
    weight: bigint;
    allocated: bigint;
    remainder: bigint;
  }[] = itemsInput.map((inputItem) => {
    const item = invoiceRecord(inputItem);
    if (
      typeof item?.product_name !== 'string' ||
      !item.product_name.trim() ||
      typeof item.quantity !== 'number' ||
      !Number.isSafeInteger(item.quantity) ||
      item.quantity <= 0 ||
      item.quantity > 2147483647
    )
      throw invalid();
    const qty = BigInt(item.quantity),
      unit = cents(item.unit_price);
    const count = discount > 0n ? item.invoiceEligibleUnits : 0;
    if (
      typeof count !== 'number' ||
      !Number.isSafeInteger(count) ||
      count < 0 ||
      count > item.quantity
    )
      throw invalid();
    const eligible = BigInt(count);
    return {
      name: item.product_name,
      qty,
      unit,
      eligible,
      weight: unit * eligible,
      allocated: 0n,
      remainder: 0n,
    };
  });
  const subtotal = rows.reduce(
    (sum: bigint, row: (typeof rows)[number]) => sum + row.unit * row.qty,
    0n,
  );
  const base = rows.reduce(
    (sum: bigint, row: (typeof rows)[number]) => sum + row.weight,
    0n,
  );
  // Whole-HUF checkout rounding is a separate fiscal adjustment. Never silently
  // assign it to a product or claim a discount that was not recorded.
  if (
    subtotal - discount !== total ||
    discount > base ||
    subtotal > BigInt(Number.MAX_SAFE_INTEGER)
  )
    throw invalid();
  if (discount > 0n) {
    let remaining = discount;
    for (const row of rows) {
      const numerator = discount * row.weight;
      row.allocated = numerator / base;
      row.remainder = numerator % base;
      remaining -= row.allocated;
    }
    // Largest remainder with deterministic tie-breaks, independent of DB relation order.
    const ranked = rows
      .filter((r: (typeof rows)[number]) => r.weight > 0n)
      .sort((a: (typeof rows)[number], b: (typeof rows)[number]) => {
        if (a.remainder !== b.remainder)
          return a.remainder > b.remainder ? -1 : 1;
        if (a.name !== b.name) return a.name < b.name ? -1 : 1;
        if (a.unit !== b.unit) return a.unit < b.unit ? -1 : 1;
        if (a.qty !== b.qty) return a.qty < b.qty ? -1 : 1;
        return a.eligible === b.eligible ? 0 : a.eligible < b.eligible ? -1 : 1;
      });
    for (const row of ranked) {
      if (!remaining) break;
      if (row.allocated >= row.weight) continue;
      row.allocated++;
      remaining--;
    }
    if (remaining !== 0n) throw invalid();
  }
  const items: GrossInvoiceItem[] = [];
  let computed = 0n;
  const append = (name: string, unit: bigint, qty: bigint) => {
    if (qty === 0n) return;
    if (unit < 0n || qty < 0n) throw invalid();
    computed += unit * qty;
    items.push({
      name,
      unit_price: Number(unit) / 100,
      unit_price_type: 'gross',
      quantity: Number(qty),
      unit: 'db',
      vat: '27%',
    });
  };
  for (const row of rows) {
    append(row.name, row.unit, row.qty - row.eligible);
    if (row.eligible > 0n) {
      const net = row.weight - row.allocated;
      const unit = net / row.eligible,
        extra = net % row.eligible;
      append(row.name, unit, row.eligible - extra);
      append(row.name, unit + 1n, extra);
    }
  }
  if (computed !== total || !items.length) throw invalid();
  return items;
}
