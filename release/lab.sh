#!/usr/bin/env bash
# Isolated workstation only. Run from a clean clone. Never load the local variables into a shared shell.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
ROOT=$PWD
D=${LAB_PATH:?provide an absolute path outside the repository}
[[ $D == /* && $D != "$ROOT"* && "$D" != *" "* ]]
export D ROOT
# Ambient cloud credentials and endpoint settings may never override this lab.
for name in $(compgen -e);do
 case "$name" in
  DATABASE_*|JWT_*|REDIS_*|SMTP_*|STRIPE_*|LOGISTICS_*|OAUTH_*|PLUGIN_*|CATALOG_*|SWAGGER_*|LOGIN_GEO_LOOKUP|BACKEND_URL|FRONTEND_URL|TRUST_PROXY_HOPS|NODE_ENV|NODE_OPTIONS|PORT|INITIAL_ADMIN_PASSWORD|REQUEST_LOG|NEXT_PUBLIC_*|NODE_TLS_REJECT_UNAUTHORIZED) unset "$name";;
 esac
done
export NODE_EXTRA_CA_CERTS="$D/cert.pem"
fresh(){
 mkdir -m700 "$D"
 cd "$D"
 openssl req -x509 -nodes -newkey rsa:2048 -subj /CN=qa-local -addext "subjectAltName=IP:127.0.0.1,DNS:localhost" -days 3 -keyout priv.pem -out cert.pem 2>tls.log
 node <<'JS'
const fs=require('node:fs'),crypto=require('node:crypto'),s=()=>crypto.randomBytes(32).toString('hex');
let pass=s(), redis=s(),db='postgresql://qa:'+pass+'@localhost:19432/qa_release',id='qa'+s().slice(0,10);
let env={NODE_ENV:'production',DATABASE_URL:db,DATABASE_MIGRATION_URL:db,DATABASE_SSL_MODE:'verify-full',DATABASE_SYNCHRONIZE:'false',REDIS_URL:'rediss://:'+redis+'@localhost:19479',NODE_EXTRA_CA_CERTS:process.cwd()+'/cert.pem',FRONTEND_URL:'https://127.0.0.1:19444',BACKEND_URL:'https://127.0.0.1:19443',JWT_SECRET:s(),INITIAL_ADMIN_PASSWORD:s(),PORT:19400,SMTP_HOST:'127.0.0.1',SMTP_PORT:19465,SMTP_SECURE:'true',SMTP_FROM:'qa@example.test',STRIPE_SECRET_KEY:'sk_test_'+s(),STRIPE_WEBHOOK_SECRET:'whsec_'+s(),PLUGIN_CONFIG_ACTIVE_KEY:'qa',PLUGIN_CONFIG_KEYS:JSON.stringify({qa:crypto.randomBytes(32).toString('base64url')}),REQUEST_LOG:true,TRUST_PROXY_HOPS:1,SWAGGER_ENABLED:false,CATALOG_CACHE_ENABLED:false,CATALOG_LOCAL_CACHE_ENABLED:false,CATALOG_CACHE_METRICS:true};
const write=(k,d)=>fs.writeFileSync(k,d,{mode:0o600,flag:'wx'});
write('backend.env',Object.entries(env).map(x=>x.join('=')).join('\n')+'\n');
write('pg.env','POSTGRES_USER=qa\nPOSTGRES_DB=qa_release\nPOSTGRES_PASSWORD='+pass+'\n');
write('redis.conf','port 0\ntls-port 6379\ntls-cert-file /data/cert.pem\ntls-key-file /data/priv.pem\ntls-auth-clients no\nrequirepass '+redis+'\n');
write('id',id);write('cert-pin',crypto.createHash('sha256').update(new crypto.X509Certificate(fs.readFileSync('cert.pem')).publicKey.export({format:'der',type:'spki'})).digest('base64'));
JS
 id=$(cat id)
 docker create --name "$id-pg" -p 127.0.0.1:19432:5432 --env-file pg.env --entrypoint sh postgres:15-alpine -c 'chown postgres /tmp/priv.pem /tmp/cert.pem;chmod 600 /tmp/priv.pem;exec docker-entrypoint.sh postgres -c ssl=on -c ssl_cert_file=/tmp/cert.pem -c ssl_key_file=/tmp/priv.pem' >/dev/null
 docker create --name "$id-redis" -p 127.0.0.1:19479:6379 --entrypoint sh redis:7-alpine -c 'chown redis /data/priv.pem /data/cert.pem /data/redis.conf;chmod 600 /data/priv.pem;exec docker-entrypoint.sh redis-server /data/redis.conf' >/dev/null
 for f in cert.pem priv.pem; do docker cp "$f" "$id-pg:/tmp/$f";docker cp "$f" "$id-redis:/data/$f";done
 docker cp redis.conf "$id-redis:/data/redis.conf"
 docker start "$id-pg" "$id-redis"
 docker run -d --name "$id-mail" -p 127.0.0.1:19425:1025 axllent/mailpit:v1.27
}
api(){
 cd Backend
 node --dns-result-order=ipv4first --env-file="$D/backend.env" dist/main.js >>"$D/api.log" 2>&1 & echo $! >"$D/api.pid"
}
case "${1:-}" in
 init) fresh;;
 migrate) cd Backend; for script in run-migrations run-migrations check-schema;do node --dns-result-order=ipv4first --env-file="$D/backend.env" "dist/database/$script.js";done;;
 api) api; wait;;
 start)
 api
 cd "$ROOT/Frontend/modular-ecommerce"
 NEXT_TELEMETRY_DISABLED=1 NODE_ENV=production NEXT_PUBLIC_API_URL=https://127.0.0.1:19443 node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 19401 >>"$D/web.log" 2>&1 & echo $! >"$D/web.pid"
 node "$ROOT/release/proxy.cjs" >>"$D/proxy.log" 2>&1 & echo $! >"$D/proxy.pid"
 wait;;
 *) echo 'init | migrate | start | api' >&2;exit 1;;
esac
