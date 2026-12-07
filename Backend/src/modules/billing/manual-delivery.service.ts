import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ConflictException,
  ServiceUnavailableException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Order } from '../order/entities/order.entity';
import { AuditLog } from '../audit-log/entities/audit-log.entity';
import {
  StoreAccessService,
  type StoreActor,
} from '../store-team/store-access.service';
import { NotificationService } from '../notification/notification.service';
import { InvoiceService } from './invoice.service';
import { InvoiceAttemptError } from './invoice.interface';

@Injectable()
export class ManualDeliveryService {
  private readonly logger = new Logger(ManualDeliveryService.name);
  constructor(
    @InjectRepository(Order) private readonly orders: Repository<Order>,
    private readonly team: StoreAccessService,
    private readonly invoices: InvoiceService,
    private readonly notifications: NotificationService,
  ) {}

  async confirm(id: string, actor: StoreActor | undefined, body: unknown) {
    if (typeof actor?.userId !== 'string' || !actor.userId.trim())
      throw new ForbiddenException('Hitelesítés szükséges.');
    const input = body as Record<string, unknown>;
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      Object.keys(input).some(
        (k) => !['paymentCollected', 'paymentMethod'].includes(k),
      ) ||
      input.paymentCollected !== true ||
      (input.paymentMethod !== 'cash' && input.paymentMethod !== 'bankcard')
    ) {
      throw new BadRequestException(
        'A kézbesítéshez igazolni kell az utánvét beszedését és módját.',
      );
    }
    const method = input.paymentMethod;
    const order = await this.orders.findOne({ where: { id } });
    if (!order) throw new NotFoundException('A rendelés nem található.');
    if (!order.store_id) throw new ForbiddenException('Hiányzó bolt.');
    if (
      !(typeof actor.role === 'string' && actor.role.toLowerCase() === 'admin')
    ) {
      try {
        if (
          (await this.team.validateStoreAccess(
            order.store_id,
            actor,
            'canManageOrders',
          )) !== true
        )
          throw new Error();
      } catch {
        throw new ForbiddenException('Nincs rendeléskezelési jogosultság.');
      }
    }
    let result: { order: Order; changed: boolean };
    try {
      result = await this.orders.manager.transaction(async (manager) => {
        const locked = await manager.findOne(Order, {
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!locked || locked.store_id !== order.store_id)
          throw new ConflictException('A rendelés megváltozott.');
        if (!['cash', 'cod'].includes(locked.paymentMethod))
          throw new ConflictException('Csak utánvétes rendelés igazolható.');
        if (
          locked.status === 'DELIVERED' &&
          locked.invoicePaymentMethod === method &&
          [
            'READY',
            'RETRYABLE',
            'IN_FLIGHT',
            'RECONCILIATION_REQUIRED',
            'ISSUED',
          ].includes(locked.invoiceAttemptState ?? '')
        )
          return { order: locked, changed: false };
        if (
          !['PROCESSING', 'SHIPPED'].includes(locked.status) ||
          locked.invoiceAttemptState != null ||
          locked.invoiceNumber != null ||
          locked.invoiceProviderDocumentId != null ||
          !!locked.invoiceDownloadUrl ||
          locked.invoicePaymentMethod != null
        ) {
          throw new ConflictException(
            'A rendelés állapota nem teszi lehetővé az utánvét igazolását.',
          );
        }
        const updated = await manager.update(Order, id, {
          status: 'DELIVERED',
          invoiceAttemptState: 'READY',
          invoicePaymentMethod: method,
        });
        if (updated.affected !== 1) throw new Error('A rendelés nem menthető.');
        await manager.insert(AuditLog, {
          actorUserId: actor.userId,
          actorRole:
            typeof actor.role === 'string' ? actor.role.slice(0, 32) : null,
          storeId: locked.store_id,
          action: 'ORDER_DELIVERY_CONFIRMED',
          entityType: 'order',
          entityId: id,
          ipAddress: null,
          metadata: {
            previousStatus: locked.status,
            newStatus: 'DELIVERED',
            paymentCollected: true,
            paymentMethod: method,
          } as AuditLog['metadata'],
        });
        return { order: locked, changed: true };
      });
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      throw new ServiceUnavailableException(
        'A kézbesítés mentése nem igazolható.',
      );
    }
    // Only the winner of the committed state transition may dispatch side effects.
    if (result.changed) {
      if (result.order.user_id)
        try {
          await this.notifications.sendToUser(
            result.order.user_id,
            `A(z) ${id.substring(0, 8)}... rendelésedet sikeresen kézbesítettük.`,
            result.order.store_id,
            'ORDER_STATUS',
          );
        } catch {
          this.logger.warn('Kézbesítési értesítés sikertelen.');
        }
      try {
        await this.invoices.processInvoicingForOrder(
          result.order.store_id,
          { id },
          undefined,
        );
      } catch (error) {
        this.logger.warn('Kézbesítés mentve; számlázási állapot ellenőrzendő.');
        if (!(error instanceof InvoiceAttemptError))
          try {
            await this.notifications.sendToStores(
              [result.order.store_id],
              `Számlázási hiba a(z) ${id} rendelésnél.`,
            );
          } catch {
            /* state remains durable */
          }
      }
    }
    return {
      orderId: id,
      status: 'DELIVERED',
      paymentMethod: method,
      alreadyConfirmed: !result.changed,
    };
  }
}
