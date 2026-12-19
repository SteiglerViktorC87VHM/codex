import { ConfigService } from '@nestjs/config';
import { OAuthProviders, providerProfile } from './oauth-provider';
import { oauthReturnPath } from './oauth.service';

describe('external OAuth configuration and input', () => {
  it('only enables explicitly configured providers and requires production HTTPS', () => {
    const config = {
      NODE_ENV: 'production',
      FRONTEND_URL: 'http://localhost:3001',
      OAUTH_GOOGLE_ENABLED: 'true',
      OAUTH_GOOGLE_CLIENT_ID: 'synthetic-id',
      OAUTH_GOOGLE_CLIENT_SECRET: 'synthetic-secret',
    };
    expect(new OAuthProviders(new ConfigService(config)).enabled()).toEqual([]);
    const enabled = new OAuthProviders(
      new ConfigService({
        ...config,
        FRONTEND_URL: 'https://store.example.test',
      }),
    );
    expect(enabled.enabled()).toEqual(['google']);
    expect(enabled.get('google')?.callback).toBe(
      'https://store.example.test/auth/external/callback/google',
    );
    expect(enabled.get('unknown')).toBeUndefined();
  });

  it.each([
    '//other.example',
    '/\\other.example',
    '/nested/..//other.example',
    'https://other.example',
    '/auth/external/callback/google',
    '/\n/shop',
  ])('rejects the return path %s', (value) => {
    expect(oauthReturnPath(value)).toBeNull();
  });

  it('keeps safe checkout navigation and only accepts a well-formed verified profile address', () => {
    expect(oauthReturnPath('/shop/demo/checkout?coupon=one#address')).toBe(
      '/shop/demo/checkout?coupon=one#address',
    );
    expect(
      providerProfile('stable', 'Buyer@Example.test', ' Buyer ', true),
    ).toEqual({
      subject: 'stable',
      email: 'buyer@example.test',
      emailVerified: true,
      name: 'Buyer',
    });
    expect(providerProfile('stable', 'invalid', '', true).emailVerified).toBe(
      false,
    );
  });
});
