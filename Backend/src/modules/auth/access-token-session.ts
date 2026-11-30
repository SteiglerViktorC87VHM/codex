import type { Request } from 'express';

export interface AccessTokenSession {
  tokenHash: string;
  expiresAt: Date;
}

export interface AccessTokenRequest extends Request {
  accessTokenSession?: AccessTokenSession;
}
