import { BadRequestException, ConflictException } from '@nestjs/common';
import type { UpdateOrderDto } from './dto/update-order.dto';
import type { Order } from './entities/order.entity';

const contactFields = [
  'customerName',
  'customerEmail',
  'city',
  'address',
  'phone',
] as const;
const editableFields = new Set<string>([...contactFields, 'status']);

const transitions = {
  PENDING: ['PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED'],
  PROCESSING: ['SHIPPED', 'DELIVERED', 'CANCELLED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
} satisfies Record<string, readonly string[]>;

type OrderStatus = keyof typeof transitions;
type OrderChanges = Partial<Pick<Order, (typeof contactFields)[number]>> & {
  status?: OrderStatus;
};

function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === 'string' && Object.hasOwn(transitions, value);
}

export function validateOrderUpdate(
  dto: UpdateOrderDto,
  order: Pick<Order, 'status' | 'paymentMethod'>,
): OrderChanges {
  if (!dto || typeof dto !== 'object' || Array.isArray(dto)) {
    throw new BadRequestException('Érvénytelen rendelésmódosítás!');
  }

  const entries = Object.entries(dto).filter(
    ([, value]) => value !== undefined,
  );
  if (entries.length === 0) {
    throw new BadRequestException('Nincs módosítható adat!');
  }
  for (const [field] of entries) {
    if (!editableFields.has(field)) {
      throw new BadRequestException(
        'A rendelés ezen mezője nem módosítható: ' + field,
      );
    }
  }

  const changes: OrderChanges = {};
  for (const field of contactFields) {
    if (Object.hasOwn(dto, field) && dto[field] !== undefined)
      changes[field] = dto[field];
  }
  if (!Object.hasOwn(dto, 'status') || dto.status === undefined) return changes;

  const suppliedStatus: unknown = dto.status;
  const next =
    suppliedStatus === 'FELDOLGOZAS_ALATT' ? 'PROCESSING' : suppliedStatus;
  if (!isOrderStatus(next))
    throw new BadRequestException('Érvénytelen rendelési állapot!');
  if (next !== order.status) {
    if (next === 'DELIVERED' && ['cash', 'cod'].includes(order.paymentMethod)) {
      throw new ConflictException(
        'Utánvétes kézbesítéshez a fizetés igazolása szükséges.',
      );
    }
    if (
      order.paymentMethod === 'card' &&
      (order.status === 'PENDING' || next === 'CANCELLED')
    ) {
      throw new BadRequestException(
        'A kártyás rendelés állapotát a fizetési folyamat kezeli!',
      );
    }
    const allowedNext: readonly string[] = isOrderStatus(order.status)
      ? transitions[order.status]
      : [];
    if (!allowedNext.includes(next)) {
      throw new BadRequestException(
        'Nem megengedett rendelési állapotátmenet!',
      );
    }
  }
  return { ...changes, status: next };
}
