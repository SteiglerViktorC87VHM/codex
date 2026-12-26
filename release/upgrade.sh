#!/usr/bin/env bash
# The only database targets here are on the disposable local PostgreSQL instance.
set -euo pipefail
umask 077
D=${LAB_PATH:?}
root=$(cd "$(dirname "$0")/.." && pwd)
old=${OLD_BACKEND:?}
export NODE_EXTRA_CA_CERTS="$D/cert.pem"
[[ -f "$D/legacy.dump" && -f "$D/before.json" ]]
grep -q '^DATABASE_URL=postgresql://qa:[a-f0-9]*@localhost:19432/qa_release$' "$D/backend.env"
grep -q '^DATABASE_MIGRATION_URL=postgresql://qa:[a-f0-9]*@localhost:19432/qa_release$' "$D/backend.env"
unset DATABASE_URL DATABASE_MIGRATION_URL DATABASE_PASS DATABASE_HOST DATABASE_NAME DATABASE_USER DATABASE_PORT NODE_ENV REDIS_URL PORT INITIAL_ADMIN_PASSWORD
for db in legacy restore;do
 sed -e "s|/qa_release$|/qa_$db|" -e '/^INITIAL_ADMIN_PASSWORD=/d' -e 's/^PORT=19400$/PORT=19402/' "$D/backend.env" >"$D/$db.env"
done
cli(){ node --dns-result-order=ipv4first --env-file="$D/$1.env" "$2/dist/database/$3.js"; }
cli legacy "$old" check-schema
cli legacy "$root/Backend" run-migrations
cli legacy "$root/Backend" run-migrations
cli legacy "$root/Backend" check-schema
python3 "$root/release/recovery.py" verify
cli restore "$old" check-schema
for db in legacy restore; do
 api="$root/Backend"; test "$db" != restore || api="$old"
 node --dns-result-order=ipv4first --env-file="$D/$db.env" "$api/dist/main.js" >"$D/$db.log" 2>&1 &
 pid=$!
 trap 'kill -TERM "$pid" 2>/dev/null || true' EXIT
 node - "$D/demo.ready" "$db" <<'JS'
const fs=require('node:fs'),assert=require('node:assert/strict');
const state=JSON.parse(fs.readFileSync(process.argv[2]));
const get=route=>fetch('http://127.0.0.1:19402'+route,{signal:AbortSignal.timeout(3000)}).then(async r=>{assert.equal(r.status,200);return r.json()});
(async()=>{
 let ready=false;
 for(let i=0;i<35;i++){
  try{ready=(await get('/health/ready')).status==='ready'}catch{}
  if(ready)break;await new Promise(r=>setTimeout(r,500))
 }
 assert(ready);
 for(const shop of state.shops){
  assert.equal((await get('/store/by-slug/'+shop.slug)).id,shop.id);
  assert.equal((await get('/component/page/'+shop.page.id)).length,20);
 }
 console.log(process.argv[3],'ready, 2 storefronts + 40 components verified')
})().catch(()=>process.exitCode=1)
JS
 kill -TERM "$pid";wait "$pid" || test "$?" = 143;trap - EXIT
done
