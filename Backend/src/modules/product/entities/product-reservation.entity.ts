import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { Product } from '../../product/entities/product.entity';
// Importáld a User vagy Session entitást, ha szükséges

@Entity('product_reservations')
export class ProductReservation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  quantity: number;

  @Column()
  session_id: string; // Pl. a Stripe Checkout Session ID-ja, vagy a vásárló sessionje

  // Meddig él a foglalás? (Pl. most + 15 perc)
  @Column({ type: 'timestamp' })
  expires_at: Date;

  @CreateDateColumn()
  created_at: Date;

  @ManyToOne(() => Product, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'product_id' })
  product: Product;
}
