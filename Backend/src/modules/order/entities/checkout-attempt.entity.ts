import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

// A kulcs és a kérés lenyomata nem része a rendelési válasznak.
// Szándékosan nincs törlő FK: egy törölt rendelés újraküldése se hozzon létre újat.
@Entity('checkout_attempts')
export class CheckoutAttempt {
  @PrimaryColumn({ name: 'key_hash', type: 'varchar', length: 64 })
  keyHash!: string;

  @Column({ name: 'request_hash', type: 'varchar', length: 64 })
  requestHash!: string;

  @Column({ name: 'order_id', type: 'uuid' })
  orderId!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
