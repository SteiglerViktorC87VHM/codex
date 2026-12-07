import { effectiveBillingDetails } from './invoice-billing-details';
import {
  Injectable,
  Logger,
  ConflictException,
  NotFoundException,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull } from 'typeorm';
import { InvoiceFactory } from './invoice.factory';
import { InstalledPluginService } from '../installed-plugin/installed-plugin.service';
import { NotificationService } from '../notification/notification.service';
import { Order } from '../order/entities/order.entity';
import {
  InvoiceAttemptError,
  InvoiceConfig,
  InvoiceResult,
  canDispatchInvoice,
} from './invoice.interface';

import {
  invoiceAttemptBinding,
  invoiceDocumentId,
} from './invoice-attempt-binding';

function invoiceConfig(
  config: Record<string, unknown> | null,
): InvoiceConfig | undefined {
  if (!config || typeof config.apiKey !== 'string' || !config.apiKey.trim())
    return;
  const { apiKey, blockId, ...options } = config;
  if (
    blockId !== undefined &&
    typeof blockId !== 'number' &&
    typeof blockId !== 'string'
  )
    return;
  return { ...options, apiKey, blockId };
}

@Injectable()
export class InvoiceService {
  private readonly logger = new Logger(InvoiceService.name);

  constructor(
    private readonly invoiceFactory: InvoiceFactory,
    private readonly pluginService: InstalledPluginService,
    private readonly notificationService: NotificationService,
    @InjectRepository(Order) private readonly orders: Repository<Order>,
  ) {}

