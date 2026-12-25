// Backend working directory, new migrated perf26_audit test database only
const mod=require('module').createRequire(process.cwd()+'/package.json'),assert=require('node:assert/strict')
const {setTimeout:sleep}=require('node:timers/promises')
assert.match(process.env.DATABASE_NAME,/^perf26_audit(?:r[0-9]+)?$/);assert.equal(process.env.DATABASE_PORT,'25432');assert.equal(process.env.DATABASE_HOST,'127.0.0.1');assert(!process.env.DATABASE_URL)
async function run(){
 const app=await mod('@nestjs/core').NestFactory.createApplicationContext(mod('./dist/app.module').AppModule,{logger:false,abortOnError:false})
 const db=app.get(mod('typeorm').DataSource),q=(sql,p=[])=>db.query(sql,p),one=async(...args)=>(await q(...args))[0]
 const read=(name,file)=>app.get(mod('./dist/modules/'+file)[name])
 const hook=read('WebhookEventService','webhook-event/webhook-event.service')
 try{
 assert.equal((await one('select count(*) n from users')).n,'0')
 const pw=require('crypto').randomUUID(),email='sv@example.test'
 const uid=(await one("insert into users(email,password,role) values($1,$2,'store_owner') returning id",[email,await mod('bcrypt').hash(pw,6)])).id
 const shop=(await one("insert into stores(name,slug,\"ownerId\") values('sv','sv',$1) returning id",[uid])).id
 const cat=(await one(`insert into category(name,slug,"storeId") values('sv','sv',$1) returning id`,[shop])).id
 const item=(await one("insert into products(name,price,stock,\"categoryId\",\"storeId\") values('sv',123,11,$2,$1) returning id",[shop,cat])).id
 const ord=(await one("insert into orders(store_id,status,total) values($1,'PROCESSING',123) returning id",[shop])).id
 const card=(await one("insert into orders(store_id,status,total,\"paymentMethod\",stripe_payment_intent_id) values($1,'PENDING',123,'card','pi_123') returning id",[shop])).id
 await q("create function sv_error() returns trigger language plpgsql as $$ begin raise exception 'SV_TEST %',TG_TABLE_NAME; end $$")
 for(const table of ['audit_logs','login_audit_logs','webhook_events'])await q('create trigger sv_fault before insert on '+table+' for each row execute function sv_error()')
 const count=async t=>+(await one('select count(*) n from '+t)).n
 const login=()=>read('AuthController','auth/auth.controller').login({email,password:pw},{ip:'127.0.0.1',headers:{}})
 await assert.rejects(login, e=>e.getStatus()===503)
 assert.equal(await count('login_audit_logs'),0)
 console.log('AU1 login withheld on audit failure 503')
 const audits=read('AuditLogService','audit-log/audit-log.service')
 await audits.record({action:'OPTIONAL_TEST',entityType:'PRODUCT',storeId:shop,entityId:item})
 assert.equal(await count('audit_pending'),1)
 const edit=()=>read('ProductService','product/product.service').update(item,{price:177,categoryName:'v2cat'},{role:'store_owner',userId:uid},shop)
 await assert.rejects(edit,e=>e.getStatus()===503)
 assert.equal(await count('category'),1)
 const price=+(await one('select price from products where id=$1',[item])).price;assert.equal(price,123);assert.equal(await count('audit_logs'),0);console.log('AU2 price=123 unchanged, category rolled back, audit_logs=0, status=503')
 const actor={role:'store_owner',userId:uid}
 const delivery=read('ManualDeliveryService','billing/manual-delivery.service')
 await assert.rejects(delivery.confirm(ord,actor,{paymentCollected:true,paymentMethod:'cash'}),e=>e.getStatus()===503)
 const after=await one('select status,invoice_attempt_state from orders where id=$1',[ord])
 assert.equal(after.status,'PROCESSING');assert.equal(after.invoice_attempt_state,null)
 console.log('AU8 manual delivery: status 503, PROCESSING, invoice_attempt_state=null')
 const inv=(await one("insert into orders(store_id,status,total,invoice_attempt_state,invoice_payment_method) values($1,'DELIVERED',123,'READY','cash') returning id",[shop])).id
 const recovery=read('InvoiceRecoveryService','billing/invoice-recovery.service')
 const original=await recovery.getBillingDetails(inv,actor)
 assert.ok(original.canEdit)
 const patch={expected:original.details,details:{name:'Minta',address:'Minta utca 5.',postCode:'7600',city:'Pecs',email},reason:'MISSING_DATA'}
 await assert.rejects(recovery.correctBillingDetails(inv,actor,patch),e=>e.getStatus()===503)
 assert.equal((await one('select invoice_billing_details from orders where id=$1',[inv])).invoice_billing_details,null)
 console.log('AU9 billing correction: status 503, invoice_billing_details=null')
 const pay=()=>hook.processPaymentWebhook('stripe',{id:'evt_123',type:'payment_intent.canceled',data:{object:{object:'payment_intent',id:'pi_123',amount:12300,currency:'huf',amount_received:0,status:'canceled',metadata:{order_id:card,session_id:card}}}})
 const ship=()=>hook.processLogisticsWebhook({order_id:ord,status:'SHIPPED'},shop)
 const state=async id=>(await one('select status from orders where id=$1',[id])).status
 await assert.rejects(pay,/SV_TEST webhook_events/);assert.equal(await state(card),'PENDING');console.log('AU3 payment log insert rejected, card=PENDING')
 await assert.rejects(ship,/SV_TEST webhook_events/);assert.equal(await state(ord),'PROCESSING');console.log('AU4 logistics log insert rejected, cash=PROCESSING')
 for(const table of ['webhook_events','audit_logs','login_audit_logs'])await q('drop trigger sv_fault on '+table)
 await recovery.correctBillingDetails(inv,actor,patch)
 assert.equal(await count('audit_logs'),1)
 console.log('AU10 billing correction without failure, audit_logs=1')
 await edit()
 const rows=await q("select metadata from audit_logs where action='PRODUCT_UPDATED'")
 assert.equal(rows.length,1);assert.deepEqual(rows[0].metadata.changes.price,{before:123,after:177})
 assert.equal(+(await one('select price from products where id=$1',[item])).price,177)
 console.log('AU11 control price=177, exactly one PRODUCT_UPDATED 123->177')
 await q('create trigger sv_update before update on orders for each row execute function sv_error()')
 await assert.rejects(ship,/SV_TEST orders/);assert.equal(await count('webhook_events'),0);console.log('AU5 logistics update rejected, webhook_events=0')
 await assert.rejects(pay,/SV_TEST orders/);assert.equal(await count('webhook_events'),1);console.log('AU6 payment update rejected, webhook_events=1')
 await q('drop trigger sv_update on orders')
 await ship();await pay();await sleep(200)
 assert.equal(await state(ord),'SHIPPED');assert.equal(await state(card),'CANCELLED')
 console.log('AU7 no failures, cash=SHIPPED card=CANCELLED webhook_events='+await count('webhook_events'))
 assert.ok((await login()).access_token)
 assert.equal(await count('login_audit_logs'),1)
 const replay=require('fs').readFileSync('src/database/replay-audits.sql','utf8')
 for(let i=0;i<2;i++)await q(replay)
 assert.equal(await count('audit_pending'),0)
 assert.equal((await one("select count(*)::int as n from audit_logs where action='OPTIONAL_TEST'")).n,1)
 console.log('AU12 one login log, two replays, one optional event, no pending events')
 const update=name=>read('ProductService','product/product.service').update(item,{name},actor,shop)
 const name=async()=>(await one('select name from products where id=$1',[item])).name
 const publish=audits.record.bind(audits)
 audits.record=async()=>{throw new Error('simulated stop before publication')}
 try{await update('durable')}finally{audits.record=publish}
 assert.equal(await name(),'durable');assert.equal(await count('audit_pending'),1)
 const pending=await one('select * from audit_pending')
 assert.equal(pending.action,'PRODUCT_UPDATED');assert.equal(pending.entityId,item)
 console.log('AU13 publication interrupted, product updated, one committed pending event')
 await q('create trigger sv_fault before insert on audit_logs for each row execute function sv_error()')
 await audits.onApplicationBootstrap()
 assert.equal(await count('audit_pending'),1)
 await q('drop trigger sv_fault on audit_logs')
 await Promise.all([audits.onApplicationBootstrap(),audits.onApplicationBootstrap(),audits.record({pendingId:pending.id})])
 assert.equal(await count('audit_pending'),0)
 const saved=await q('select * from audit_logs where id=$1',[pending.id])
 assert.deepEqual(saved,[pending])
 console.log('AU14 failed replay retained the row, three competing deliveries, one identical event')
 await q('create trigger sv_fault before insert on audit_pending for each row execute function sv_error()')
 const old=await count('audit_logs')
 await assert.rejects(update('will rollback'),e=>e.getStatus()===503)
 assert.equal(await name(),'durable');assert.equal(await count('audit_logs'),old);assert.equal(await count('audit_pending'),0)
 await q('create trigger sv_fault before insert on audit_logs for each row execute function sv_error()')
 await assert.rejects(audits.record({action:'BLOCKED',entityType:'PRODUCT'}),e=>e.getStatus()===503)
 console.log('AU15 pending insert failed, business change rolled back, direct double failure also 503')
 }finally{await app.close()}
}
run().then(()=>process.exit(0)).catch(e=>{console.error(e.message,e.stack?.split('\n').slice(1,5));process.exit(1)})
