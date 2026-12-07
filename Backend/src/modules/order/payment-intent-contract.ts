import { ConflictException } from '@nestjs/common';
import type { PaymentIntentState } from '../payment/payment.interface';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function assertMatchingPaymentIntent(
  state: unknown,
  intentId: string,
  orderId: string,
  amount: number,
): asserts state is PaymentIntentState {
  if (
    !isRecord(state) ||
    state.id !== intentId ||
    state.orderId !== orderId ||
    state.sessionId !== orderId ||
    state.amount !== amount ||
    state.currency !== 'huf' ||
    typeof state.status !== 'string' ||
    state.status.length === 0 ||
    typeof state.amountReceived !== 'number' ||
    !Number.isSafeInteger(state.amountReceived) ||
    state.amountReceived < 0 ||
    state.amountReceived > amount
  ) {
    throw new ConflictException(
      'A szolgáltatói fizetés adatai eltérnek a rendeléstől!',
    );
  }
}
