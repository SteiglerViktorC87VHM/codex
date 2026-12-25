import { auditedTransaction } from '../audit-log/audited-transaction';
import { ListPage, paginated } from '../../config/list-page';
import { validateOrderUpdate } from './order-update';
import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Repository,
  DataSource,
  Or,
  IsNull,
  Equal,
  FindOptionsWhere,
} from 'typeorm';
import { orderForCustomer, orderForManagement } from './order-response';
import { assertMatchingPaymentIntent } from './payment-intent-contract';
import { Order } from './entities/order.entity';
import { CheckoutAttempt } from './entities/checkout-attempt.entity';
import { createHash } from 'node:crypto';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderDto } from './dto/update-order.dto';
import { MailService } from '../mail/mail.service';
import { PaymentFactory } from '../payment/payment.factory';
import { InstalledPluginService } from '../installed-plugin/installed-plugin.service';
import { Product } from '../product/entities/product.entity';
import { ProductReservation } from '../product/entities/product-reservation.entity';
import { ProductService } from '../product/product.service';
import {
  StoreAccessService,
  type StoreActor,
} from '../store-team/store-access.service';
import { NotificationService } from '../notification/notification.service';
import { User } from '../user/entities/user.entity';
import { CouponService } from '../coupon/coupon.service';
import { isCouponIdentity, releaseOrderCoupon } from '../coupon/coupon-release';
import { AuditLogService } from '../audit-log/audit-log.service';
import { verifyGuestCheckoutToken } from './guest-checkout-token';

@Injectable()
export class OrderService {
  constructor(
    @InjectRepository(Order) private orderRepository: Repository<Order>,
    @InjectRepository(User) private userRepository: Repository<User>,
    private mailService: MailService,
    private installedPluginService: InstalledPluginService,
    @InjectRepository(Product) private productRepository: Repository<Product>,
    @InjectRepository(ProductReservation)
    private productReservationRepository: Repository<ProductReservation>,
    private dataSource: DataSource,
    private productService: ProductService,
    private readonly storeAccess: StoreAccessService,
    private readonly notificationService: NotificationService,
    private readonly couponService: CouponService,
    private readonly auditLogService: AuditLogService,
  ) {}

  private extractOrderSnapshot(order: Omit<Order, 'store'>) {
    const plain: Record<string, unknown> = { ...order };
    delete plain.items;
    delete plain.store;
    delete plain.user;
    delete plain.invoiceBillingDetails;
    return plain;
  }

  private buildOrderDiff(
    beforeSnapshot: Record<string, unknown>,
    afterSnapshot: Record<string, unknown>,
    touchedKeys?: string[],
  ) {
    const diff: Record<string, { before: unknown; after: unknown }> = {};
    const keys = new Set<string>([
      ...(touchedKeys || []),
      ...Object.keys(beforeSnapshot),
      ...Object.keys(afterSnapshot),
    ]);

    for (const key of keys) {
      if (key === 'updated_at' || key === 'updatedAt') continue;
      if (
        JSON.stringify(beforeSnapshot[key] ?? null) !==
        JSON.stringify(afterSnapshot[key] ?? null)
      ) {
        diff[key] = {
          before: beforeSnapshot[key] ?? null,
          after: afterSnapshot[key] ?? null,
        };
      }
    }

    return Object.keys(diff).length > 0 ? diff : null;
  }

  async createPaymentIntent(
    _amount: number,
    orderId: string,
    _storeId: string,
    _cartItems?: unknown[],
    _sessionId?: string,
    actor?: StoreActor,
    guestCheckoutToken?: unknown,
  ) {
    // A kliens régi paramétereit kompatibilitási okból megtartjuk,
    // de a fizetés és a foglalás kizárólag a mentett rendelésen alapul.
    if (!orderId || typeof orderId !== 'string') {
      throw new BadRequestException('Hiányzik a rendelés azonosítója!');
    }

    const order = await this.orderRepository.findOne({
      where: { id: orderId },
      relations: ['items'],
    });
    if (!order) {
      throw new NotFoundException('A rendelés nem található!');
    }
    if (actor != null) this.requireOrderActor(actor);
    // A regisztrált rendelés kizárólag a hitelesített vásárlóé.
    // Vendég esetén a létrehozáskor kiadott, rendeléshez kötött token szükséges.
    if (order.user_id) {
      if (!actor || actor.userId !== order.user_id) {
        throw new ForbiddenException('Nincs jogosultságod a fizetéshez!');
      }
    } else if (
      !verifyGuestCheckoutToken(guestCheckoutToken, order.id, order.store_id)
    ) {
      throw new ForbiddenException('Nincs jogosultságod a fizetéshez!');
    }
    if (order.paymentMethod !== 'card' || order.status !== 'PENDING') {
      throw new BadRequestException('Ez a rendelés nem fizethető online!');
    }
    if (!order.store_id) {
      throw new BadRequestException('A rendeléshez nem tartozik bolt!');
    }

    const amount = Number(order.total);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new BadRequestException('Érvénytelen fizetési összeg!');
    }
    if (!Array.isArray(order.items) || order.items.length === 0) {
      throw new BadRequestException('A rendelés nem tartalmaz termékeket!');
    }

    const installedPlugins = await this.installedPluginService.findAllByStore(
      order.store_id,
    );
    const activePaymentPlugin = installedPlugins.find(
      (ip) => ip.plugin?.category === 'payment' && ip.enabled === true,
    );
    if (!activePaymentPlugin || !activePaymentPlugin.config) {
      throw new BadRequestException(
        'Ebben a boltban jelenleg nem üzemel online fizetés!',
      );
    }
    const paymentProvider = PaymentFactory.getProvider(
      activePaymentPlugin.plugin.identifier,
    );

