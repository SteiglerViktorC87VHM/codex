const assert = require('node:assert/strict');

function installOAuthFixture() {
  const { generateKeyPairSync, sign, createHash, createHmac } = require('node:crypto');
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const key = { ...publicKey.export({ format: 'jwk' }), kid: 'local-oauth-fixture', alg: 'RS256', use: 'sig' };
  const fetchOriginal = globalThis.fetch;
  const decode = value => JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const tenant = process.env.OAUTH_MICROSOFT_TENANT_ID;
    const microsoft = `https://login.microsoftonline.com/${tenant}`;
    const graph = 'https://graph.facebook.com/v24.0';
    if (url.href === 'https://www.googleapis.com/oauth2/v3/certs' || url.href === `${microsoft}/discovery/v2.0/keys`) {
      return Response.json({ keys: [key] });
    }
    const now = Math.floor(Date.now() / 1000);
    if (url.href.startsWith(graph)) {
      const prefix = 'Bearer ';
      const returnedApp = process.env.OAUTH_FACEBOOK_CLIENT_ID;
      const secret = process.env.OAUTH_FACEBOOK_CLIENT_SECRET;
      if (url.pathname.endsWith('/debug_token')) {
        assert.equal(init?.headers.Authorization, `${prefix}${returnedApp}|${secret}`);
        const code = decode(url.searchParams.get('input_token'));
        return Response.json({ data: {
          is_valid: true, type: 'USER', app_id: returnedApp, user_id: code.subject, expires_at: now + 300, ...code.claims,
        } });
      }
      if (url.pathname.endsWith('/me')) {
        const access = init?.headers.Authorization;
        assert.ok(access.startsWith(prefix));
        const token = access.slice(prefix.length);
        assert.equal(url.searchParams.get('appsecret_proof'), createHmac('sha256', secret).update(token).digest('hex'));
        const code = decode(token);
        return Response.json({ id: code.profileId ?? code.subject, name: 'OAuth Próba', email: code.email });
      }
    }

    const google = url.href === 'https://oauth2.googleapis.com/token';
    const isMicrosoft = url.href === `${microsoft}/oauth2/v2.0/token`;
    const facebook = url.href === `${graph}/oauth/access_token`;
    if (!google && !isMicrosoft && !facebook) return fetchOriginal(input, init);

    const fields = new URLSearchParams(init?.body);
    assert.equal(fields.get('grant_type'), 'authorization_code');
    assert.equal(fields.get('client_secret'), process.env[google ? 'OAUTH_GOOGLE_CLIENT_SECRET'
      : isMicrosoft ? 'OAUTH_MICROSOFT_CLIENT_SECRET' : 'OAUTH_FACEBOOK_CLIENT_SECRET']);
    const authorizationCode = fields.get('code');
    const code = decode(authorizationCode);
    assert.equal(fields.get('redirect_uri'), code.callback);
    if (facebook) {
      assert.equal(fields.has('code_verifier'), false);
      return Response.json({ access_token: authorizationCode });
    }
    assert.equal(createHash('sha256').update(fields.get('code_verifier')).digest('base64url'), code.challenge);
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const header = encode({ kid: key.kid, alg: 'RS256', typ: 'JWT' });
    const claims = encode({
      sub: code.subject, iss: google ? 'https://accounts.google.com' : `${microsoft}/v2.0`,
      ...(isMicrosoft ? { tid: tenant } : {}), aud: fields.get('client_id'),
      iat: now, exp: now + 300, nonce: code.nonce, email: code.email, email_verified: true,
      name: 'OAuth Próba', role: 'admin', ...code.claims,
    });
    const content = `${header}.${claims}`;
    const signature = sign('RSA-SHA256', Buffer.from(content), privateKey).toString('base64url');
    return Response.json({ id_token: `${content}.${code.invalidSignature ? 'AA' : signature}`, access_token: 'fixture-only' });
  };
  return () => { globalThis.fetch = fetchOriginal; };
}
if (require.main !== module && process.env.NODE_ENV === 'test' && process.env.OAUTH_BROWSER_FIXTURE === 'true') {
  Object.assign(process.env, {
    OAUTH_GOOGLE_ENABLED: 'true', OAUTH_GOOGLE_CLIENT_ID: 'fixture-google', OAUTH_GOOGLE_CLIENT_SECRET: 'fixture-google-secret',
    OAUTH_MICROSOFT_ENABLED: 'true', OAUTH_MICROSOFT_CLIENT_ID: 'fixture-ms', OAUTH_MICROSOFT_CLIENT_SECRET: 'fixture-ms-secret',
    OAUTH_MICROSOFT_TENANT_ID: 'a4d469a6-a7db-46da-99b7-b74b503cc38c',
    OAUTH_FACEBOOK_ENABLED: 'true', OAUTH_FACEBOOK_CLIENT_ID: '1234567', OAUTH_FACEBOOK_CLIENT_SECRET: 'fixture-meta-secret',
  });
  installOAuthFixture();
}
module.exports = { installOAuthFixture };