  // Csak a tranzakcióban előkészített, ismert állapotú rendelést számlázzuk.
  // A korábbi argumentumokat megtartjuk a hívók kompatibilitása miatt, de
  // a számlázási adatok kizárólag a mentett rendelésből származnak.
  async processInvoicingForOrder(
    storeId: string,
    orderData: unknown,
    _customerData: unknown,
  ): Promise<InvoiceResult | null> {
    const id =
      orderData !== null && typeof orderData === 'object' && 'id' in orderData
        ? orderData.id
        : undefined;
    if (
      typeof id !== 'string' ||
      !id ||
      typeof storeId !== 'string' ||
      !storeId
    )
      return null;
    const order = await this.orders.manager.transaction(async (manager) => {
      const locked = await manager.findOne(Order, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked || locked.store_id !== storeId || !canDispatchInvoice(locked))
        return null;
      const snapshot = await manager.findOne(Order, {
        where: { id },
        relations: ['items'],
      });
      if (!snapshot || snapshot.store_id !== storeId) return null;
      const claim = await manager.update(Order, id, {
        invoiceAttemptState: 'IN_FLIGHT',
        invoiceAttemptStartedAt: new Date(),
        invoiceAttemptBinding: null,
      });
      if (claim.affected !== 1)
        throw new Error('A számlázási kísérlet nem rögzíthető.');
      return snapshot;
    });
    if (!order) return null;

    // A külső hívás csak a claim commitja után indul. Egy félbeszakadt
    // IN_FLIGHT állapot SOHA nem válik automatikusan újrapróbálhatóvá.
    const finish = async (
      changes: Partial<
        Pick<
          Order,
          | 'invoiceAttemptState'
          | 'invoiceNumber'
          | 'invoiceDownloadUrl'
          | 'invoiceProviderDocumentId'
        >
      >,
    ) => {
      const result = await this.orders.update(
        {
          id,
          store_id: storeId,
          invoiceAttemptState: 'IN_FLIGHT',
          invoiceNumber: IsNull(),
        },
        changes,
      );
      if (result.affected !== 1)
        throw new Error('A számlázási eredmény nem rögzíthető.');
    };
    let dispatched = false;
    let providerReturned = false;
    let knownDocumentId: string | undefined;
    try {
      const plugins = await this.pluginService.findAllByStore(storeId);
      const active = plugins.filter(
        (ip) => ip.plugin?.category === 'invoice' && ip.enabled === true,
      );
      if (!active.length) {
        await finish({ invoiceAttemptState: 'RETRYABLE' });
        return null;
      }
      const config =
        active.length === 1 ? invoiceConfig(active[0].config) : undefined;
      if (!config) throw new InvoiceAttemptError('SAFE_TO_RETRY');
      const identifier = active[0].plugin.identifier;
      const provider = this.invoiceFactory.getProvider(identifier);
      const binding = invoiceAttemptBinding(storeId, identifier, config);
      // The provider credential is bound durably before any external request.
      // A different provider without lookup support cannot be reconciled automatically.
      if (identifier === 'billingo-invoice' && !binding)
        throw new InvoiceAttemptError('SAFE_TO_RETRY');
      if (binding) {
        await this.orders.manager.transaction(async (manager) => {
          const saved = await manager.update(
            Order,
            { id, store_id: storeId, invoiceAttemptState: 'IN_FLIGHT' },
            { invoiceAttemptBinding: binding },
          );
          if (saved.affected !== 1)
            throw new Error('A számlázási konfiguráció nem rögzíthető.');
        });
      }
      const customer =
        order.invoiceBillingDetails == null
          ? {
              name: order.customerName,
              email: order.customerEmail,
              postCode: order.shippingZip,
              city: order.city,
              address: order.address,
            }
          : effectiveBillingDetails(order);
      dispatched = true;
      const result = await provider.generateInvoice(
        { ...order, paymentMethod: order.invoicePaymentMethod },
        customer,
        config,
      );
      providerReturned = true;
      if (
        typeof result?.invoiceNumber !== 'string' ||
        !result.invoiceNumber.trim() ||
        result.invoiceNumber.length > 255 ||
        typeof result.providerDocumentId !== 'string' ||
        !/^[1-9][0-9]*$/.test(result.providerDocumentId) ||
        result.providerDocumentId.length > 64
      ) {
        throw new InvoiceAttemptError('RECONCILIATION_REQUIRED');
      }
      // A hivatkozás és az állapot egyetlen feltételes írásban rögzül.
      const downloadUrl =
        typeof result.downloadUrl === 'string' &&
        /^https:\/\//i.test(result.downloadUrl)
          ? result.downloadUrl
          : '';
      knownDocumentId = result.providerDocumentId;
      const issued = {
        invoiceAttemptState: 'ISSUED' as const,
        invoiceNumber: result.invoiceNumber,
        invoiceDownloadUrl: downloadUrl,
        invoiceProviderDocumentId: knownDocumentId,
      };
      // Egy átmeneti helyi íráshibánál csak az adatbázisírást ismételjük.
      try {
        await finish(issued);
      } catch {
        await finish(issued);
      }
      return { ...result, downloadUrl };
    } catch (error) {
      const safe =
        !dispatched ||
        (!providerReturned &&
          error instanceof InvoiceAttemptError &&
          error.disposition === 'SAFE_TO_RETRY');
      try {
        await finish({
          invoiceAttemptState: safe ? 'RETRYABLE' : 'RECONCILIATION_REQUIRED',
          ...(knownDocumentId
            ? { invoiceProviderDocumentId: knownDocumentId }
            : {}),
        });
      } catch {
        // Bizonytalan helyi commit esetén az IN_FLIGHT/ISSUED állapotot nem írjuk felül vakon.
        this.logger.error(
          'A számlázási állapot mentése nem igazolható; egyeztetés szükséges.',
        );
      }
      this.logger.warn(
        safe
          ? 'Számlakiállítás előtt megszakadt művelet.'
          : 'Bizonytalan számlázási eredmény; egyeztetés szükséges.',
      );
      try {
        await this.notificationService.sendToStores(
          [storeId],
          `Számlázási probléma a(z) ${id} rendelésnél. Ellenőrizd a mentett számlázási állapotot!`,
        );
      } catch {
        this.logger.warn('Számlázási értesítés sikertelen.');
      }
      // A provider nyers válaszát, API-kulcsát és személyes adatait nem adjuk tovább.
      throw new InvoiceAttemptError(
        safe ? 'SAFE_TO_RETRY' : 'RECONCILIATION_REQUIRED',
      );
    }
  }

