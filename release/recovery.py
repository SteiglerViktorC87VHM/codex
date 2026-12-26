"""Local lab only. pg_dump and pg_restore use PostgreSQL 15 tools in the lab container."""
import hashlib, json, os, re, subprocess as sp, sys, time
from pathlib import Path
root=Path(os.environ['LAB_PATH']).resolve()
action=sys.argv[1]
lab=(root/'id').read_text().strip()
if not re.fullmatch('qa[0-9a-f]{10}',lab):raise SystemExit('lab id')
container=lab+'-pg'
def run(*a,data=None):
 return sp.run(['docker','exec','-i',container,*a],input=data,stdout=sp.PIPE,check=True).stdout
def sql(db,q):
 return run('psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','qa','-d',db,'-c',q).decode().strip()
def require(ok):
 if not ok:raise SystemExit('STOP: precondition or fingerprint mismatch')
require(sql('qa_release','SELECT current_user')=='qa')
def snapshot(db):
 tables=sql(db,"select tablename from pg_tables where schemaname='public' and tablename not in ('migrations','shipping_attempts') order by 1").splitlines()
 report={}
 for t in tables:
  require(re.fullmatch('[a-z_]+',t))
  rows=sql(db,'select to_jsonb(x)::text from "'+t+'" x order by 1').splitlines()
  report[t]=[len(rows),hashlib.sha256(chr(10).join(rows).encode()).hexdigest()]
 for t in ('users','stores','store_member','products','pages','components','orders','reviews','coupons','audit_logs'):
  require(report[t][0]>0)
 require(int(sql(db,"select count(*) from orders where stripe_payment_intent_id like 'pi_DEMO%' and invoice_provider_document_id is not null"))>0)
 return report
def save(p,b):
 with open(root/p,'xb',opener=lambda file,flags:os.open(file,flags,0o600)) as f:f.write(b)
db='qa_legacy'
if action=='init':
 run('createdb','-U','qa',db)
elif action=='seed':
 require(sql(db,'select count(*) from migrations')=='14' and sql(db,'select count(*) from users')=='0')
 require(sql('qa_release','select count(*) from shipping_attempts')=='0')
 b=run('pg_dump','-U','qa','-d','qa_release','--data-only','--disable-triggers','--exclude-table=migrations','--exclude-table=shipping_attempts','--exclude-table=catalog_cache_revisions','--exclude-table=catalog_cache_pending')
 run('psql','-X','-q','-1','-v','ON_ERROR_STOP=1','-U','qa','-d',db,data=b)
 sql(db,"""update orders set "paymentMethod"='card', payment_provider_key='stripe-payment',
 stripe_payment_intent_id='pi_DEMO'||replace(id::text,'-',''), invoice_provider_document_id='123456',
 "invoiceNumber"='DEMO-2026-001' where id=(select id from orders where status='DELIVERED' order by id limit 1)""")
 print('14 migrations, synthetic business rows copied, synthetic payment and invoice references set')
elif action=='backup':
 require(sql(db,'select count(*) from migrations')=='14')
 before=snapshot(db);save('before.json',json.dumps(before).encode())
 t=time.monotonic();b=run('pg_dump','-U','qa','-Fc','-d',db)
 save('legacy.dump',b)
 print('pg_dump bytes',len(b),'sha256',hashlib.sha256(b).hexdigest(),'seconds',round(time.monotonic()-t,3))
 print('table counts',json.dumps({k:v[0] for k,v in before.items()}))
elif action=='verify':
 require(sql(db,'select count(*) from migrations')=='15')
 require(sql(db,'select count(*) from shipping_attempts')=='0')
 before=json.loads((root/'before.json').read_text())
 require(snapshot(db)==before)
 print('upgraded: all',len(before),'existing application tables match, shipping_attempts empty')
 t=time.monotonic();run('createdb','-U','qa','qa_restore')
 run('pg_restore','-U','qa','--exit-on-error','--single-transaction','-d','qa_restore',data=(root/'legacy.dump').read_bytes())
 print('restore seconds',round(time.monotonic()-t,3))
 require(sql('qa_restore','select count(*) from migrations')=='14')
 require(snapshot('qa_restore')==before)
 print('restored: 14 migrations, all',len(before),'original tables match')
else:raise SystemExit('init | seed | backup | verify')
