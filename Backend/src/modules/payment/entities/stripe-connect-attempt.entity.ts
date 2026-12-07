import { Column, Entity, PrimaryColumn } from 'typeorm';

// One current onboarding attempt per store. A completed row is a tombstone:
// reconnecting or replacing a payout account requires an explicit recovery policy.
@Entity('stripe_connect_attempts')
export class StripeConnectAttempt {
  @PrimaryColumn('uuid', { name: 'store_id' }) storeId: string;
  @Column('uuid', { name: 'attempt_id' }) attemptId: string;
  @Column('uuid', { name: 'installation_id' }) installationId: string;
  @Column('uuid', { name: 'actor_id' }) actorId: string;
  @Column('varchar', { name: 'state_hash', length: 64, unique: true })
  stateHash: string;
  @Column('varchar', {
    name: 'account_id',
    length: 255,
    nullable: true,
    unique: true,
  })
  accountId: string | null;
  @Column('timestamptz', { name: 'expires_at' }) expiresAt: Date;
  @Column('timestamptz', { name: 'completed_at', nullable: true })
  completedAt: Date | null;
}
