const assert = require('node:assert/strict');

function installGoogleFixture() {
  const { generateKeyPairSync, sign, createHash } = require('node:crypto');
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const key = { ...publicKey.export({ format: 'jwk' }), kid: 'local-oauth-fixture', alg: 'RS256', use: 'sig' };
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.href === 'https://www.googleapis.com/oauth2/v3/certs') return Response.json({ keys: [key] });
    if (url.href !== 'https://oauth2.googleapis.com/token') return fetchOriginal(input, init);

    const fields = new URLSearchParams(init?.body);
    assert.equal(fields.get('grant_type'), 'authorization_code');
    assert.equal(fields.get('client_secret'), process.env.OAUTH_GOOGLE_CLIENT_SECRET);
    const code = JSON.parse(Buffer.from(fields.get('code'), 'base64url').toString('utf8'));
    assert.equal(fields.get('redirect_uri'), code.callback);
    assert.equal(createHash('sha256').update(fields.get('code_verifier')).digest('base64url'), code.challenge);
    const now = Math.floor(Date.now() / 1000);
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const header = encode({ kid: key.kid, alg: 'RS256', typ: 'JWT' });
    const claims = encode({
      sub: code.subject, iss: 'https://accounts.google.com', aud: fields.get('client_id'),
      iat: now, exp: now + 300, nonce: code.nonce, email: code.email, email_verified: true,
      name: 'OAuth Próba', role: 'admin', ...code.claims,
    });
    const content = `${header}.${claims}`;
    const signature = sign('RSA-SHA256', Buffer.from(content), privateKey).toString('base64url');
    return Response.json({ id_token: `${content}.${code.invalidSignature ? 'AA' : signature}`, access_token: 'fixture-only' });
  };
  return () => { globalThis.fetch = fetchOriginal; };
}
if (require.main !== module && process.env.OAUTH_BROWSER_FIXTURE === 'true') installGoogleFixture();
module.exports = { installGoogleFixture };
