import {
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

import { Category } from 'src/modules/category/entities/category.entity';
import { Store } from 'src/modules/store/entities/store.entity';

@Entity('products')
@Index('IDX_products_store_id', ['storeId'])
@Index('IDX_products_store_name_id', ['storeId', 'name', 'id'])
export class Product {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column('decimal', { precision: 10, scale: 2 })
  price!: number;

  // Akció előtti / eredeti ár (áthúzva jelenik meg, ha nagyobb mint a price)
  @Column('decimal', { precision: 10, scale: 2, nullable: true })
  compareAtPrice!: number | null;

  @Column({ default: 0 })
  stock!: number;

  // Rövid összefoglaló a kártyákra és a cím alá
  @Column({ type: 'varchar', length: 300, nullable: true })
  shortDescription!: string | null;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  // Főkép URL
  @Column({ type: 'text', nullable: true })
  imageUrl!: string | null;

  // További galéria képek URL-jei
  @Column({ type: 'jsonb', default: () => "'[]'" })
  images!: string[];

  // Cikkszám (SKU) és márka
  @Column({ type: 'varchar', length: 100, nullable: true })
  sku!: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  brand!: string | null;

  // Súly (kg-ban, szállításhoz)
  @Column('decimal', { precision: 8, scale: 3, nullable: true })
  weight!: number | null;

  // Egyedi műszaki/termék specifikációk, pl. { "Szín": "Fekete", "Garancia": "2 év" }
  @Column({ type: 'jsonb', default: () => "'{}'" })
  specifications!: Record<string, string>;

  @Column({ type: 'uuid' })
  storeId!: string;

  @ManyToOne(() => Store, (store) => store.products, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'storeId' })
  store!: Store;

  @Column({ type: 'uuid' })
  categoryId!: string;

  @ManyToOne(() => Category, (category) => category.products)
  @JoinColumn({ name: 'categoryId' })
  category!: Category;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;

  @Column('decimal', { precision: 3, scale: 2, default: 0 })
  averageRating!: number;

  @Column({ type: 'int', default: 0 })
  reviewCount!: number;
}
