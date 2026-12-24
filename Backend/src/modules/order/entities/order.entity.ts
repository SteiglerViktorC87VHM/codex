import type { InvoiceBillingDetails } from '../../billing/invoice-billing-details';
import {
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  Index,
  ManyToOne,
  JoinColumn,
  OneToMany,
} from 'typeorm';
import { Entity } from 'typeorm/decorator/entity/Entity';
import { Store } from 'src/modules/store/entities/store.entity';
import { OrderItem } from './order-item.entity';
import { WebhookEvent } from 'src/modules/webhook-event/entities/webhook-event.entity';

@Entity('orders')
@Index('IDX_orders_store_id', ['store_id'])
export class Order {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  store_id!: string;

  @Column({ type: 'uuid', nullable: true })
  user_id!: string;

  @Column({ type: 'varchar', nullable: true })
  customerName!: string;

  @Column({ type: 'varchar', nullable: true })
  customerEmail!: string;

  @Column({ type: 'varchar', nullable: true })
  city!: string;

  @Column({ type: 'varchar', nullable: true })
  address!: string;

  @Column({ type: 'varchar', default: 'cash' })
  paymentMethod!: string;

  // Tartós fizetésindítási határidő; lejárat után egyeztetés szükséges.
  @Column({
    name: 'payment_attempt_expires_at',
    type: 'timestamptz',
    nullable: true,
  })
  paymentAttemptExpiresAt?: Date | null;

  @Column({
    name: 'payment_provider_key',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  paymentProviderKey?: string | null;

  // A külső fizetés tartós azonosítója, nem a kliens fizetési titka.
  @Index('UQ_orders_stripe_payment_intent_id', { unique: true })
  @Column({
    name: 'stripe_payment_intent_id',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  stripePaymentIntentId?: string | null;

  @Column({ type: 'varchar', nullable: true })
  phone!: string;

  @Column({ nullable: true })
  tracking_code!: string;

  @Column({ nullable: true })
  tracker_id!: string;

  @Column({
    type: 'enum',
    enum: ['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED'],
    default: 'PENDING',
  })
  status!: string;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  total!: number;

  // Null: régi/ismeretlen számlázási állapot, automatikusan nem indítható.
  @Column({
    name: 'invoice_attempt_state',
    type: 'varchar',
    length: 32,
    nullable: true,
  })
  invoiceAttemptState?:
    | 'READY'
    | 'IN_FLIGHT'
    | 'RETRYABLE'
    | 'RECONCILIATION_REQUIRED'
    | 'ISSUED'
    | null;

  @Column({
    name: 'invoice_payment_method',
    type: 'varchar',
    length: 24,
    nullable: true,
  })
  invoicePaymentMethod?: string | null;

  @Column({
    name: 'invoice_attempt_started_at',
    type: 'timestamptz',
    nullable: true,
  })
  invoiceAttemptStartedAt?: Date | null;

  // Configuration fingerprint: never returned by ordinary order queries.
  @Column({
    name: 'invoice_attempt_binding',
    type: 'varchar',
    length: 64,
    nullable: true,
    select: false,
  })
  invoiceAttemptBinding?: string | null;

  @Column({
    name: 'invoice_provider_document_id',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  invoiceProviderDocumentId?: string | null;

  @Column({ name: 'shipping_zip', type: 'varchar', length: 4, nullable: true })
  shippingZip?: string | null;

  // Separate pre-issuance billing correction; shipping data remains unchanged.
  @Column({ name: 'invoice_billing_details', type: 'jsonb', nullable: true })
  invoiceBillingDetails?: InvoiceBillingDetails | null;

  @Column({ nullable: true })
  invoiceNumber!: string;

  @Column({ nullable: true })
  invoiceDownloadUrl!: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  couponCode?: string | null;

  // Immutable identity snapshot, deliberately no FK: deleting/recreating a code
  // must never redirect a historical redemption to a different coupon.
  @Column({ name: 'coupon_id', type: 'uuid', nullable: true })
  couponId?: string | null;

  @Column({
    name: 'coupon_release_state',
    type: 'varchar',
    length: 16,
    nullable: true,
  })
  couponReleaseState?: 'RELEASED' | 'UNAVAILABLE' | null;

  @Column({ type: 'decimal', precision: 10, scale: 2, default: 0 })
  discountAmount!: number;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at!: Date;

  // Kapcsolatok
  @ManyToOne(() => Store, (store) => store.orders, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'store_id' })
  store!: Store;

  @OneToMany(() => OrderItem, (item) => item.order, { cascade: true })
  items!: OrderItem[];

  @OneToMany(() => WebhookEvent, (webhookEvent) => webhookEvent.order)
  webhookEvents!: WebhookEvent[];
}
