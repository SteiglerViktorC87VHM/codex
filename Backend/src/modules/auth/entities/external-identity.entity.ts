import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { User } from '../../user/entities/user.entity';

@Entity('external_identities')
@Index('IDX_external_identities_user_id', ['userId'])
@Index('UQ_external_identities_user_provider', ['userId', 'provider'], {
  unique: true,
})
export class ExternalIdentity {
  @PrimaryColumn('varchar', { length: 24 })
  provider!: string;

  @PrimaryColumn('varchar', { length: 320 })
  subject!: string;

  @Column('uuid', { name: 'user_id' })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'FK_external_identities_user',
  })
  user!: User;
}
