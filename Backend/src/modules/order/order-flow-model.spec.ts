import { BadRequestException, ConflictException } from '@nestjs/common';
import fc from 'fast-check';
import type { UpdateOrderDto } from './dto/update-order.dto';
import { validateOrderUpdate } from './order-update';

const states = [
  'PENDING',
  'PROCESSING',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
] as const;
type State = (typeof states)[number];
const progress = ['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED'] as const;
const rank = new Map<State, number>(
  progress.map((state, index) => [state, index]),
);
const terminal = new Set<State>(['DELIVERED', 'CANCELLED']);
const candidate = fc.constantFrom(...states, 'FELDOLGOZAS_ALATT', 'unknown');
const seed = Number(process.env.BUSINESS_TEST_SEED ?? 350614) + 6;

describe('order and payment transition model', () => {
  it('matches ordered fulfillment and separates merchant updates from payment-owned transitions', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('cash', 'cod', 'card'),
        fc.constantFrom(...states),
        fc.array(candidate, { minLength: 3, maxLength: 12 }),
        (paymentMethod, initial, requests) => {
          let model: State = initial;
          let observed: State = initial;
          for (const status of requests) {
            const next = status === 'FELDOLGOZAS_ALATT' ? 'PROCESSING' : status;
            const input = { status } as UpdateOrderDto;
            const update = () =>
              validateOrderUpdate(input, { status: observed, paymentMethod });
            if (next === 'unknown') {
              expect(update).toThrow(BadRequestException);
              continue;
            }
            if (next !== model) {
              if (next === 'DELIVERED' && paymentMethod !== 'card') {
                expect(update).toThrow(ConflictException);
                continue;
              }
              const cardProviderOwns =
                paymentMethod === 'card' &&
                (model === 'PENDING' || next === 'CANCELLED');
              const movingForward =
                (rank.get(next) ?? -1) > (rank.get(model) ?? Infinity);
              const canCancel =
                next === 'CANCELLED' &&
                (model === 'PENDING' || model === 'PROCESSING');
              if (
                cardProviderOwns ||
                terminal.has(model) ||
                (!movingForward && !canCancel)
              ) {
                expect(update).toThrow(BadRequestException);
                continue;
              }
            }
            model = next;
            const result = update();
            observed = result.status ?? observed;
            expect(observed).toBe(model);
          }
        },
      ),
      { seed, numRuns: 300 },
    );
  });
});
