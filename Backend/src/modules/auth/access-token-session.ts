import type { Request } from 'express';

export interface AccessTokenSession {
  tokenHash: string;
  expiresAt: Date;
  authenticatedAt?: number;
  accountVersion?: number;
}

export interface AccessTokenRequest extends Request {
  accessTokenSession?: AccessTokenSession;
}
