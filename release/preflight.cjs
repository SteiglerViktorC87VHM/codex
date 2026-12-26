'use strict';
// Private combined validation copy. Never source this file in a shell.
const fs=require('node:fs'),{parseEnv}=require('node:util');
function validate(e,mode){
 const errors=new Set();
 const need=(name,ok)=>{if(!ok)errors.add(name)};
 const yes=k=>e[k]==='true',isStage=mode==='stage';
 const port=x=>/^\d+$/.test(x)&&+x>0&&+x<65536;
 need('mode',['stage','production'].includes(mode));need('NODE_ENV',e.NODE_ENV==='production');
 for(const k of ['BACKEND_URL','FRONTEND_URL']){
  try{const u=new URL(e[k]);need(k,u.protocol==='https:'&&u.origin===e[k]&&!/\.(invalid|local|test)$/.test(u.hostname)&&(!isStage||/^(qa|stage|test|staging|preview)[.-]/.test(u.hostname)))}catch{need(k,false)}
 }
 need('NEXT_PUBLIC_API_URL',e.NEXT_PUBLIC_API_URL===e.BACKEND_URL&&e.BACKEND_URL!==e.FRONTEND_URL);
 for(const k of Object.keys(e))if(k.startsWith('NEXT_PUBLIC_')&&!['NEXT_PUBLIC_API_URL','NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY'].includes(k))need('unexpected public variable',false);
 need('PORT',!e.PORT||port(e.PORT));
 need('TRUST_PROXY_HOPS',/^\d+$/.test(e.TRUST_PROXY_HOPS)&&Number.isSafeInteger(+e.TRUST_PROXY_HOPS));
 for(const k of ['SMTP_SECURE','REQUEST_LOG','SWAGGER_ENABLED','DATABASE_SYNCHRONIZE','CATALOG_CACHE_ENABLED','CATALOG_LOCAL_CACHE_ENABLED','CATALOG_CACHE_METRICS','LOGIN_GEO_LOOKUP','CSP_ENFORCE','CSP_REPORT_ONLY'])need(k,['true','false'].includes(e[k]??'false'));
 need('SWAGGER_ENABLED',e.SWAGGER_ENABLED==='false');need('DATABASE_SYNCHRONIZE',e.DATABASE_SYNCHRONIZE==='false');
 need('DATABASE_SSL_MODE',e.DATABASE_SSL_MODE==='verify-full');
 need('TLS',e.NODE_TLS_REJECT_UNAUTHORIZED!=='0');
 for(const k of ['DATABASE_URL','DATABASE_MIGRATION_URL','REDIS_URL']){
  try{const u=new URL(e[k]);need(k,!!u.hostname&&!!u.password&&!u.hash&&(k==='REDIS_URL'?u.protocol==='rediss:':['postgres:','postgresql:'].includes(u.protocol)&&!!u.username&&u.pathname.length>1&&!['disable','allow','prefer'].includes(u.searchParams.get('sslmode'))))}catch{need(k,false)}
 }
 try{need('database name',new URL(e.DATABASE_URL).pathname===new URL(e.DATABASE_MIGRATION_URL).pathname)}catch{need('database name',false)}
 need('cache',!yes('CATALOG_LOCAL_CACHE_ENABLED')||yes('CATALOG_CACHE_ENABLED'));
 need('JWT_SECRET',e.JWT_SECRET?.trim().length>=32&&new Set(e.JWT_SECRET).size>=8);
 if(e.INITIAL_ADMIN_PASSWORD!==undefined)need('INITIAL_ADMIN_PASSWORD',e.INITIAL_ADMIN_PASSWORD.trim().length>=16&&Buffer.byteLength(e.INITIAL_ADMIN_PASSWORD)<=72);
 const part=isStage?'test':'live';
 need('STRIPE_SECRET_KEY',new RegExp('^[sr]k_'+part+'_\\S+$').test(e.STRIPE_SECRET_KEY));
 need('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY',new RegExp('^pk_'+part+'_\\S+$').test(e.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY));
 need('STRIPE_WEBHOOK_SECRET',/^whsec_\S+$/.test(e.STRIPE_WEBHOOK_SECRET));
 need('SMTP',!!e.SMTP_HOST?.trim()&&!!e.SMTP_FROM?.includes('@')&&port(e.SMTP_PORT)&&!!e.SMTP_USER===!!e.SMTP_PASS);
 need('SMTP_SECURE',!(e.SMTP_PORT==='465'&&!yes('SMTP_SECURE')));
 try{
  const keys=JSON.parse(e.PLUGIN_CONFIG_KEYS);
  need('PLUGIN_CONFIG_KEYS',!Array.isArray(keys)&&Object.hasOwn(keys,e.PLUGIN_CONFIG_ACTIVE_KEY)&&Object.entries(keys).every(([k,v])=>/^[A-Za-z0-9_-]{1,48}$/.test(k)&&typeof v==='string'&&Buffer.from(v,'base64url').length===32&&Buffer.from(v,'base64url').toString('base64url')===v));
 }catch{need('PLUGIN_CONFIG_KEYS',false)}
 if(e.LOGISTICS_WEBHOOK_SECRETS!==undefined)try{
  const keys=JSON.parse(e.LOGISTICS_WEBHOOK_SECRETS);
  need('LOGISTICS_WEBHOOK_SECRETS',!Array.isArray(keys)&&Object.entries(keys).every(([k,v])=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(k)&&/^[a-f0-9]{64}$/.test(v))&&new Set(Object.values(keys)).size===Object.keys(keys).length);
 }catch{need('LOGISTICS_WEBHOOK_SECRETS',false)}
 for(const provider of ['GOOGLE','MICROSOFT','FACEBOOK']){
  const p='OAUTH_'+provider+'_';
  need(p+'ENABLED',['true','false'].includes(e[p+'ENABLED']??'false'));
  if(!yes(p+'ENABLED'))continue;
  for(const k of ['CLIENT_ID','CLIENT_SECRET'])need(p+k,!!e[p+k]?.trim());
  if(provider==='MICROSOFT')need(p+'TENANT_ID',/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(e[p+'TENANT_ID']));
  if(provider==='FACEBOOK')need(p+'GRAPH_VERSION or ID',/^v\d{1,2}\.0$/.test(e[p+'GRAPH_VERSION']??'v24.0')&&/^\d+$/.test(e[p+'CLIENT_ID']));
 }
 return [...errors];
}
module.exports=validate;
if(require.main===module){
 try{
  const [mode,p]=process.argv.slice(2),stat=fs.lstatSync(p);
  if(!stat.isFile()||(stat.mode&63)||stat.size>65536)throw Error();
  const raw=fs.readFileSync(p,'utf8');
  const keys=Array.from(raw.matchAll(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=/gm),r=>r[1]);
  if(new Set(keys).size!==keys.length)throw Error();
  const errors=validate(parseEnv(raw),mode);
  console.log(JSON.stringify({ok:!errors.length,errors,scope:'local format checks only'}));
  process.exitCode=Number(errors.length>0);
 }catch{console.error('Expected a private 0600 file without duplicate keys.');process.exitCode=2}
}
