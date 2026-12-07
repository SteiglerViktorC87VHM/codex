import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

@Entity('revoked_access_tokens')
@Index('IDX_revoked_access_tokens_expiry', ['expiresAt'])
export class RevokedAccessToken {
  @PrimaryColumn({
    name: 'token_hash',
    type: 'varchar',
    length: 64,
    primaryKeyConstraintName: 'revoked_access_tokens_pkey',
  })
  tokenHash!: string;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;
}
