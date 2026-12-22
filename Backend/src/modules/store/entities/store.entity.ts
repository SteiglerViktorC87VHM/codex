import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  OneToMany,
  ManyToOne,
  OneToOne,
} from 'typeorm';
import { Category } from 'src/modules/category/entities/category.entity';
import { User } from 'src/modules/user/entities/user.entity';
import { Page } from 'src/modules/page/entities/page.entity';
import { Order } from 'src/modules/order/entities/order.entity';
import { InstalledPlugin } from 'src/modules/installed-plugin/entities/installed-plugin.entity';
import { Product } from 'src/modules/product/entities/product.entity';
import { StoreConfig } from './store-config';
import { StoreMember } from '../../store-team/entities/store-member.entity';

@Entity('stores')
export class Store {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ unique: true })
  name!: string;

  @Column({ nullable: true })
  description!: string;

  @Column({ unique: true })
  slug!: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @Column({ nullable: true })
  stripe_account_id!: string;

  @Column({ type: 'timestamp', nullable: true })
  last_marketing_sent_at?: Date;

  @OneToMany(() => Category, (category) => category.store)
  categories!: Category[];

  @ManyToOne(() => User, (user) => user.stores, { nullable: false })
  owner!: User;

  @OneToMany(() => Page, (page) => page.store)
  pages!: Page[];

  @OneToMany(() => Order, (order) => order.store)
  orders!: Order[];

  @OneToMany(() => InstalledPlugin, (installedPlugin) => installedPlugin.store)
  installedPlugins!: InstalledPlugin[];

  @OneToMany(() => Product, (product) => product.store)
  products!: Product[];

  @OneToOne(() => StoreConfig, (config) => config.store, { cascade: true })
  config!: StoreConfig;

  @OneToMany(() => StoreMember, (member) => member.store)
  members!: StoreMember[];
}
