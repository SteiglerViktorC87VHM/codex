import { readStripeEventObject } from '../payment/providers/stripe.provider';
import type { StoreActor } from '../store-team/store-access.service';
import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Brackets, Raw } from 'typeorm';
import { WebhookEvent } from './entities/webhook-event.entity';
import { CreateWebhookEventDto } from './dto/create-webhook-event.dto';
import { Order } from 'src/modules/order/entities/order.entity';
import { ProductReservation } from '../product/entities/product-reservation.entity';
import { Product } from '../product/entities/product.entity';
import { InvoiceService } from '../billing/invoice.service';
import { InvoiceAttemptError } from '../billing/invoice.interface';
import { webhookAuditPayload, webhookAuditView } from './webhook-audit';
import { assertMatchingPaymentIntent } from '../order/payment-intent-contract';
import { PaymentFactory } from '../payment/payment.factory';
import { NotificationService } from '../notification/notification.service';
import { releaseOrderCoupon } from '../coupon/coupon-release';

@Injectable()
export class WebhookEventService {
  constructor(
    @InjectRepository(WebhookEvent)
    private readonly webhookRepository: Repository<WebhookEvent>,
    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,
    @InjectRepository(ProductReservation)
    private readonly reservationRepo: Repository<ProductReservation>,
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
    private readonly invoiceService: InvoiceService,
    private readonly notificationService: NotificationService,
  ) {}

  private isAdmin(user: StoreActor | undefined) {
    return (
      typeof user?.role === 'string' && user.role.toLowerCase() === 'admin'
    );
  }

  // --- 1. PRIVÁT: Közös Audit Log elmentése (Kódduplikáció elkerülése) ---
  private async saveAuditLog(createDto: CreateWebhookEventDto) {
    const newEvent = this.webhookRepository.create(createDto);
    return await this.webhookRepository.save(newEvent);
  }

