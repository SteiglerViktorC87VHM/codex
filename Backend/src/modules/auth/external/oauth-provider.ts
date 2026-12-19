import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { isEmail } from 'class-validator';

export interface ProviderIdentity {
  subject: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
}

interface OAuthConfig {
  id: string;
  secret: string;
  callback: string;
  authorization: string;
  token: string;
}

const googleKeys = createRemoteJWKSet(
  new URL('https://www.googleapis.com/oauth2/v3/certs'),
  { timeoutDuration: 5000 },
);

export function providerProfile(
  subject: unknown,
  email: unknown,
  name: unknown,
  verified: boolean,
): ProviderIdentity {
  if (
    typeof subject !== 'string' ||
    !subject ||
    subject.length > 320 ||
    /[\u0000-\u0020\u007f]/.test(subject)
  ) {
    throw new UnauthorizedException('Érvénytelen szolgáltatói azonosító.');
  }
  const normalized =
    typeof email === 'string' && email.length <= 254 && isEmail(email)
      ? email.toLowerCase()
      : undefined;
  return {
    subject,
    email: normalized,
    emailVerified: verified && Boolean(normalized),
    name:
      typeof name === 'string'
        ? name.trim().slice(0, 120) || undefined
        : undefined,
  };
}

@Injectable()
export class OAuthProviders {
  constructor(private readonly config: ConfigService) {}

  get(name: string): OAuthConfig | undefined {
    if (name !== 'google' || this.config.get('OAUTH_GOOGLE_ENABLED') !== 'true')
      return;
    const id = this.config.get<string>('OAUTH_GOOGLE_CLIENT_ID')?.trim();
    const secret = this.config
      .get<string>('OAUTH_GOOGLE_CLIENT_SECRET')
      ?.trim();
    const origin = this.config.get<string>('FRONTEND_URL');
    if (!origin || !id || !secret) return;
    try {
      const url = new URL(origin);
      const local =
        this.config.get('NODE_ENV') !== 'production' &&
        ['localhost', '127.0.0.1'].includes(url.hostname);
      if (
        (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
        url.username ||
        url.password
      )
        return;
      return {
        id,
        secret,
        callback: new URL('/auth/external/callback/google', url).href,
        authorization: 'https://accounts.google.com/o/oauth2/v2/auth',
        token: 'https://oauth2.googleapis.com/token',
      };
    } catch {
      return;
    }
  }

  enabled() {
    return this.get('google') ? ['google'] : [];
  }

  async exchange(
    config: OAuthConfig,
    code: string,
    verifier: string,
    nonce: string,
  ): Promise<ProviderIdentity> {
    try {
      const response = await fetch(config.token, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: config.id,
          client_secret: config.secret,
          redirect_uri: config.callback,
          code,
          code_verifier: verifier,
        }),
      });
      if (!response.ok) throw new Error();
      const tokens: unknown = await response.json();
      if (
        !tokens ||
        typeof tokens !== 'object' ||
        !('id_token' in tokens) ||
        typeof tokens.id_token !== 'string' ||
        tokens.id_token.length > 16000
      )
        throw new Error();
      const { payload } = await jwtVerify(tokens.id_token, googleKeys, {
        issuer: ['https://accounts.google.com', 'accounts.google.com'],
        audience: config.id,
        algorithms: ['RS256'],
        requiredClaims: ['sub', 'iat', 'exp', 'nonce'],
        maxTokenAge: '10m',
        clockTolerance: '30s',
      });
      if (
        payload.nonce !== nonce ||
        (payload.azp !== undefined && payload.azp !== config.id) ||
        (Array.isArray(payload.aud) &&
          payload.aud.length > 1 &&
          payload.azp !== config.id)
      )
        throw new Error();
      const domain =
        typeof payload.email === 'string'
          ? payload.email.toLowerCase().split('@').at(-1)
          : undefined;
      const verified =
        payload.email_verified === true &&
        (domain === 'gmail.com' ||
          (typeof payload.hd === 'string' &&
            payload.hd.toLowerCase() === domain));
      return providerProfile(
        payload.sub,
        payload.email,
        payload.name,
        verified,
      );
    } catch {
      throw new UnauthorizedException(
        'A külső szolgáltató hitelesítése sikertelen.',
      );
    }
  }
}
