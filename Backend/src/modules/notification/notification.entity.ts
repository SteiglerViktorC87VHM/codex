import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

@Entity('notifications')
@Index('IDX_notifications_user_created_at', ['user_id', 'created_at'])
export class Notification {
  @PrimaryGeneratedColumn('uuid')
  id?: string;

  @Column({ nullable: true })
  store_id?: string;

  @Column('text')
  user_id?: string;

  @Column('text')
  message?: string;

  @Column({ default: false })
  is_read?: boolean;

  @CreateDateColumn()
  created_at?: Date;
}
