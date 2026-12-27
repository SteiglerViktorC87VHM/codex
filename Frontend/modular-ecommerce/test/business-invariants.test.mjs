import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';
import { BuilderHistory } from '../src/lib/builder-history.ts';
import { parseCouponQuote } from '../src/app/shop/[storeId]/checkout/coupon-preview.ts';

const seed = Number(process.env.BUSINESS_TEST_SEED ?? 350614);

test('checkout preserves valid rounded amounts and rejects altered totals', () => {
  fc.assert(fc.property(
    fc.integer({ min: 0, max: 10_000_000 }),
    fc.nat(10_000_000),
    (cents, proposedDiscount) => {
      const discount = Math.min(cents, proposedDiscount);
      const total = Math.floor((cents - discount + 50) / 100);
      const response = {
        valid: true, code: 'MODEL', discountType: 'FIXED', discountValue: discount / 100,
        subtotal: cents / 100, discountAmount: discount / 100, finalTotal: total,
        eligibleSubtotal: cents / 100, eligibleUnitsCount: 3,
      };
      const quote = parseCouponQuote(response, 'MODEL');
      assert.deepEqual(quote, {
        code: 'MODEL', discountType: 'FIXED', discountValue: discount / 100,
        subtotal: cents / 100, discountAmount: discount / 100, finalTotal: total,
        eligibleSubtotal: cents / 100, eligibleUnitsCount: 3,
      });
      assert.throws(() => parseCouponQuote({ ...response, finalTotal: total + 1 }, 'MODEL'));
    },
  ), { seed, numRuns: 400 });
});

test('the Builder preserves nested configuration through edits, undo and redo on separate pages', () => {
  const snapshot = (page, text) => [{
    id: page + '-parent', type: 'EMPTY_BOX', styles: { width: '120px' }, content: {},
    children: [{ id: page + '-child', type: 'TEXT', styles: {}, content: { text } }],
  }];
  const commands = fc.array(fc.record({
    page: fc.constantFrom('home', 'contact'),
    action: fc.constantFrom('edit', 'undo', 'redo'),
    text: fc.oneof(fc.string({ maxLength: 25 }), fc.constantFrom('~0', '~~', 'Árvíztűrő')),
  }), { minLength: 1, maxLength: 18 });

  fc.assert(fc.property(commands, operations => {
    const history = new BuilderHistory();
    // Model each page as a timeline and cursor with no cross-page state.
    const pages = Object.fromEntries(['home', 'contact'].map(page => [page, {
      versions: [snapshot(page, 'initial')], cursor: 0, current: snapshot(page, 'initial'),
    }]));
    for (const { page, action, text } of operations) {
      const model = pages[page];
      if (action === 'edit') {
        history.record(page, model.current);
        model.current = snapshot(page, text);
        model.versions = [...model.versions.slice(0, model.cursor + 1), model.current];
        model.cursor++;
      } else {
        const cursor = model.cursor + (action === 'undo' ? -1 : 1);
        const expected = model.versions[cursor];
        const actual = history[action](page, model.current);
        assert.deepEqual(actual, expected);
        if (expected) {
          model.cursor = cursor;
          model.current = actual;
        }
      }
      for (const [id, state] of Object.entries(pages)) {
        assert.equal(history.canUndo(id), state.cursor > 0);
        assert.equal(history.canRedo(id), state.cursor + 1 < state.versions.length);
      }
    }
  }), { seed: seed + 2, numRuns: 300 });
});
