const test=require('node:test'),assert=require('node:assert/strict'),v=require('./preflight.cjs'),crypto=require('node:crypto');
const s=()=>crypto.randomBytes(32).toString('hex');
const e={NODE_ENV:'production',BACKEND_URL:'https://qa-api.example.org',NEXT_PUBLIC_API_URL:'https://qa-api.example.org',FRONTEND_URL:'https://qa-web.example.org',
TRUST_PROXY_HOPS:'1',JWT_SECRET:s(),SWAGGER_ENABLED:'false',DATABASE_SYNCHRONIZE:'false',DATABASE_SSL_MODE:'verify-full',
DATABASE_URL:'postgres://qa:'+s()+'@db.example.org/qa',DATABASE_MIGRATION_URL:'postgres://qa:'+s()+'@direct.example.org/qa',REDIS_URL:'rediss://:'+s()+'@redis.example.org',
SMTP_HOST:'mail.example.org',SMTP_PORT:'587',SMTP_FROM:'qa@example.test',PLUGIN_CONFIG_KEYS:JSON.stringify({a:crypto.randomBytes(32).toString('base64url')}),PLUGIN_CONFIG_ACTIVE_KEY:'a',
STRIPE_SECRET_KEY:'sk_test_'+s(),STRIPE_WEBHOOK_SECRET:'whsec_'+s(),NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY:'pk_test_'+s()};
test('synthetic stage and separate production modes',()=>{assert.deepEqual(v(e,'stage'),[]);assert(v(e,'production').length>=2)});
const bad={NODE_ENV:'development',BACKEND_URL:'http://qa-api.example.org',NEXT_PUBLIC_API_URL:'',FRONTEND_URL:'https://qa-web.example.org/path',JWT_SECRET:'short',INITIAL_ADMIN_PASSWORD:'short',DATABASE_SYNCHRONIZE:'true',DATABASE_SSL_MODE:'disable',DATABASE_URL:'',DATABASE_MIGRATION_URL:e.DATABASE_URL+'2',SWAGGER_ENABLED:'true',NODE_TLS_REJECT_UNAUTHORIZED:'0',REDIS_URL:'redis://:x@redis',PORT:'90000',TRUST_PROXY_HOPS:'x',CATALOG_LOCAL_CACHE_ENABLED:'true',CATALOG_CACHE_METRICS:'1',PLUGIN_CONFIG_KEYS:'{}',SMTP_USER:'alone',SMTP_PORT:'0',SMTP_FROM:'example',OAUTH_GOOGLE_ENABLED:'true',OAUTH_FACEBOOK_ENABLED:'true',OAUTH_MICROSOFT_ENABLED:'true',LOGISTICS_WEBHOOK_SECRETS:'{"fail":"bad"}',NEXT_PUBLIC_PRIVATE_KEY:'x',STRIPE_SECRET_KEY:'',STRIPE_WEBHOOK_SECRET:'',NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY:''};
for(const [k,value] of Object.entries(bad))test(k,()=>assert(v({...e,[k]:value},'stage').length>0));
