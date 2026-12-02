import { AuditLog } from '../audit-log/entities/audit-log.entity';
import { changedBillingFields, effectiveBillingDetails, parseBillingCorrection } from './invoice-billing-details';
import { Injectable, ForbiddenException, NotFoundException, ConflictException, ServiceUnavailableException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Order } from '../order/entities/order.entity';
import { StoreAccessService } from '../store-team/store-access.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { InvoiceService } from './invoice.service';
import { InvoiceAttemptError, canDispatchInvoice } from './invoice.interface';

@Injectable()
export class InvoiceRecoveryService {
  private readonly logger = new Logger(InvoiceRecoveryService.name);

  constructor(
    @InjectRepository(Order) private readonly orders: Repository<Order>,
    private readonly team: StoreAccessService,
    private readonly invoices: InvoiceService,
    private readonly audit: AuditLogService,
  ) {}

  // Neither customer ownership nor a client-supplied storeId grants invoice permissions.
  private async authorizedOrder(id: string, actor: any): Promise<Order> {
    if (typeof actor?.userId !== 'string' || !actor.userId.trim()) {
      throw new ForbiddenException('A számlázási művelethez hitelesített felhasználó szükséges.');
    }
    const order = await this.orders.findOne({ where: { id }, select: {
      id: true, store_id: true, status: true, paymentMethod: true,
      invoiceAttemptState: true, invoicePaymentMethod: true, invoiceNumber: true,
      invoiceProviderDocumentId: true, invoiceDownloadUrl: true,
      customerName: true, customerEmail: true, shippingZip: true, city: true, address: true, invoiceBillingDetails: true,
    } });
    if (!order) throw new NotFoundException('A rendelés nem található.');
    if (!order.store_id) throw new ForbiddenException('A rendeléshez nem tartozik bolt.');
    const admin = typeof actor.role === 'string' && actor.role.toLowerCase() === 'admin';
    if (!admin) {
      try {
        if (await this.team.validateStoreAccess(order.store_id, actor, 'canManageOrders') !== true) {
          throw new ForbiddenException();
        }
      } catch {
        throw new ForbiddenException('Nincs jogosultságod a rendelés számlázásához.');
      }
    }
    return order;
  }

  private view(order: Order) {
    const retryAllowed = canDispatchInvoice(order);
    const state = order.invoiceAttemptState;
    const validNumber = typeof order.invoiceNumber === 'string' && order.invoiceNumber.trim().length > 0;
    const validDocument = typeof order.invoiceProviderDocumentId === 'string' && /^[1-9][0-9]*$/.test(order.invoiceProviderDocumentId);
    // A régi vagy ellentmondó állapotot soha nem minősítjük biztonságosan újrapróbálhatónak.
    const issued = state === 'ISSUED' && validNumber && validDocument;
    const known = ['READY', 'RETRYABLE', 'IN_FLIGHT', 'RECONCILIATION_REQUIRED', 'ISSUED'].includes(state ?? '');
    const requiresReconciliation = !issued && (state === 'IN_FLIGHT' || state === 'RECONCILIATION_REQUIRED' ||
      state === 'ISSUED' || !known || order.invoiceNumber != null || order.invoiceProviderDocumentId != null || !!order.invoiceDownloadUrl);
    return {
      orderId: order.id,
      state: known ? state : 'UNKNOWN',
      retryAllowed,
      requiresReconciliation,
      invoiceNumber: validNumber ? order.invoiceNumber : null,
      providerDocumentId: validDocument ? order.invoiceProviderDocumentId : null,
    };
  }

  async getStatus(id: string, actor: any) {
    return this.view(await this.authorizedOrder(id, actor));
  }