    const providerKey = activePaymentPlugin.plugin.identifier.toLowerCase();
    // Az azonos rendeléshez tartozó fizetésindításokat adatbázissor-zár sorosítja.
    // A külső API-hívás csak a foglalások és a határidő commitja után történik.
    const expiresAt = await this.dataSource.transaction(async (manager) => {
      const locked = await manager.findOne(Order, {
        where: { id: order.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (
        !locked ||
        locked.status !== 'PENDING' ||
        locked.paymentMethod !== 'card' ||
        locked.store_id !== order.store_id ||
        locked.user_id !== order.user_id ||
        Number(locked.total) !== amount
      ) {
        throw new ConflictException('A rendelés időközben megváltozott!');
      }

      const expected = new Map<string, number>();
      for (const item of order.items) {
        const quantity = (expected.get(item.product_id) ?? 0) + item.quantity;
        if (
          typeof item.product_id !== 'string' ||
          !item.product_id ||
          !Number.isSafeInteger(item.quantity) ||
          item.quantity <= 0 ||
          !Number.isSafeInteger(quantity)
        ) {
          throw new BadRequestException('Érvénytelen rendelési tétel!');
        }
        expected.set(item.product_id, quantity);
      }
      const readReservations = () =>
        manager.find(ProductReservation, {
          where: { session_id: order.id },
          relations: ['product'],
        });
      const reservationDeadline = (rows: ProductReservation[]): number => {
        const actual = new Map<string, number>();
        let deadline = Infinity;
        for (const row of rows) {
          const expiry = new Date(row.expires_at).getTime();
          if (
            row.session_id !== order.id ||
            !row.product ||
            row.product.storeId !== order.store_id ||
            !Number.isSafeInteger(row.quantity) ||
            row.quantity <= 0 ||
            !Number.isFinite(expiry) ||
            expiry <= Date.now()
          ) {
            throw new ConflictException(
              'A fizetés foglalása lejárt vagy érvénytelen!',
            );
          }
          actual.set(
            row.product.id,
            (actual.get(row.product.id) ?? 0) + row.quantity,
          );
          deadline = Math.min(deadline, expiry);
        }
        if (
          actual.size !== expected.size ||
          [...expected].some(([id, quantity]) => actual.get(id) !== quantity)
        ) {
          throw new ConflictException(
            'A rendelés készletfoglalása nem egyezik a tételekkel!',
          );
        }
        return deadline;
      };
      if (
        (locked.paymentAttemptExpiresAt ||
          locked.stripePaymentIntentId ||
          locked.paymentProviderKey) &&
        (locked.paymentProviderKey ?? PaymentFactory.legacy) !== providerKey
      ) {
        throw new ConflictException(
          'A fizetési kísérlet szolgáltatója nem módosítható!',
        );
      }
      const existing = await readReservations();
      if (locked.paymentAttemptExpiresAt != null) {
        const savedDeadline = new Date(
          locked.paymentAttemptExpiresAt,
        ).getTime();
        if (!Number.isFinite(savedDeadline) || savedDeadline <= Date.now()) {
          throw new ConflictException(
            'A fizetési kísérlet lejárt; egyeztetés szükséges!',
          );
        }
        // Újrapróbáláskor nem hosszabbítunk és nem foglalunk újra.
        return Math.min(savedDeadline, reservationDeadline(existing));
      }
      // Régi, még nem egyeztetett foglalások mellett nem indítunk új fizetést.
      if (existing.length) {
        throw new ConflictException(
          'Korábbi fizetési foglalás egyeztetése szükséges!',
        );
      }
      const sorted = [...expected].sort(([a], [b]) => a.localeCompare(b));
      for (const [id] of sorted) {
        const product = await manager.findOne(Product, {
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!product) throw new NotFoundException('A termék nem található!');
        if (product.storeId !== order.store_id) {
          throw new BadRequestException(
            'A termék nem ehhez a bolthoz tartozik!',
          );
        }
      }
      // A határidő a legkorábban lejáró foglalás és a 20 perces felső korlát minimuma.
      const upperDeadline = Date.now() + 20 * 60 * 1000;
      for (const [id, quantity] of sorted) {
        await this.productService.validateStockAndHandle(
          id,
          quantity,
          manager,
          false,
          order.id,
        );
      }
      const deadline = Math.min(
        upperDeadline,
        reservationDeadline(await readReservations()),
      );
      if (deadline <= Date.now())
        throw new ConflictException('A fizetési foglalás lejárt!');
      await manager.update(Order, order.id, {
        paymentAttemptExpiresAt: new Date(deadline),
        paymentProviderKey: providerKey,
      });
      return deadline;
    });
    if (expiresAt <= Date.now())
      throw new ConflictException('A fizetési foglalás lejárt!');

    // A foglalás kulcsa a rendelés azonosítója. A Stripe-adapter
    // ugyanezt az értéket adja át a session_id metadata mezőben.
    // Bizonytalan szolgáltatói hiba esetén a commitolt foglalást megtartjuk;
    // ugyanazzal az idempotenciakulccsal lehet újrapróbálni a határidőig.
    const result = await paymentProvider.createPaymentIntent(
      order.id,
      amount,
      'huf',
      activePaymentPlugin.config,
    );
    if (
      !PaymentFactory.validIntent(providerKey, result.paymentIntentId) ||
      typeof result.clientSecret !== 'string' ||
      !result.clientSecret
    ) {
      throw new ServiceUnavailableException(
        'A fizetés azonosítója nem ellenőrizhető!',
      );
    }
    // Feltételes UPDATE: az azonosító nem cserélhető le, lezárt rendeléshez
    // nem adunk ki fizetési titkot. A foglalás commitja már megtörtént.
    const persisted = await this.orderRepository.update(
      {
        id: order.id,
        store_id: order.store_id,
        user_id: order.user_id ?? IsNull(),
        total: order.total,
        paymentMethod: 'card',
        status: 'PENDING',
        stripePaymentIntentId: Or(IsNull(), Equal(result.paymentIntentId)),
      },
      { stripePaymentIntentId: result.paymentIntentId },
    );
    if (persisted.affected !== 1 || expiresAt <= Date.now()) {
      throw new ConflictException(
        'A fizetési kísérlet időközben megváltozott vagy lejárt!',
      );
    }
    return { clientSecret: result.clientSecret };
  }

  async create(
    createOrderDto: CreateOrderDto & { storeId?: string },
    actor?: StoreActor,
    idempotencyKey?: unknown,
  ) {
    if (actor != null) this.requireOrderActor(actor);
    const requestedUserId = createOrderDto.user_id;
    if (
      requestedUserId != null &&
      (!actor || requestedUserId !== actor.userId)
    ) {
      throw new ForbiddenException(
        'A rendelés vásárlója csak a hitelesített felhasználó lehet!',
      );
    }
    const authenticatedUserId: string | undefined = actor?.userId;
    // A kezdeti állapotot és a készletkezelési utat a szerver határozza meg.
    // A hiányzó fizetési mód az entitás meglévő cash alapértékét követi.
    const paymentMethod =
      createOrderDto.paymentMethod === undefined
        ? 'cash'
        : createOrderDto.paymentMethod;
    if (paymentMethod !== 'cash' && paymentMethod !== 'card') {
      throw new BadRequestException('Nem támogatott fizetési mód!');
    }
    const isCash = paymentMethod === 'cash';
    const storeId = createOrderDto.store_id || createOrderDto.storeId;
    if (!storeId) throw new BadRequestException('Hiányzik a bolt azonosítója!');
    // A publikus controller megköveteli a kulcsot; a korábbi belső hívások kompatibilisek.
    let keyHash: string | undefined;
    let requestHash: string | undefined;
    if (idempotencyKey !== undefined) {
      if (
        typeof idempotencyKey !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          idempotencyKey,
        )
      ) {
        throw new BadRequestException('Érvénytelen Idempotency-Key!');
      }
      if (
        !Array.isArray(createOrderDto.items) ||
        !createOrderDto.items.length
      ) {
        throw new BadRequestException('A rendelés nem tartalmaz termékeket!');
      }
      const quantities = new Map<string, number>();
      for (const item of createOrderDto.items) {
        const sum = (quantities.get(item.product_id) ?? 0) + item.quantity;
        if (
          typeof item.product_id !== 'string' ||
          !item.product_id ||
          !Number.isSafeInteger(item.quantity) ||
          item.quantity <= 0 ||
          !Number.isSafeInteger(sum)
        ) {
          throw new BadRequestException('Érvénytelen rendelési tétel!');
        }
        quantities.set(item.product_id, sum);
      }
      const hash = (value: string) =>
        createHash('sha256').update(value).digest('hex');
      keyHash = hash('checkout-key:v1:' + idempotencyKey.toLowerCase());
      // Az ár és a státusz nem kliensoldali döntés; csak az üzleti kérés lényegét kötjük a kulcshoz.
      requestHash = hash(
        JSON.stringify([
          'checkout-request:v1',
          storeId,
          authenticatedUserId ?? null,
          paymentMethod,
          createOrderDto.customerName,
          createOrderDto.customerEmail,
          createOrderDto.phone,
          createOrderDto.city,
          createOrderDto.address,
          String(createOrderDto.couponCode ?? '')
            .trim()
            .toUpperCase(),
          createOrderDto.subscribeToNewsletter ?? null,
          [...quantities].sort(([a], [b]) => a.localeCompare(b)),
          ...(createOrderDto.shippingZip == null
            ? []
            : [createOrderDto.shippingZip]),
        ]),
      );
    }
    if (
      createOrderDto.shippingZip != null &&
      (typeof createOrderDto.shippingZip !== 'string' ||
        !/^\d{4}$/.test(createOrderDto.shippingZip))
    ) {
      throw new BadRequestException('Érvénytelen irányítószám!');
    }
    const expectedTotal = createOrderDto.expectedTotal;
    if (
      expectedTotal !== undefined &&
      (!Number.isSafeInteger(expectedTotal) ||
        expectedTotal < 0 ||
        expectedTotal > 99999999)
    ) {
      throw new BadRequestException('Érvénytelen elvárt végösszeg.');
    }
    if (
      createOrderDto.resumeOnly !== undefined &&
      typeof createOrderDto.resumeOnly !== 'boolean'
    ) {
      throw new BadRequestException('Érvénytelen folytatási mód.');
    }
    if (createOrderDto.resumeOnly && !keyHash)
      throw new BadRequestException(
        'A folytatáshoz vásárlási azonosító szükséges.',
      );
    const lowStockAlerts: (() => Promise<void>)[] = [];
    const result = await this.dataSource.transaction(async (manager) => {
      if (keyHash && requestHash) {
        // PostgreSQL tranzakciós advisory lock, több backend-példányra is.
        // A primary key külön adatbázisos védelmet biztosít.
        await manager.query(
          'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
          [keyHash],
        );
        const previous = await manager.findOne(CheckoutAttempt, {
          where: { keyHash },
        });
        if (previous) {
          if (previous.requestHash !== requestHash) {
            throw new ConflictException(
              'A vásárlási kísérlet adatai megváltoztak!',
            );
          }
          const existing = await manager.findOne(Order, {
            where: { id: previous.orderId },
            relations: ['items'],
          });
          if (
            !existing ||
            existing.store_id !== storeId ||
            (existing.user_id ?? null) !== (authenticatedUserId ?? null)
          ) {
            throw new ConflictException(
              'A korábbi rendelés nem folytatható; egyeztetés szükséges!',
            );
          }
          return { order: existing, replay: true };
        }
      }

      if (createOrderDto.resumeOnly) {
        throw new ConflictException({
          code: 'CHECKOUT_NOT_FOUND',
          message:
            'Nem található korábban mentett rendelés ezzel az azonosítóval.',
        });
      }
      const verifiedItems: Array<
        CreateOrderDto['items'][number] & { invoiceEligibleUnits?: number }
      > = [];
      const cartItemsForCoupon: {
        productId: string;
        unitPrice: number;
        quantity: number;
        categoryId: string | null;
      }[] = [];

      // Először összesítjük a darabszámokat, majd ugyanabban a stabil
      // sorrendben zároljuk az összes terméket, mint a kártyás foglalás/webhook.
      // Az eredeti rendelési tételeket és kuponlogikát ettől függetlenül megőrizzük.
      if (
        !Array.isArray(createOrderDto.items) ||
        !createOrderDto.items.length
      ) {
        throw new BadRequestException('A rendelés nem tartalmaz termékeket!');
      }
      const quantities = new Map<string, number>();
      for (const item of createOrderDto.items) {
        const sum = (quantities.get(item.product_id) ?? 0) + item.quantity;
        if (
          typeof item.product_id !== 'string' ||
          !item.product_id ||
          !Number.isSafeInteger(item.quantity) ||
          item.quantity <= 0 ||
          !Number.isSafeInteger(sum)
        ) {
          throw new BadRequestException('Érvénytelen rendelési tétel!');
        }
        quantities.set(item.product_id, sum);
      }
      const sorted = [...quantities].sort(([a], [b]) => a.localeCompare(b));
      const products = new Map<string, Product>();
      for (const [id] of sorted) {
        const product = await manager.findOne(Product, {
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!product) throw new NotFoundException('A termék nem található!');
        if (product.storeId !== storeId) {
          throw new BadRequestException(
            'A termék nem ehhez a bolthoz tartozik!',
          );
        }
        products.set(id, product);
      }
      for (const item of createOrderDto.items) {
        const product = products.get(item.product_id)!;

        const authoritativePrice = Number(product.price);
        if (!Number.isFinite(authoritativePrice) || authoritativePrice < 0) {
          throw new BadRequestException('Érvénytelen termékár!');
        }

        verifiedItems.push({
          product_id: product.id,
          product_name: product.name,
          quantity: item.quantity,
          unit_price: authoritativePrice,
        });
        cartItemsForCoupon.push({
          productId: product.id,
          unitPrice: authoritativePrice,
          quantity: item.quantity,
          categoryId: product.categoryId ?? null,
        });
      }

      for (const [id, quantity] of sorted) {
        if (isCash) {
          await this.productService.validateStockAndHandle(
            id,
            quantity,
            manager,
            true,
            undefined,
            (send) => lowStockAlerts.push(send),
          );
        } else {
          await this.productService.validateStockAndHandle(
            id,
            quantity,
            manager,
            false,
          );
        }
      }

      const subtotal = verifiedItems.reduce(
        (sum, item) => sum + item.unit_price * item.quantity,
        0,
      );

      let appliedCouponCode: string | null = null;
      let appliedCouponId: string | null = null;
      let discountAmount = 0;

      const rawCouponCode = createOrderDto.couponCode;
      if (rawCouponCode && String(rawCouponCode).trim()) {
        const couponResult =
          await this.couponService.consumeCouponInTransaction(
            storeId,
            String(rawCouponCode),
            subtotal,
            cartItemsForCoupon,
            manager,
          );

        if (!isCouponIdentity(couponResult.couponId)) {
          throw new BadRequestException(
            'A felhasznált kupon azonosítója nem rögzíthető.',
          );
        }
        appliedCouponId = couponResult.couponId;
        appliedCouponCode = couponResult.couponCode;
        discountAmount = couponResult.discountAmount;
        const counts = couponResult.eligibleUnitsByItem;
        if (
          !Array.isArray(counts) ||
          counts.length !== verifiedItems.length ||
          verifiedItems.some(
            (item, i) =>
              !Number.isSafeInteger(counts[i]) ||
              counts[i] < 0 ||
              counts[i] > item.quantity,
          )
        ) {
          throw new BadRequestException(
            'A kupon tételszintű adatai nem rögzíthetők.',
          );
        }
        for (const [i, item] of verifiedItems.entries())
          item.invoiceEligibleUnits = counts[i];
      }

      const finalTotal = Math.max(0, Math.round(subtotal - discountAmount));

      if (expectedTotal !== undefined && expectedTotal !== finalTotal) {
        throw new ConflictException({
          code: 'CHECKOUT_TOTAL_CHANGED',
          message:
            'A rendelés összege megváltozott. Ellenőrizd újra a végösszeget.',
          prices: verifiedItems.map((item) => ({
            productId: item.product_id,
            unitPrice: item.unit_price,
          })),
        });
      }
      const orderToSave = manager.create(Order, {
        // Persist only the checkout contract; internal callers cannot inject
        // server-owned invoice state, references or billing corrections.
        customerName: createOrderDto.customerName,
        customerEmail: createOrderDto.customerEmail,
        city: createOrderDto.city,
        address: createOrderDto.address,
        shippingZip: createOrderDto.shippingZip,
        phone: createOrderDto.phone,
        user_id: authenticatedUserId,
        items: verifiedItems,
        store_id: storeId,
        paymentMethod,
        status: isCash ? 'PROCESSING' : 'PENDING',
        couponCode: appliedCouponCode,
        ...(appliedCouponId
          ? { couponId: appliedCouponId, couponReleaseState: null }
          : {}),
        discountAmount,
        total: finalTotal,
      });

      const savedOrder = await manager.save(orderToSave);
      if (keyHash && requestHash) {
        await manager.insert(CheckoutAttempt, {
          keyHash,
          requestHash,
          orderId: savedOrder.id,
        });
      }

      // Felhasználói hírlevél preferenciák frissítése a checkout alapján
      if (savedOrder.user_id) {
        const subscribeToNewsletter = createOrderDto.subscribeToNewsletter;

        if (storeId && typeof subscribeToNewsletter === 'boolean') {
          const user = await manager.findOne(User, {
            where: { id: savedOrder.user_id },
          });
          if (user) {
            user.preferences = user.preferences || {};
            user.preferences.store_opt_outs =
              user.preferences.store_opt_outs || {};

            if (!subscribeToNewsletter) {
              user.preferences.store_opt_outs[storeId] = true;
            } else {
              delete user.preferences.store_opt_outs[storeId];
            }
            await manager.save(user);
          }
        }
      }

      return { order: savedOrder, replay: false };
    });
    const savedOrder = result.order;
    if (result.replay) return savedOrder;
    for (const send of lowStockAlerts) await send();

    // Csak sikeres commit után, és csak új rendelésnél küldünk értesítést.
    // Garantált kézbesítéshez külön outbox szükséges (nem ennek a javításnak a része).
    const customerEmail = savedOrder.customerEmail;
    const customerName = savedOrder.customerName;
    if (customerEmail && customerName) {
      try {
        this.mailService
          .sendOrderConfirmation(customerEmail, customerName, savedOrder)
          .catch(() => console.error('A rendelési e-mail küldése sikertelen.'));
      } catch {
        console.error('A rendelési e-mail küldése sikertelen.');
      }
    }
    if (savedOrder.user_id) {
      try {
        await this.notificationService.sendToUser(
          savedOrder.user_id,
          `✅ Sikeres rendelés! A(z) ${savedOrder.id.substring(0, 8)}... azonosítójú rendelésedet rögzítettük.`,
          storeId,
        );
      } catch {
        console.error('A vásárlói értesítés küldése sikertelen.');
      }
    }
    try {
      await this.notificationService.sendStoreAlert(
        [storeId],
        `🔔 Új rendelés érkezett! Rendelés azonosító: #${savedOrder.id.substring(0, 8)}`,
        savedOrder.user_id,
      );
    } catch {
      console.error('A boltvezetői értesítés küldése sikertelen.');
    }
    return savedOrder;
  }

  private requireOrderActor(
    user: StoreActor | undefined,
  ): asserts user is StoreActor & { userId: string } {
    if (typeof user?.userId !== 'string' || !user.userId.trim()) {
      throw new ForbiddenException(
        'A rendeléshez hitelesített felhasználó szükséges!',
      );
    }
  }

  private isOrderAdmin(user: StoreActor | undefined): boolean {
    return (
      typeof user?.role === 'string' && user.role.toLowerCase() === 'admin'
    );
  }

  private async loadOrder(id: string): Promise<Order> {
    const order = await this.orderRepository.findOne({
      where: { id },
      relations: ['items', 'store', 'store.owner'],
    });
    if (!order) throw new NotFoundException('A rendelés nem található!');
    return order;
  }

  private async requireOrderStoreAccess(
    order: Order,
    user: StoreActor | undefined,
  ): Promise<void> {
    if (this.isOrderAdmin(user)) return;
    // A tényleges, tárolt bolthoz ellenőrzünk, nem a kliens által küldött storeId-hoz.
    const storeId = order.store_id || order.store?.id;
    if (!storeId)
      throw new ForbiddenException('A rendeléshez nem tartozik bolt!');
    try {
      await this.storeAccess.validateStoreAccess(
        storeId,
        user,
        'canManageOrders',
      );
    } catch (error) {
      throw new ForbiddenException('Nincs jogosultságod ehhez a rendeléshez!');
    }
  }

  async findAll(user?: StoreActor) {
    this.requireOrderActor(user);
    if (!this.isOrderAdmin(user)) {
      throw new ForbiddenException(
        'A globális rendeléslista csak adminisztrátor számára elérhető!',
      );
    }
    const orders = await this.orderRepository.find({
      relations: ['items', 'store', 'store.owner'],
    });
    return orders.map(orderForManagement);
  }

  private async assertStoreOrderListAccess(
    storeId: string,
    user: StoreActor | undefined,
  ) {
    this.requireOrderActor(user);
    if (typeof storeId !== 'string' || !storeId.trim()) {
      throw new BadRequestException('Hiányzik a bolt azonosítója!');
    }
    if (!this.isOrderAdmin(user)) {
      await this.storeAccess.validateStoreAccess(
        storeId,
        user,
        'canManageOrders',
      );
    }
  }

  async findStoreOrderPage(
    storeId: string,
    user: StoreActor | undefined,
    page: ListPage,
  ) {
    await this.assertStoreOrderListAccess(storeId, user);
    return paginated(
      await this.orderRepository.findAndCount({
        where: { store_id: storeId },
        select: {
          id: true,
          customerName: true,
          customerEmail: true,
          total: true,
          status: true,
          created_at: true,
        },
        order: { created_at: 'DESC', id: 'DESC' },
        skip: page.offset,
        take: page.limit,
      }),
      page,
    );
  }

  async findOrdersByStore(storeId: string, user: StoreActor | undefined) {
    await this.assertStoreOrderListAccess(storeId, user);
    const orders = await this.orderRepository.find({
      where: { store: { id: storeId } },
      order: { created_at: 'DESC' },
      relations: ['items', 'store', 'store.owner'],
    });
    return orders.map(orderForManagement);
  }

  async findCustomerOrderPage(userId: string | undefined, page: ListPage) {
    if (!userId) return paginated([[], 0], page);
    const [orders, total] = await this.orderRepository.findAndCount({
      where: { user_id: userId },
      select: {
        id: true,
        total: true,
        status: true,
        created_at: true,
        store: { id: true, name: true },
      },
      relations: { store: true },
      order: { created_at: 'DESC', id: 'DESC' },
      skip: page.offset,
      take: page.limit,
    });
    return paginated(
      [
        orders.map(({ id, total, status, created_at, store }) => ({
          id,
          total,
          status,
          created_at,
          storeName: store?.name ?? null,
        })),
        total,
      ],
      page,
    );
  }

  async findOrdersByCustomer(userId: string | undefined) {
    if (!userId) return [];
    const orders = await this.orderRepository.find({
      where: { user_id: userId },
      order: { created_at: 'DESC' },
      relations: ['items', 'store'],
    });
    return orders.map(orderForCustomer);
  }

  async findOne(id: string, user: StoreActor | undefined) {
    this.requireOrderActor(user);
    const order = await this.loadOrder(id);
    // A vendégrendelés null azonosítója soha nem jelent tulajdonosi jogot.
    const isCustomer = !!order.user_id && order.user_id === user.userId;
    if (isCustomer && !this.isOrderAdmin(user)) return orderForCustomer(order);
    await this.requireOrderStoreAccess(order, user);
    return orderForManagement(order);
  }

  async update(
    id: string,
    updateOrderDto: UpdateOrderDto,
    user: StoreActor | undefined,
  ) {
    this.requireOrderActor(user);
    const order = await this.loadOrder(id);
    await this.requireOrderStoreAccess(order, user);
    const isAdmin = this.isOrderAdmin(user);
    const previousStatus = order.status;
    const beforeSnapshot = this.extractOrderSnapshot(order);

    const immutableStatuses = ['DELIVERED', 'SHIPPED', 'CANCELLED'];
    if (immutableStatuses.includes(order.status) && !isAdmin) {
      throw new BadRequestException(
        'A már kiszállított vagy lezárt rendeléseket jogszabályi okokból nem lehet utólag módosítani!',
      );
    }

    const changesToSave = validateOrderUpdate(updateOrderDto, order);
    const isStatusChanging =
      changesToSave.status && changesToSave.status !== order.status;

    const touchesBilling = [
      'customerName',
      'customerEmail',
      'city',
      'address',
    ].some((key) => Object.prototype.hasOwnProperty.call(changesToSave, key));
    let conditional: FindOptionsWhere<Order> | undefined;
    if (touchesBilling) {
      // Preserve the original invoice input once invoicing may have started. The
      // dedicated correction endpoint is the only path for known retryable orders.
      const preInvoice =
        order.status === 'PENDING' ||
        (['cash', 'cod'].includes(order.paymentMethod) &&
          ['PROCESSING', 'SHIPPED'].includes(order.status));
      if (
        !preInvoice ||
        order.invoiceAttemptState != null ||
        order.invoiceNumber != null ||
        order.invoiceProviderDocumentId != null ||
        !!order.invoiceDownloadUrl ||
        order.invoiceBillingDetails != null
      ) {
        throw new ConflictException(
          'A számlázáshoz tartozó adat csak az erre szolgáló végponton javítható.',
        );
      }
      // The SQL condition is rechecked under the row lock taken by UPDATE. A
      // concurrent claim/payment/delivery may not be overwritten by a stale read.
      conditional = {
        id,
        store_id: order.store_id || order.store?.id,
        status: order.status,
        paymentMethod: order.paymentMethod,
        invoiceAttemptState: IsNull(),
        invoiceNumber: IsNull(),
        invoiceProviderDocumentId: IsNull(),
        invoiceDownloadUrl: Or(IsNull(), Equal('')),
        invoiceBillingDetails: IsNull(),
      };
    } else if (changesToSave.status !== undefined) {
      conditional = {
        id,
        store_id: order.store_id || order.store?.id,
        status: order.status,
        paymentMethod: order.paymentMethod,
      };
    }
    await auditedTransaction(
      this.dataSource,
      this.auditLogService,
      async (manager, emit) => {
        if (
          isStatusChanging &&
          changesToSave.status === 'CANCELLED' &&
          order.couponId != null
        ) {
          const locked = await manager.findOne(Order, {
            where: { id },
            lock: { mode: 'pessimistic_write' },
          });
          if (
            !locked ||
            locked.store_id !== order.store_id ||
            locked.status !== order.status ||
            locked.paymentMethod !== order.paymentMethod ||
            locked.couponId !== order.couponId
          ) {
            throw new ConflictException('A rendelés időközben megváltozott.');
          }
          const couponReleaseState = await releaseOrderCoupon(
            manager,
            locked,
            'cash-cancellation',
          );
          const updated = await manager.update(Order, conditional!, {
            ...changesToSave,
            couponReleaseState,
          });
          if (updated.affected !== 1)
            throw new ConflictException('A rendelés időközben megváltozott.');
        } else if (conditional) {
          const updated = await manager
            .getRepository(Order)
            .update(conditional, changesToSave);
          if (updated.affected !== 1)
            throw new ConflictException('A rendelés időközben megváltozott.');
        } else {
          await manager.getRepository(Order).update(id, changesToSave);
        }
        const updatedOrder = { ...order, ...changesToSave };
        const afterSnapshot = this.extractOrderSnapshot(updatedOrder);
        const changes = this.buildOrderDiff(
          beforeSnapshot,
          afterSnapshot,
          Object.keys(changesToSave),
        );

        const storeIdForAudit =
          updatedOrder.store?.id || updatedOrder.store_id || null;

        emit({
          user,
          storeId: storeIdForAudit,
          action: isStatusChanging ? 'ORDER_STATUS_CHANGED' : 'ORDER_UPDATED',
          entityType: 'order',
          entityId: updatedOrder.id,
          metadata: {
            ...(isStatusChanging
              ? { previousStatus, newStatus: changesToSave.status }
              : {}),
            updatedFields: Object.keys(changesToSave),
            changes: changes ?? {},
          },
        });
      },
    );
    const updatedOrder = await this.findOne(id, user);
    if (isStatusChanging && updatedOrder.user_id) {
      const storeIdForNotif = updatedOrder.store_id || updatedOrder.store?.id;

      const statusMap = {
        PENDING: 'Függőben',
        PROCESSING: 'Feldolgozás alatt',
        SHIPPED: 'Kiszállítva',
        DELIVERED: 'Kézbesítve',
        CANCELLED: 'Törölve',
      };
      const confirmedStatus = changesToSave.status as keyof typeof statusMap;
      const magyarStatusz = statusMap[confirmedStatus] || confirmedStatus;
      const message = `📦 Rendelés frissítés: A(z) ${updatedOrder.id.substring(0, 8)}... azonosítójú rendelésed új állapota: **${magyarStatusz}**.`;

      await this.notificationService
        .sendToUser(
          updatedOrder.user_id,
          message,
          storeIdForNotif,
          'ORDER_STATUS',
        )
        .catch(() => console.error('A vásárlói értesítés küldése sikertelen.'));
    }

    return updatedOrder;
  }

  // Kizárólag a bolt rendeléskezelője vagy platformadmin indíthatja.
  // Lejárt, ismert PaymentIntent egyeztetése; nincs automatikus új fizetés.
  async reconcilePayment(id: string, user: StoreActor | undefined) {
    this.requireOrderActor(user);
    const order = await this.loadOrder(id);
    await this.requireOrderStoreAccess(order, user);
    if (order.paymentMethod !== 'card' || !order.store_id) {
      throw new BadRequestException(
        'Csak kártyás rendelés fizetése egyeztethető!',
      );
    }
    if (order.status === 'CANCELLED')
      return { orderId: id, state: 'CANCELLED' };
    if (order.status !== 'PENDING')
      return { orderId: id, state: 'ALREADY_PROCESSED' };
    const intentId = order.stripePaymentIntentId;
    const providerKey = order.paymentProviderKey ?? PaymentFactory.legacy;
    if (!PaymentFactory.validIntent(providerKey, intentId)) {
      // Korábbi vagy bizonytalan kísérlet: a hiányzó azonosító NEM bizonyítja,
      // hogy nem történt fizetés. Kézi szolgáltatói egyeztetés szükséges.
      throw new ConflictException(
        'A fizetés azonosítója hiányzik; kézi egyeztetés szükséges!',
      );
    }
    const amount = Number(order.total) * 100;
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new ConflictException('A rendelés fizetési összege érvénytelen!');
    }
    const provider = PaymentFactory.getProvider(providerKey);
    if (!provider.retrievePaymentIntent || !provider.cancelPaymentIntent) {
      throw new ServiceUnavailableException(
        'A fizetési szolgáltató nem támogatja az egyeztetést!',
      );
    }
    let remote: unknown;
    try {
      remote = await provider.retrievePaymentIntent(intentId);
    } catch {
      throw new ServiceUnavailableException(
        'A fizetés állapota nem kérdezhető le; próbáld újra!',
      );
    }
    assertMatchingPaymentIntent(remote, intentId, order.id, amount);
    if (remote.status === 'succeeded') {
      if (remote.amountReceived !== amount)
        throw new ConflictException('A fizetett összeg eltér a rendeléstől!');
      // A sikeres fizetés készletlevonását és számlázását továbbra is a webhook végzi.
      return { orderId: id, state: 'SUCCEEDED_AWAITING_WEBHOOK' };
    }
    const deadline =
      order.paymentAttemptExpiresAt == null
        ? NaN
        : new Date(order.paymentAttemptExpiresAt).getTime();
    if (remote.status !== 'canceled') {
      if (!Number.isFinite(deadline))
        throw new ConflictException('A fizetési határidő ismeretlen!');
      if (deadline > Date.now()) return { orderId: id, state: 'ACTIVE' };
      // Feldolgozás, részleges terhelés és capture esetén nem törlünk foglalást.
      if (
        ![
          'requires_payment_method',
          'requires_confirmation',
          'requires_action',
        ].includes(remote.status) ||
        remote.amountReceived !== 0
      )
        return { orderId: id, state: 'RECONCILIATION_REQUIRED' };
      try {
        remote = await provider.cancelPaymentIntent(intentId);
      } catch {
        throw new ServiceUnavailableException(
          'A megszakítás eredménye bizonytalan; próbáld újra!',
        );
      }
      assertMatchingPaymentIntent(remote, intentId, order.id, amount);
    }
    if (remote.status !== 'canceled' || remote.amountReceived !== 0) {
      throw new ConflictException('A fizetés megszakítása nem igazolt!');
    }
    // A távoli hívás után, rövid adatbázis-tranzakcióban ellenőrizzük ismét az állapotot.
    // A webhook és az egyeztetés ugyanazt a rendelési sort zárolja.
    const changed = await auditedTransaction(
      this.dataSource,
      this.auditLogService,
      async (manager, emit) => {
        const locked = await manager.findOne(Order, {
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        if (
          !locked ||
          locked.store_id !== order.store_id ||
          locked.user_id !== order.user_id ||
          locked.paymentMethod !== 'card' ||
          locked.stripePaymentIntentId !== intentId ||
          (locked.paymentProviderKey ?? PaymentFactory.legacy) !==
            providerKey ||
          Number(locked.total) * 100 !== amount
        ) {
          throw new ConflictException('A rendelés időközben megváltozott!');
        }
        if (locked.status === 'CANCELLED') return false;
        if (locked.status !== 'PENDING')
          throw new ConflictException('A rendelés már nem függőben lévő!');
        await manager.delete(ProductReservation, { session_id: id });
        const couponReleaseState = await releaseOrderCoupon(
          manager,
          locked,
          'verified-card-cancellation',
        );
        const result = await manager.update(Order, id, {
          status: 'CANCELLED',
          ...(couponReleaseState ? { couponReleaseState } : {}),
        });
        if (result.affected !== 1)
          throw new ConflictException('A rendelés nem frissíthető!');
        emit({
          user,
          storeId: order.store_id,
          action: 'ORDER_STATUS_CHANGED',
          entityType: 'order',
          entityId: id,
          metadata: {
            previousStatus: 'PENDING',
            newStatus: 'CANCELLED',
            source: providerKey.replace(/-payment$/, '_reconciliation'),
            paymentIntentId: intentId,
          },
        });
        return true;
      },
    );
    if (changed) {
      if (order.user_id) {
        try {
          await this.notificationService.sendToUser(
            order.user_id,
            `A(z) ${id.substring(0, 8)}... rendelés fizetése megszakadt.`,
            order.store_id,
            'ORDER_STATUS',
          );
        } catch {
          /* A tranzakciót nem vonjuk vissza. */
        }
      }
    }
    return { orderId: id, state: 'CANCELLED' };
  }

  async remove(id: string, user: StoreActor | undefined) {
    this.requireOrderActor(user);
    const order = await this.loadOrder(id);
    await this.requireOrderStoreAccess(order, user);
    // A kártyás rendelés a fizetési szolgáltatóval való egyeztetéshez szükséges.
    // Még a lezárt vagy visszavont rendelés is pénzügyi nyilvántartás része lehet.
    if (order.paymentMethod === 'card') {
      throw new ConflictException(
        'Kártyás rendelés nem törölhető. Fizetési egyeztetés szükséges!',
      );
    }
    if (order.invoiceAttemptState != null || order.invoiceNumber != null) {
      throw new ConflictException(
        'Számlázással érintett rendelés nem törölhető!',
      );
    }
    const isAdmin = this.isOrderAdmin(user);

    const immutableStatuses = ['DELIVERED', 'SHIPPED', 'COMPLETED'];
    if (immutableStatuses.includes(order.status) && !isAdmin) {
      throw new BadRequestException(
        'A sikeresen lezárt rendeléseket nem lehet törölni, mert meg kell őrizni az adóügyi nyilvántartáshoz!',
      );
    }

    const storeIdForAudit = order.store_id || order.store?.id || null;
    const deletedSnapshot = {
      id: order.id,
      status: order.status,
      total: Number(order.total),
      customerEmail: order.customerEmail ?? null,
      customerName: order.customerName ?? null,
      couponCode: order.couponCode ?? null,
    };

    // Egy konkurens kézbesítés/számlázás időközben megváltoztathatta a sort.
    if (!storeIdForAudit)
      throw new ConflictException('A rendelés boltja nem azonosítható!');
    const criteria = {
      id,
      store_id: storeIdForAudit,
      status: order.status,
      invoiceAttemptState: IsNull(),
      invoiceNumber: IsNull(),
    };
    // Completed/fulfilled orders keep historical consumption even if an admin
    // deletes them under the existing policy. Only pre-fulfillment deletion releases.
    return auditedTransaction(
      this.dataSource,
      this.auditLogService,
      async (manager, emit) => {
        const deleteResult =
          order.couponId != null &&
          ['PENDING', 'PROCESSING'].includes(order.status)
            ? await (async () => {
                const locked = await manager.findOne(Order, {
                  where: { id },
                  lock: { mode: 'pessimistic_write' },
                });
                if (
                  !locked ||
                  locked.store_id !== storeIdForAudit ||
                  locked.status !== order.status ||
                  locked.paymentMethod !== order.paymentMethod ||
                  locked.couponId !== order.couponId
                ) {
                  throw new ConflictException(
                    'A rendelés időközben megváltozott!',
                  );
                }
                await releaseOrderCoupon(manager, locked, 'cash-cancellation');
                const deleted = await manager.delete(Order, criteria);
                if (deleted.affected !== 1)
                  throw new ConflictException(
                    'A rendelés időközben megváltozott!',
                  );
                return deleted;
              })()
            : await manager.getRepository(Order).delete(criteria);
        if (deleteResult.affected !== 1)
          throw new ConflictException('A rendelés időközben megváltozott!');

        emit({
          user,
          storeId: storeIdForAudit,
          action: 'ORDER_DELETED',
          entityType: 'order',
          entityId: order.id,
          metadata: {
            deletedSnapshot,
          },
        });
        return deleteResult;
      },
    );
  }
}
