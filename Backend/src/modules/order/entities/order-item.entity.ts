import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Order } from './order.entity';
import { Product } from '../../product/entities/product.entity';

@Entity('order_items')
@Index('IDX_order_items_order_id', ['order_id'])
export class OrderItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  order_id: string;

  @Column({ type: 'uuid', nullable: true }) // Legyen nullable, ha a terméket esetleg törlik!
  product_id: string;

  // --- ÚJ MEZŐ: A TERMÉKNÉV PILLANATKÉPE ---
  @Column({ type: 'varchar' })
  product_name: string;

  @Column({ type: 'int' })
  quantity: number;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  unit_price: number;

  // Null: korábbi rendelés, a kedvezmény tételszintű hatóköre nem ismert.
  @Column({ name: 'invoice_eligible_units', type: 'int', nullable: true })
  invoiceEligibleUnits?: number | null;

  @ManyToOne(() => Order, (order) => order.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_id' })
  order: Order;

  // Itt a CASCADE helyett SET NULL-t érdemes használni (ha a TypeORM engedi),
  // hogy ha a bolttulajdonos törli a terméket, a rendelési tétel NE tűnjön el!
  @ManyToOne(() => Product, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'product_id' })
  product: Product;
}
