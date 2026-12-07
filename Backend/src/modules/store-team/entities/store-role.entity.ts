import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  OneToMany,
  CreateDateColumn,
} from 'typeorm';
import { Store } from '../../store/entities/store.entity';
import { StoreMember } from './store-member.entity';

@Entity()
export class StoreRole {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string; // A rang neve, pl. "Rendeléskezelő"

  @Column({ nullable: true })
  description!: string;

  // A bolt, amihez ez a rang tartozik
  @ManyToOne(() => Store, { onDelete: 'CASCADE' })
  store!: Store;

  // --- GRANULÁRIS JOGOSULTSÁGOK (Itt bármikor hozzáadhatsz újakat) ---

  @Column({ default: false })
  canManageOrders!: boolean; // Rendelések, számlák, logisztika

  @Column({ default: false })
  canManageProducts!: boolean; // Termékek és kategóriák felvitele, módosítása

  @Column({ default: false })
  canEditBuilder!: boolean; // Page Builder (Oldalak) szerkesztése

  @Column({ default: false })
  canManageTeam!: boolean; // Új tagok meghívása, szerepkörök kiosztása

  @Column({ default: false })
  canManageAnalytics!: boolean;

  @Column({ default: false })
  canManagePlugins!: boolean;

  @Column({ default: false })
  canManageStore!: boolean;

  @Column({ default: false })
  canManageCustomers!: boolean;

  @Column({ default: false })
  canManageReviews!: boolean;

  @Column({ default: false })
  canViewAuditLogs!: boolean;

  // A ranghoz tartozó csapattagok listája
  @OneToMany(() => StoreMember, (member) => member.role)
  members!: StoreMember[];

  @CreateDateColumn()
  createdAt!: Date;
}