  async retry(id: string, actor: any) {
    const order = await this.authorizedOrder(id, actor);
    const before = this.view(order);
    if (before.state === 'ISSUED' && !before.requiresReconciliation) return before;
    if (!before.retryAllowed) {
      throw new ConflictException('Ebben a számlázási állapotban nem indítható új számlakiállítás.');
    }
    // AuditLogService jelenleg best-effort; ez a felhasználói kérés naplója,
    // nem a számlakiállítás sikerét igazoló rekord.
    try {
      await this.audit.record({ user: actor, storeId: order.store_id, action: 'INVOICE_RETRY_REQUESTED',
        entityType: 'order', entityId: order.id, metadata: { previousState: before.state } });
    } catch { this.logger.warn('A számlázási újrapróbálkozás naplózása sikertelen.'); }
    try {
      // A valódi szolgáltatás ismét ellenőrzi az állapotot és a boltot a sorzár alatt.
      // Nem továbbítunk a kérésből számlázási adatot vagy szolgáltatói konfigurációt.
      await this.invoices.processInvoicingForOrder(order.store_id, { id: order.id }, undefined);
    } catch (error) {
      if (!(error instanceof InvoiceAttemptError)) {
        throw new ServiceUnavailableException('A számlázási művelet eredménye nem igazolható. Ellenőrizd az állapotot.');
      }
      // Az ismert számlázási hiba után is a tartós állapot a mérvadó, nem a kivétel szövege.
    }
    return this.getStatus(id, actor);
  }

  async reconcile(id: string, actor: any, documentId?: unknown) {
    const order = await this.authorizedOrder(id, actor);
    try {
      await this.audit.record({ user: actor, storeId: order.store_id, action: 'INVOICE_RECONCILIATION_REQUESTED',
        entityType: 'order', entityId: order.id, metadata: { previousState: order.invoiceAttemptState } });
    } catch { this.logger.warn('A számlázási egyeztetés naplózása sikertelen.'); }
    await this.invoices.reconcileExistingInvoice(order.store_id, order.id, documentId);
    return this.getStatus(id, actor);
  }

  async getBillingDetails(id: string, actor: any) {
    const order = await this.authorizedOrder(id, actor);
    return { orderId: order.id, canEdit: canDispatchInvoice(order), details: effectiveBillingDetails(order) };
  }

  async correctBillingDetails(id: string, actor: any, body: unknown) {
    const order = await this.authorizedOrder(id, actor);
    const input = parseBillingCorrection(body);
    if (!canDispatchInvoice(order)) throw new ConflictException('A számlázási adatok ebben az állapotban nem javíthatók.');
    try {
      return await this.orders.manager.transaction(async manager => {
        const locked = await manager.findOne(Order, { where: { id }, lock: { mode: 'pessimistic_write' } });
        if (!locked || locked.store_id !== order.store_id || !canDispatchInvoice(locked)) {
          throw new ConflictException('A rendelés számlázási állapota megváltozott.');
        }
        const current = effectiveBillingDetails(locked);
        if (changedBillingFields(current, input.expected).length) throw new ConflictException('A számlázási adatok időközben megváltoztak.');
        const changed = changedBillingFields(current, input.details);
        if (changed.length) {
          const saved = await manager.update(Order, id, { invoiceBillingDetails: input.details });
          if (saved.affected !== 1) throw new Error('A módosítás nem rögzíthető.');
          // Mandatory, same-transaction audit: no raw personal values or free-text reason.
          await manager.insert(AuditLog, { actorUserId: actor.userId, actorRole: typeof actor.role === 'string' ? actor.role.slice(0,32) : null,
            storeId: locked.store_id, action: 'INVOICE_BILLING_DETAILS_CORRECTED', entityType: 'order', entityId: id,
            metadata: { fields: changed, reason: input.reason, previousState: locked.invoiceAttemptState } as AuditLog['metadata'], ipAddress: null });
        }
        return { orderId: id, canEdit: true, details: input.details };
      });
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      throw new ServiceUnavailableException('A számlázási adatok mentése nem igazolható.');
    }
  }

}
