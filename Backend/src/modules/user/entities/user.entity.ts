import { Store } from 'src/modules/store/entities/store.entity';
import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, OneToMany } from 'typeorm';
import { Role } from '../enum/role.enum';
import { StoreMember } from '../../store-team/entities/store-member.entity';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ unique: true })
  email!: string;

  @Column({ unique: true, nullable: true }) 
  username!: string;

  @Column()
  password!: string;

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

  @CreateDateColumn()
  createdAt!: Date;


  @OneToMany(() => StoreMember, (member) => member.user)
  storeMembers!: StoreMember[];

  @OneToMany(() => Store, (store) => store.owner)
  stores!: Store[];

}
