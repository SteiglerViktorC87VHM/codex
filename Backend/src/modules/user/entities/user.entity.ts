import { Store } from 'src/modules/store/entities/store.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
  OneToMany,
} from 'typeorm';
import { Role } from '../enum/role.enum';
import { StoreMember } from '../../store-team/entities/store-member.entity';

@Entity('users')
@Index('IDX_users_email_folded', { synchronize: false })
export class User {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ unique: true })
  email!: string;

  @Column({ type: 'varchar', unique: true, nullable: true })
  username!: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true, select: false })
  fullName!: string | null;

  @Column({ type: 'character varying', nullable: true, select: false })
  password!: string | null;

  @Column({ type: 'timestamptz', nullable: true, select: false })
  disabledAt!: Date | null;

  @Column({ default: 0, select: false })
  passwordVersion!: number;

  @Index('UQ_users_password_reset_hash', { unique: true })
  @Column({ type: 'varchar', length: 64, nullable: true, select: false })
  passwordResetHash!: string | null;

  @Column({ type: 'timestamptz', nullable: true, select: false })
  passwordResetExpiresAt!: Date | null;

  @Column({
    type: 'enum',
    enum: Role,
    default: Role.USER,
  })
  role!: Role;

  // --- ÚJ MEZŐK A VÁSÁRLÓNAK ---
  @Column({ nullable: true })
  phone!: string;

  @Column({ nullable: true })
  address!: string;

  @Column({ nullable: true })
  city!: string;

  @Column({ nullable: true })
  zip!: string;

  @Column({ nullable: true })
  profilePicture!: string;

  @Column({ type: 'jsonb', default: {} })
  preferences?: Record<string, any>;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @OneToMany(() => StoreMember, (member) => member.user)
  storeMembers!: StoreMember[];

  @OneToMany(() => Store, (store) => store.owner)
  stores!: Store[];
}
