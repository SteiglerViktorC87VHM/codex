import { Entity, PrimaryColumn, Column } from 'typeorm';

@Entity('system_settings')
export class SystemSetting {
  @PrimaryColumn({ default: 1 })
  id!: number;

  @Column({ default: false })
  maintenance_mode!: boolean;

  @Column({
    default:
      'A rendszer jelenleg karbantartás alatt áll. Kérjük, próbálja újra később!',
  })
  maintenance_message!: string;

  @Column({ default: true })
  allow_new_stores!: boolean;

  @Column({ type: 'int', default: 15 })
  cart_reservation_minutes!: number;

  @Column({ type: 'int', default: 7 })
  marketing_cooldown_days!: number;
}