  // Never creates a document and never changes an unknown outcome to RETRYABLE.
  async reconcileExistingInvoice(
    storeId: string,
    id: string,
    candidate?: unknown,
  ): Promise<void> {
    if (candidate !== undefined && !invoiceDocumentId(candidate))
      throw new BadRequestException('Érvénytelen dokumentumazonosító.');
    const select = {
      id: true,
      store_id: true,
      status: true,
      paymentMethod: true,
      total: true,
      invoiceAttemptState: true,
      invoicePaymentMethod: true,
      invoiceAttemptBinding: true,
      invoiceNumber: true,
      invoiceProviderDocumentId: true,
      invoiceDownloadUrl: true,
    } as const;
    const order = await this.orders.findOne({ where: { id }, select });
    if (!order || order.store_id !== storeId)
      throw new NotFoundException('A rendelés nem található.');
    const documentId = candidate ?? order.invoiceProviderDocumentId;
    if (!invoiceDocumentId(documentId))
      throw new BadRequestException('Dokumentumazonosító szükséges.');
    if (
      order.invoiceProviderDocumentId != null &&
      order.invoiceProviderDocumentId !== documentId
    )
      throw new ConflictException('Eltérő dokumentumazonosító.');
    if (
      order.invoiceAttemptState === 'ISSUED' &&
      order.invoiceProviderDocumentId === documentId &&
      order.invoiceNumber?.trim()
    )
      return;
    const eligible = (o: Order) =>
      o.paymentMethod === 'card'
        ? ['PROCESSING', 'SHIPPED', 'DELIVERED'].includes(o.status) &&
          o.invoicePaymentMethod === 'online_bankcard'
        : ['cash', 'cod'].includes(o.paymentMethod) &&
          o.status === 'DELIVERED' &&
          ['cash', 'bankcard'].includes(o.invoicePaymentMethod ?? '');
    // IN_FLIGHT may still have an active writer; legacy/unbound attempts are not recoverable by this endpoint.
    if (
      order.invoiceAttemptState !== 'RECONCILIATION_REQUIRED' ||
      !eligible(order) ||
      !order.invoiceAttemptBinding ||
      !/^[a-f0-9]{64}$/.test(order.invoiceAttemptBinding)
    ) {
      throw new ConflictException(
        'A számlázási kísérlet nem egyeztethető automatikusan.',
      );
    }
    let result: InvoiceResult | null;
    try {
      const active = (await this.pluginService.findAllByStore(storeId)).filter(
        (ip) => ip.enabled === true && ip.plugin?.category === 'invoice',
      );
      const config =
        active.length === 1 ? invoiceConfig(active[0].config) : undefined;
      if (!config)
        throw new ConflictException('A számlázó konfiguráció nem igazolható.');
      const identifier = active[0].plugin.identifier;
      if (
        invoiceAttemptBinding(storeId, identifier, config) !==
        order.invoiceAttemptBinding
      )
        throw new ConflictException('A számlázó konfiguráció megváltozott.');
      const provider = this.invoiceFactory.getProvider(identifier);
      if (!provider.retrieveInvoice)
        throw new ConflictException('A számlázó egyeztetése nem támogatott.');
      result = await provider.retrieveInvoice(
        documentId,
        {
          orderId: id,
          total: order.total,
          paymentMethod: order.invoicePaymentMethod!,
        },
        config,
      );
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      throw new ServiceUnavailableException(
        'A számlázó dokumentuma nem ellenőrizhető.',
      );
    }
    if (
      !result ||
      result.providerDocumentId !== documentId ||
      typeof result.invoiceNumber !== 'string' ||
      !result.invoiceNumber.trim() ||
      result.invoiceNumber.length > 255 ||
      (order.invoiceNumber != null &&
        order.invoiceNumber !== result.invoiceNumber)
    ) {
      throw new ConflictException(
        'A számlázó adatai nem igazolják a rendelés számláját.',
      );
    }
    const confirmedNumber = result.invoiceNumber;
    try {
      await this.orders.manager.transaction(async (manager) => {
        const locked = await manager.findOne(Order, {
          where: { id },
          select,
          lock: { mode: 'pessimistic_write' },
        });
        if (
          !locked ||
          locked.store_id !== storeId ||
          locked.invoiceAttemptBinding !== order.invoiceAttemptBinding
        )
          throw new ConflictException('A rendelés megváltozott.');
        if (
          locked.invoiceAttemptState === 'ISSUED' &&
          locked.invoiceProviderDocumentId === documentId &&
          locked.invoiceNumber === confirmedNumber
        )
          return;
        if (
          locked.invoiceAttemptState !== 'RECONCILIATION_REQUIRED' ||
          !eligible(locked) ||
          String(locked.total) !== String(order.total) ||
          locked.invoicePaymentMethod !== order.invoicePaymentMethod ||
          locked.paymentMethod !== order.paymentMethod ||
          locked.invoiceProviderDocumentId !==
            order.invoiceProviderDocumentId ||
          locked.invoiceNumber !== order.invoiceNumber ||
          locked.invoiceDownloadUrl !== order.invoiceDownloadUrl
        )
          throw new ConflictException('A rendelés megváltozott.');
        const updated = await manager.update(Order, id, {
          invoiceAttemptState: 'ISSUED',
          invoiceNumber: confirmedNumber,
          invoiceProviderDocumentId: documentId,
          invoiceDownloadUrl: '',
        });
        if (updated.affected !== 1) throw new Error();
      });
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      throw new ServiceUnavailableException(
        'A számlázási eredmény mentése nem igazolható.',
      );
    }
  }
}
