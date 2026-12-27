import fc from 'fast-check';
import { buildInvoiceItems } from './invoice-pricing';
import { canDispatchInvoice, InvoiceAttemptError } from './invoice.interface';

const seed = Number(process.env.BUSINESS_TEST_SEED ?? 350614) + 4;

describe('invoice business invariants', () => {
  it('conserves checkout cents, unit counts and proportional discount under row permutation', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            unit: fc.integer({ min: 1, max: 100_000 }),
            quantity: fc.integer({ min: 1, max: 10 }),
            eligible: fc.nat(10),
          }),
          { minLength: 1, maxLength: 6 },
        ),
        fc.nat(400_000),
        (products, requestedDiscount) => {
          const input = products.map(({ unit, quantity, eligible }, index) => ({
            product_name: 'Item ' + index,
            quantity,
            unit_price: (unit / 100).toFixed(2),
            invoiceEligibleUnits: Math.min(quantity, eligible),
          }));
          const subtotal = products.reduce(
            (sum, product) => sum + product.unit * product.quantity,
            0,
          );
          const base = products.reduce(
            (sum, product, index) =>
              sum + product.unit * input[index].invoiceEligibleUnits,
            0,
          );
          const discount = Math.min(requestedDiscount, base, subtotal - 1);
          const invoice = {
            total: ((subtotal - discount) / 100).toFixed(2),
            discountAmount: (discount / 100).toFixed(2),
            couponCode: 'MODEL',
          };
          const items = buildInvoiceItems({ ...invoice, items: input });
          let total = 0;
          for (const [index, product] of products.entries()) {
            const matching = items.filter(
              (item) => item.name === input[index].product_name,
            );
            const billed = matching.reduce((sum, item) => {
              const price = Math.round(item.unit_price * 100);
              expect(price).toBeGreaterThanOrEqual(0);
              expect(price).toBeLessThanOrEqual(product.unit);
              return sum + price * item.quantity;
            }, 0);
            expect(matching.reduce((sum, item) => sum + item.quantity, 0)).toBe(
              product.quantity,
            );
            const allocated = product.unit * product.quantity - billed;
            const weight = product.unit * input[index].invoiceEligibleUnits;
            expect(
              Math.abs(allocated * base - discount * weight),
            ).toBeLessThanOrEqual(base);
            total += billed;
          }
          expect(total).toBe(subtotal - discount);
          const sorted = (rows: typeof items) =>
            rows.toSorted(
              (a, b) =>
                a.name.localeCompare(b.name) || a.unit_price - b.unit_price,
            );
          expect(
            sorted(
              buildInvoiceItems({ ...invoice, items: input.toReversed() }),
            ),
          ).toEqual(sorted(items));
          expect(() =>
            buildInvoiceItems({
              ...invoice,
              items: input,
              total: ((total + 1) / 100).toFixed(2),
            }),
          ).toThrow(InvoiceAttemptError);
        },
      ),
      { seed, numRuns: 200 },
    );
  });

  it('matches the invoice dispatch policy for generated payment and fulfillment states', () => {
    const payment = fc.constantFrom('card', 'cash', 'cod', 'unknown');
    const orderStatus = fc.constantFrom(
      'PENDING',
      'PROCESSING',
      'SHIPPED',
      'DELIVERED',
      'CANCELLED',
    );
    const progress = fc.constantFrom(
      null,
      'READY',
      'RETRYABLE',
      'ISSUING',
      'RECONCILIATION_REQUIRED',
      'ISSUED',
    );
    const settlement = fc.constantFrom(
      null,
      'cash',
      'bankcard',
      'online_bankcard',
    );
    const reference = fc.constantFrom(null, 'number', 'provider', 'download');
    const readyPayments = new Set([
      'card/PROCESSING/online_bankcard',
      'card/SHIPPED/online_bankcard',
      'card/DELIVERED/online_bankcard',
      'cash/DELIVERED/cash',
      'cash/DELIVERED/bankcard',
      'cod/DELIVERED/cash',
      'cod/DELIVERED/bankcard',
    ]);
    fc.assert(
      fc.property(
        payment,
        orderStatus,
        progress,
        settlement,
        reference,
        (
          paymentMethod,
          status,
          invoiceAttemptState,
          invoicePaymentMethod,
          document,
        ) => {
          const evidence = {
            invoiceNumber: document === 'number' ? 'INV' : null,
            invoiceProviderDocumentId: document === 'provider' ? 'DOC' : null,
            invoiceDownloadUrl:
              document === 'download' ? 'https://fixture.test/doc' : null,
          };
          const ready =
            document === null &&
            (invoiceAttemptState === 'READY' ||
              invoiceAttemptState === 'RETRYABLE');
          expect(
            canDispatchInvoice({
              paymentMethod,
              status,
              invoiceAttemptState,
              invoicePaymentMethod,
              ...evidence,
            }),
          ).toBe(
            ready &&
              readyPayments.has(
                [paymentMethod, status, invoicePaymentMethod].join('/'),
              ),
          );
        },
      ),
      { seed: seed + 1, numRuns: 400 },
    );
  });
});
