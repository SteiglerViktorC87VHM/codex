import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Index,
} from 'typeorm';
import { Product } from 'src/modules/product/entities/product.entity';
import { Store } from 'src/modules/store/entities/store.entity';
import { User } from 'src/modules/user/entities/user.entity';

@Entity('reviews')
@Index(['productId', 'userId'], { unique: true, where: '"deletedAt" IS NULL' })
export class Review {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  productId: string;

  @ManyToOne(() => Product, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'productId' })
  product: Product;

  @Column({ type: 'uuid' })
  storeId: string;

  @ManyToOne(() => Store, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'storeId' })
  store: Store;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ type: 'int' })
  rating: number; // 1 - 5

  @Column({ type: 'varchar', length: 150, nullable: true })
  title: string | null;

  @Column({ type: 'text', nullable: true })
  comment: string | null;

  @Column({ type: 'boolean', default: false })
  isVerifiedPurchase: boolean;

  // Bolt válasza
  @Column({ type: 'text', nullable: true })
  storeReply: string | null;

  @Column({ type: 'uuid', nullable: true })
  storeReplyByUserId: string | null;

  @Column({ type: 'timestamp', nullable: true })
  storeReplyAt: Date | null;

  // Moderációs jelzés (bolt staff jelenti -> admin dönt)
  @Column({ type: 'boolean', default: false })
  isFlagged: boolean;

  @Column({ type: 'varchar', length: 500, nullable: true })
  flagReason: string | null;

  @Column({ type: 'uuid', nullable: true })
  flaggedByUserId: string | null;

  @Column({ type: 'timestamp', nullable: true })
  flaggedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  deletedByUserId: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @DeleteDateColumn()
  deletedAt: Date | null;
}
