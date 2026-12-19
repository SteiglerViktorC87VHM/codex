import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { isEmail } from 'class-validator';
import { createHmac } from 'node:crypto';

export interface ProviderIdentity {
  subject: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
}

const providerNames = ['google', 'microsoft', 'facebook'] as const;
type Provider = (typeof providerNames)[number];
interface OAuthConfig {
  provider: Provider;
  id: string;
  secret: string;
  callback: string;
  authorization: string;
  token: string;
  scope: string;
  oidc?: {
    issuer: string | string[];
    jwks: ReturnType<typeof createRemoteJWKSet>;
    tenant?: string;
  };
  graph?: string;
}

const getKeys = (url: string) =>
  createRemoteJWKSet(new URL(url), { timeoutDuration: 5000 });
const googleKeys = getKeys('https://www.googleapis.com/oauth2/v3/certs');
const values = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

async function responseData(url: URL | string, options: RequestInit = {}) {
  const response = await fetch(url, {
    ...options,
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error();
  return values(await response.json());
}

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
  private microsoftKeys?: {
    tenant: string;
    jwks: ReturnType<typeof createRemoteJWKSet>;
  };

  constructor(private readonly config: ConfigService) {}

  get(name: string): OAuthConfig | undefined {
    const provider = providerNames.find((candidate) => candidate === name);
    if (!provider) return;
    const prefix = `OAUTH_${provider.toUpperCase()}`;
    if (this.config.get(`${prefix}_ENABLED`) !== 'true') return;
    const id = this.config.get<string>(`${prefix}_CLIENT_ID`)?.trim();
    const secret = this.config.get<string>(`${prefix}_CLIENT_SECRET`)?.trim();
    const origin = this.config.get<string>('FRONTEND_URL');
    if (!origin || !id || !secret) return;
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      return;
    }
    const local =
      this.config.get('NODE_ENV') !== 'production' &&
      ['localhost', '127.0.0.1'].includes(url.hostname);
    if (
      (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
      url.username ||
      url.password
    )
      return;
    const common = {
      provider,
      id,
      secret,
      callback: new URL(`/auth/external/callback/${provider}`, url).href,
    };
    if (provider === 'google') {
      return {
        ...common,
        authorization: 'https://accounts.google.com/o/oauth2/v2/auth',
        token: 'https://oauth2.googleapis.com/token',
        scope: 'openid email profile',
        oidc: {
          issuer: ['https://accounts.google.com', 'accounts.google.com'],
          jwks: googleKeys,
        },
      };
    }
    if (provider === 'microsoft') {
      const tenant = this.config
        .get<string>('OAUTH_MICROSOFT_TENANT_ID')
        ?.toLowerCase();
      if (
        !tenant ||
        !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(tenant)
      )
        return;
      const issuer = `https://login.microsoftonline.com/${tenant}`;
      if (this.microsoftKeys?.tenant !== tenant) {
        this.microsoftKeys = {
          tenant,
          jwks: getKeys(`${issuer}/discovery/v2.0/keys`),
        };
      }
      return {
        ...common,
        authorization: `${issuer}/oauth2/v2.0/authorize`,
        token: `${issuer}/oauth2/v2.0/token`,
        scope: 'openid email profile',
        oidc: {
          issuer: `${issuer}/v2.0`,
          jwks: this.microsoftKeys.jwks,
          tenant,
        },
      };
    }
    const version =
      this.config.get<string>('OAUTH_FACEBOOK_GRAPH_VERSION') ?? 'v24.0';
    if (!/^v\d{1,2}\.0$/.test(version) || !/^\d+$/.test(id)) return;
    const graph = `https://graph.facebook.com/${version}`;
    return {
      ...common,
      authorization: `https://www.facebook.com/${version}/dialog/oauth`,
      token: `${graph}/oauth/access_token`,
      scope: 'email,public_profile',
      graph,
    };
  }

  enabled() {
    return providerNames.filter((provider) => this.get(provider));
  }

  async exchange(
    config: OAuthConfig,
    code: string,
    verifier: string,
    nonce: string,
  ): Promise<ProviderIdentity> {
    try {
      const tokens = await responseData(config.token, {
        method: 'POST',
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: config.id,
          client_secret: config.secret,
          redirect_uri: config.callback,
          code,
          ...(config.oidc ? { code_verifier: verifier } : {}),
        }),
      });
      if (!config.oidc)
        return await this.facebookIdentity(config, tokens.access_token);
      if (typeof tokens.id_token !== 'string' || tokens.id_token.length > 16000)
        throw new Error();
      const { payload } = await jwtVerify(tokens.id_token, config.oidc.jwks, {
        issuer: config.oidc.issuer,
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
      if (config.provider === 'microsoft') {
        if (
          payload.tid !== config.oidc.tenant ||
          typeof payload.sub !== 'string' ||
          !payload.sub
        )
          throw new Error();
        return providerProfile(
          `${config.oidc.tenant}:${payload.sub}`,
          payload.email,
          payload.name,
          false,
        );
      }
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

  private async facebookIdentity(config: OAuthConfig, token: unknown) {
    if (typeof token !== 'string' || !token || token.length > 16000)
      throw new Error();
    const debug = new URL(`${config.graph}/debug_token`);
    debug.searchParams.set('input_token', token);
    const result = await responseData(debug, {
      headers: { Authorization: `Bearer ${config.id}|${config.secret}` },
    });
    const data = values(result.data);
    const now = Date.now() / 1000;
    if (
      data.is_valid !== true ||
      data.app_id !== config.id ||
      data.type !== 'USER' ||
      typeof data.expires_at !== 'number' ||
      data.expires_at <= now ||
      (typeof data.data_access_expires_at === 'number' &&
        data.data_access_expires_at !== 0 &&
        data.data_access_expires_at <= now) ||
      typeof data.user_id !== 'string' ||
      !data.user_id
    )
      throw new Error();
    const profileUrl = new URL(`${config.graph}/me`);
    profileUrl.searchParams.set('fields', 'id,name,email');
    profileUrl.searchParams.set(
      'appsecret_proof',
      createHmac('sha256', config.secret).update(token).digest('hex'),
    );
    const profile = await responseData(profileUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (profile.id !== data.user_id) throw new Error();
    return providerProfile(profile.id, profile.email, profile.name, false);
  }
}
