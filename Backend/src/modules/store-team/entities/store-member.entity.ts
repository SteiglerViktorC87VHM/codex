import {
  Entity,
  PrimaryGeneratedColumn,
  ManyToOne,
  CreateDateColumn,
} from 'typeorm';
import { User } from '../../user/entities/user.entity';
import { Store } from '../../store/entities/store.entity';
import { StoreRole } from './store-role.entity';

@Entity()
export class StoreMember {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // A meghívott felhasználó
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  user: User;

  // A bolt, ahová meghívták
  @ManyToOne(() => Store, { onDelete: 'CASCADE' })
  store: Store;

  // A felhasználó szerepköre ebben a boltban
  // Ha a szerepkört törlik, a tag nem törlődik, csak nullázódik a joga (SET NULL)
  @ManyToOne(() => StoreRole, (role) => role.members, {
    onDelete: 'SET NULL',
    nullable: true,
  })
  role: StoreRole;

  @CreateDateColumn()
  joinedAt: Date;
}