  async findAll(
    currentUser?: StoreActor,
    filters?: { search?: string; page?: string; limit?: string },
  ) {
    if (!currentUser?.userId) throw new ForbiddenException();
    const boundedInteger = (
      value: string | undefined,
      fallback: number,
      max: number,
    ) => {
      if (value === undefined) return fallback;
      if (
        typeof value !== 'string' ||
        !/^[1-9][0-9]{0,6}$/.test(value) ||
        Number(value) > max
      ) {
        throw new BadRequestException('Érvénytelen lapozási paraméter.');
      }
      return Number(value);
    };
    const page = boundedInteger(filters?.page, 1, 1000);
    const limit = boundedInteger(filters?.limit, 50, 100);
    const paginated = filters?.page !== undefined;
    const qb = this.webhookRepository
      .createQueryBuilder('webhook')
      .leftJoinAndSelect('webhook.order', 'order')
      .leftJoinAndSelect('webhook.plugin', 'plugin');

    if (!this.isAdmin(currentUser)) {
      qb.leftJoin('order.store', 'store')
        .leftJoin('store.owner', 'owner')
        .andWhere('owner.id = :userId', { userId: currentUser.userId });
    }

    if (typeof filters?.search === 'string' && filters.search.trim()) {
      const search = `%${filters.search.trim().slice(0, 120)}%`;
      qb.andWhere(
        new Brackets((qb) => {
          qb.where('webhook.event_type ILIKE :search', { search })
            .orWhere('webhook.id::text ILIKE :search', { search })
            .orWhere('plugin.name ILIKE :search', { search });
        }),
      );
    }

    qb.orderBy('webhook.created_at', 'DESC')
      .addOrderBy('webhook.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit + Number(paginated));
    const rows = await qb.getMany();
    const items = rows.slice(0, limit).map((event) => webhookAuditView(event));
    return paginated
      ? { items, page, limit, hasNext: rows.length > limit && page < 1000 }
      : items;
  }

  async findOne(id: string, user: StoreActor | undefined) {
    const event = await this.webhookRepository.findOne({
      where: { id },
      relations: ['order', 'order.store', 'order.store.owner', 'plugin'],
    });

    if (!event) {
      throw new NotFoundException(`A webhook esemény nem található!`);
    }

    const storeOwnerId = event.order?.store?.owner?.id;

    if (
      !user?.userId ||
      (!this.isAdmin(user) && storeOwnerId !== user.userId)
    ) {
      throw new ForbiddenException(
        'Nincs jogosultságod megtekinteni ezt a webhook eseményt!',
      );
    }
    return webhookAuditView(event);
  }

  // --- 3. PUBLIKUS: EGYSÉGESÍTETT FIZETÉSI WEBHOOK FELDOLGOZÓ ---
  async processPaymentWebhook(
    providerName: string,
    createDto: CreateWebhookEventDto,
  ) {
    // A külső eseményazonosító nem a helyi UUID elsődleges kulcs.
    const savedEvent = await this.saveAuditLog({
      event_type: createDto.type ?? createDto.event_type ?? 'unknown',
      payload: webhookAuditPayload(createDto),
    });

    const paymentProvider = PaymentFactory.getProvider(
      `${providerName}-payment`,
    );
    const event = paymentProvider.mapWebhookEvent(createDto);
    if (
      !event?.orderId ||
      event.sessionId !== event.orderId ||
      !['SUCCEEDED', 'CANCELLED'].includes(event.status ?? '')
    ) {
      // A Stripe payment_failed csak sikertelen próbálkozás, nem végleges
      // megszakítás. A napló megmarad, a rendelés és foglalás változatlan.
      // Ugyanaz a PaymentIntent még sikeresen teljesülhet.
      return savedEvent;
    }
    const orderId = event.orderId;
    const succeeded = event.status === 'SUCCEEDED';
    const stripeObject = readStripeEventObject(event.rawPayload);
    const nextStatus = succeeded ? 'PROCESSING' : 'CANCELLED';

    // A rendelés sorának zárolása megakadályozza ugyanazon rendelés
    // párhuzamos sikeres feldolgozását ezen a kódúton.
    const result = await this.productRepo.manager.transaction(
      async (manager) => {
        const lockedOrder = await manager.findOne(Order, {
          where: { id: orderId },
          lock: { mode: 'pessimistic_write' },
        });
        if (
          !lockedOrder ||
          lockedOrder.status !== 'PENDING' ||
          lockedOrder.paymentMethod !== 'card'
        ) {
          return null;
        }
        const providerKey =
          lockedOrder.paymentProviderKey ?? PaymentFactory.legacy;
        if (providerKey !== providerName.toLowerCase() + '-payment') {
          throw new BadRequestException('Eltérő fizetési szolgáltató!');
        }
        if (providerKey !== PaymentFactory.legacy) {
          const intentId = lockedOrder.stripePaymentIntentId;
          if (!PaymentFactory.validIntent(providerKey, intentId))
            throw new BadRequestException('Ismeretlen fizetési kísérlet!');
          const state = PaymentFactory.evidence(providerKey, event.rawPayload);
          const amount = Math.round(Number(lockedOrder.total) * 100);
          if (!Number.isSafeInteger(amount) || amount <= 0)
            throw new BadRequestException('Hibás összeg!');
          assertMatchingPaymentIntent(state, intentId, orderId, amount);
          if (
            state.status !== (succeeded ? 'succeeded' : 'canceled') ||
            state.amountReceived !== (succeeded ? amount : 0)
          )
            throw new BadRequestException(
              'A szolgáltatói esemény nem igazolt!',
            );
        } else {
          if (
            lockedOrder.stripePaymentIntentId &&
            (event.provider !== 'STRIPE' ||
              stripeObject?.id !== lockedOrder.stripePaymentIntentId)
          ) {
            throw new BadRequestException(
              'A fizetési esemény azonosítója eltér a mentett fizetéstől!',
            );
          }
          if (
            !succeeded &&
            lockedOrder.couponId != null &&
            (!lockedOrder.stripePaymentIntentId ||
              !/^pi_[A-Za-z0-9_]{1,252}$/.test(
                lockedOrder.stripePaymentIntentId,
              ))
          ) {
            throw new BadRequestException(
              'A kuponnal foglalt fizetés megszakítása nem igazolt!',
            );
          }
          if (
            lockedOrder.stripePaymentIntentId &&
            event.status === 'CANCELLED'
          ) {
            const intent = stripeObject;
            if (
              intent?.currency !== 'huf' ||
              intent?.amount !== Math.round(Number(lockedOrder.total) * 100) ||
              intent?.amount_received !== 0 ||
              intent?.status !== 'canceled'
            ) {
              throw new BadRequestException(
                'A fizetés végleges megszakítása nem igazolt!',
              );
            }
          }
        }
        const order = await manager.findOne(Order, {
          where: { id: orderId },
          relations: ['store', 'items'],
        });
        if (!order || !order.store_id) return null;

        const lowStockProducts: Product[] = [];
        if (succeeded) {
          // A Stripe-adapter HUF összeget a legkisebb egységben küld.
          if (
            providerKey === PaymentFactory.legacy &&
            event.provider === 'STRIPE'
          ) {
            const intent = stripeObject;
            const expected = Math.round(Number(order.total) * 100);
            if (
              !Number.isSafeInteger(expected) ||
              expected <= 0 ||
              intent?.currency !== 'huf' ||
              intent?.amount_received !== expected
            ) {
              throw new BadRequestException(
                'A fizetett összeg vagy pénznem eltér a rendeléstől!',
              );
            }
          }
          const reservations = await manager.find(ProductReservation, {
            where: { session_id: orderId },
            relations: ['product', 'product.store'],
          });
          const expected = new Map<string, number>();
          for (const item of order.items ?? []) {
            if (
              !item.product_id ||
              !Number.isSafeInteger(item.quantity) ||
              item.quantity <= 0
            ) {
              throw new BadRequestException('Érvénytelen rendelési tétel!');
            }
            expected.set(
              item.product_id,
              (expected.get(item.product_id) ?? 0) + item.quantity,
            );
          }
          const actual = new Map<string, number>();
          for (const res of reservations) {
            if (
              res.session_id !== orderId ||
              !res.product ||
              res.product.storeId !== order.store_id ||
              !Number.isSafeInteger(res.quantity) ||
              res.quantity <= 0
            ) {
              throw new BadRequestException(
                'Érvénytelen vagy idegen készletfoglalás!',
              );
            }
            actual.set(
              res.product.id,
              (actual.get(res.product.id) ?? 0) + res.quantity,
            );
          }
          if (
            !expected.size ||
            actual.size !== expected.size ||
            [...expected].some(([id, quantity]) => actual.get(id) !== quantity)
          ) {
            throw new BadRequestException(
              'A készletfoglalások nem egyeznek a rendelési tételekkel!',
            );
          }
          // Termékenként egyszer vonunk le, stabil sorrendben zárolva a sorokat.
          for (const [id, quantity] of [...actual].sort(([a], [b]) =>
            a.localeCompare(b),
          )) {
            const product = await manager.findOne(Product, {
              where: { id },
              lock: { mode: 'pessimistic_write' },
            });
            if (
              !product ||
              product.storeId !== order.store_id ||
              product.stock < quantity
            ) {
              throw new BadRequestException(
                'A foglalt termék készlete nem elegendő!',
              );
            }
            product.stock -= quantity;
            await manager.save(product);
            if (product.stock <= 5) lowStockProducts.push(product);
          }
          for (const res of reservations) await manager.remove(res);
        } else {
          await manager.delete(ProductReservation, { session_id: orderId });
        }
        // A státusz és a készletváltozás ugyanabban a tranzakcióban történik.
        const invoiceReady =
          succeeded &&
          !order.invoiceNumber &&
          order.invoiceAttemptState == null;
        const couponReleaseState = succeeded
          ? undefined
          : await releaseOrderCoupon(
              manager,
              lockedOrder,
              'verified-card-cancellation',
            );
        const updated = await manager.update(Order, orderId, {
          status: nextStatus,
          ...(couponReleaseState ? { couponReleaseState } : {}),
          ...(invoiceReady
            ? {
                invoiceAttemptState: 'READY' as const,
                invoicePaymentMethod: 'online_bankcard',
              }
            : {}),
        });
        if (updated.affected !== 1)
          throw new BadRequestException('A rendelés állapota nem frissíthető!');
        order.status = nextStatus;
        return { order, lowStockProducts };
      },
    );

    // Ismételt vagy késői esemény: nincs új üzleti művelet.
    if (!result) return savedEvent;
    const { order, lowStockProducts } = result;
    const storeId = order.store_id;
    // Külső műveletek csak a sikeres adatbázis-commit után.
    for (const product of lowStockProducts) {
      const msg =
        product.stock === 0
          ? `📦 Készlethiány! A(z) "${product.name}" termék teljesen elfogyott (0 db maradt).`
          : `⚠️ Alacsony készlet! A(z) "${product.name}" termékből már csak ${product.stock} db maradt.`;
      try {
        await this.notificationService.sendStoreAlert(
          [storeId],
          msg,
          undefined,
          'LOW_STOCK',
        );
      } catch {
        console.error('Hiba a készlethiány értesítéskor.');
      }
    }
    if (succeeded && !order.invoiceNumber) {
      try {
        await this.invoiceService.processInvoicingForOrder(
          storeId,
          { ...order, paymentMethod: 'online_bankcard' },
          {
            name: order.customerName,
            email: order.customerEmail,
            postCode: order.shippingZip,
            city: order.city,
            address: order.address,
          },
        );
      } catch (error) {
        console.error(
          'Számlázási hiba; a mentett állapot ellenőrzése szükséges.',
        );
        // A számlázó a típusos hibáról már küldött értesítést.
        if (!(error instanceof InvoiceAttemptError))
          try {
            await this.notificationService.sendToStores(
              [storeId],
              `⚠️ Számlázási hiba! Nem sikerült automatikus számlát kiállítani a(z) ${orderId} rendeléshez.`,
            );
          } catch {
            console.error('Hiba az értesítés küldésekor.');
          }
      }
    }
    if (!succeeded) {
      try {
        await this.notificationService.sendToStores(
          [storeId],
          `⚠️ Sikertelen fizetési tranzakció! A(z) ${orderId} rendelés fizetése meghiúsult.`,
        );
      } catch {
        console.error('Hiba a fizetési hiba értesítéskor.');
      }
    }
    if (order.user_id) {
      try {
        const message = succeeded
          ? `⚙️ A(z) ${orderId.substring(0, 8)}... rendelésed feldolgozása megkezdődött!`
          : `❌ A(z) ${orderId.substring(0, 8)}... rendelésed fizetése sikertelen, a rendelés visszavonásra került.`;
        await this.notificationService.sendToUser(
          order.user_id,
          message,
          storeId,
          'ORDER_STATUS',
        );
      } catch {
        console.error('Hiba a vásárlói értesítés küldésekor.');
      }
    }
    return savedEvent;
  }

  // --- 4. Hitelesített, boltszintű logisztikai események ---
  async processLogisticsWebhook(
    createDto: CreateWebhookEventDto,
    verifiedStoreId?: string,
  ) {
    if (!verifiedStoreId)
      throw new UnauthorizedException('Hiányzó hitelesített bolt!');
    const dto = createDto as any;
    const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
    // A külső event ID és plugin ID nem a helyi auditnapló azonosítója.
    const ids = [dto.order_id, dto.order?.id, dto.payload?.order_id].filter(
      (v) => v !== undefined,
    );
    if (
      !ids.length ||
      ids.some((v) => typeof v !== 'string' || !uuid.test(v) || v !== ids[0])
    ) {
      throw new BadRequestException(
        'Hiányzó vagy ellentmondó rendelésazonosító!',
      );
    }
    const orderId: string = ids[0];
    const statuses = [dto.status, dto.payload?.status].filter(
      (v) => v !== undefined,
    );
    if (!statuses.length && dto.event_type !== undefined)
      statuses.push(dto.event_type);
    const allowed = [
      'SHIPPED',
      'DELIVERED',
      'FAILED',
      'RETURNING',
      'CANCELLED',
    ];
    if (
      !statuses.length ||
      statuses.some(
        (v) =>
          typeof v !== 'string' ||
          !allowed.includes(v.toUpperCase()) ||
          v.toUpperCase() !== String(statuses[0]).toUpperCase(),
      )
    ) {
      throw new BadRequestException(
        'Érvénytelen vagy ellentmondó logisztikai állapot!',
      );
    }
    const status: string = statuses[0].toUpperCase();
    const methods = [dto.payment_method, dto.payload?.payment_method].filter(
      (v) => v !== undefined,
    );
    const normalizeMethod = (v: string) =>
      ['card', 'bankcard'].includes(v.toLowerCase()) ? 'bankcard' : 'cash';
    if (
      methods.some(
        (v) =>
          typeof v !== 'string' ||
          !['cash', 'cod', 'card', 'bankcard'].includes(v.toLowerCase()) ||
          normalizeMethod(v) !== normalizeMethod(methods[0]),
      )
    ) {
      throw new BadRequestException(
        'Érvénytelen vagy ellentmondó utánvétes fizetési mód!',
      );
    }
    const paymentMethod = methods.length ? normalizeMethod(methods[0]) : 'cash';
    const confirmations = [
      dto.payment_collected,
      dto.payload?.payment_collected,
    ].filter((v) => v !== undefined);
    if (
      confirmations.some(
        (v) => typeof v !== 'boolean' || v !== confirmations[0],
      )
    )
      throw new BadRequestException(
        'Érvénytelen vagy ellentmondó fizetési igazolás!',
      );
    const collected = confirmations[0] === true;
    const result = await this.orderRepository.manager.transaction(
      async (manager) => {
        const order = await manager.findOne(Order, {
          where: { id: orderId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!order || order.store_id !== verifiedStoreId)
          throw new NotFoundException('A rendelés nem található!');
        // Csak előrefelé haladhat a már feldolgozás alatt álló rendelés.
        const advance =
          (order.status === 'PROCESSING' &&
            ['SHIPPED', 'DELIVERED'].includes(status)) ||
          (order.status === 'SHIPPED' && status === 'DELIVERED');
        const issue =
          ['FAILED', 'RETURNING', 'CANCELLED'].includes(status) &&
          ['PROCESSING', 'SHIPPED', 'DELIVERED'].includes(order.status);
        const cod = ['cash', 'cod'].includes(order.paymentMethod);
        if (
          advance &&
          status === 'DELIVERED' &&
          cod &&
          (!collected || !methods.length)
        ) {
          throw new BadRequestException(
            'Utánvétes kézbesítéshez kifejezett fizetési igazolás és fizetési mód szükséges.',
          );
        }
        // Order row lock serializes alert claims; marker distinguishes earlier ignored events.
        if (issue) {
          const previous = await manager.findOne(WebhookEvent, {
            where: {
              order_id: order.id,
              event_type: status,
              payload: Raw(
                (alias) => `${alias} @> '{"alert_claimed":true}'::jsonb`,
              ),
            },
          });
          if (previous)
            return {
              savedEvent: previous,
              order,
              advance: false,
              issue: false,
              invoiceOrder: null,
            };
        }
        const savedEvent = await manager.save(
          manager.create(WebhookEvent, {
            order_id: order.id,
            event_type: status,
            payload: {
              order_id: order.id,
              status,
              payment_method: paymentMethod,
              ...(confirmations.length ? { payment_collected: collected } : {}),
              ...(issue ? { alert_claimed: true } : {}),
            },
          }),
        );
        if (!advance)
          return { savedEvent, order, advance, issue, invoiceOrder: null };
        const invoiceReady =
          status === 'DELIVERED' &&
          cod &&
          order.invoiceNumber == null &&
          order.invoiceAttemptState == null &&
          order.invoiceProviderDocumentId == null &&
          !order.invoiceDownloadUrl &&
          order.invoicePaymentMethod == null;
        const updated = await manager.update(Order, order.id, {
          status,
          ...(invoiceReady
            ? {
                invoiceAttemptState: 'READY' as const,
                invoicePaymentMethod: paymentMethod,
              }
            : {}),
        });
        if (updated.affected !== 1)
          throw new BadRequestException('A rendelés állapota nem frissíthető!');
        // A számlázó a rendelés saját fizetési módját nem írja át.
        const invoiceOrder = invoiceReady
          ? await manager.findOne(Order, {
              where: { id: order.id },
              relations: ['items'],
            })
          : null;
        return { savedEvent, order, advance, issue, invoiceOrder };
      },
    );
    const { savedEvent, order, advance, issue, invoiceOrder } = result;
    if (advance && order.user_id) {
      try {
        const message =
          status === 'SHIPPED'
            ? `🚚 A(z) ${orderId.substring(0, 8)}... rendelésedet átadtuk a futárszolgálatnak.`
            : `✅ A(z) ${orderId.substring(0, 8)}... rendelésedet sikeresen kézbesítettük.`;
        await this.notificationService.sendToUser(
          order.user_id,
          message,
          order.store_id,
          'ORDER_STATUS',
        );
      } catch {
        console.error('Logisztikai értesítés sikertelen.');
      }
    }
    if (issue) {
      try {
        await this.notificationService.sendToStores(
          [order.store_id],
          `📦 Szállítási probléma! A(z) ${orderId} rendelés státusza: ${status}.`,
        );
      } catch {
        console.error('Logisztikai hibaértesítés sikertelen.');
      }
    }
    // Ismételt DELIVERED esemény nem indít új számlázást. A helyreállítás külön feladat.
    if (invoiceOrder && !invoiceOrder.invoiceNumber) {
      try {
        await this.invoiceService.processInvoicingForOrder(
          order.store_id,
          { ...invoiceOrder, status: 'DELIVERED', paymentMethod },
          {
            name: invoiceOrder.customerName,
            email: invoiceOrder.customerEmail,
            postCode: invoiceOrder.shippingZip,
            city: invoiceOrder.city,
            address: invoiceOrder.address,
          },
        );
      } catch (error) {
        console.error('Utánvétes számlázási hiba; egyeztetés szükséges.');
        if (!(error instanceof InvoiceAttemptError)) {
          try {
            await this.notificationService.sendToStores(
              [order.store_id],
              `Számlázási hiba a(z) ${orderId} rendelésnél.`,
            );
          } catch {
            /* értesítési hiba nem írja felül a commitot */
          }
        }
      }
    }
    return savedEvent;
  }
}
