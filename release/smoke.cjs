'use strict';
// Node 24. No production writes. No response bodies or tokens in public reports.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const [mode,configPath,dir,approval]=process.argv.slice(2);
const local=mode==='local',stage=mode==='stage',write=local||stage;
const exact=(s)=>{const u=new URL(s);assert.equal(u.origin,s);assert.equal(u.protocol,'https:');return u.hostname};
function policy(mode,c,approval){
 assert(['read','stage','local'].includes(mode));
 const hosts=[exact(c.api),exact(c.web)];assert.notEqual(c.web,c.api);
 assert.equal(approval,hosts[0]);
 assert.equal(process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0',false);
 if(mode==='local'){
  assert.equal(c.api,'https://127.0.0.1:19443');assert.equal(c.web,'https://127.0.0.1:19444');
  assert.match(c.id,/^qa[a-f0-9]{10}$/);
 }else{
  assert(c.authorized===true);
  if(mode==='stage'){
   assert(hosts.every(h=>/^(staging|qa|test|preview)[.-]/.test(h)&&!h.endsWith('.invalid')));
   assert(c.isolatedDatabase===true&&c.mailSink===true&&c.externalWritesDisabled===true&&c.syntheticOnly===true);
   assert.equal(c.writeApproval,'SYNTHETIC '+c.api+' '+c.web);
  }
 }
}
module.exports=policy;
let c,folder,privatePath,adminPassword,results=[],step='configuration',run;
const secret=()=>crypto.randomBytes(24).toString('base64url');
function record(name,status,data={}){
 const row={name,status,...data};results.push(row);
 console.log(status,name,data.http||'');
 fs.appendFileSync(path.join(folder,'events.jsonl'),JSON.stringify(row)+'\n',{mode:0o600});
}
function finish(){
 const pass=results.length>0&&results.every(r=>r.status!=='FAIL');
 const json={utc:new Date().toISOString(),mode,passed:pass,checks:results,providerAcceptance:false};
 fs.writeFileSync(path.join(folder,'result.json'),JSON.stringify(json,null,2));
 fs.writeFileSync(path.join(folder,'result.md'),'# Smoke · '+mode+' · '+(pass?'PASS':'FAIL')+'\n\n'+json.utc+'\n\n| Próba | Eredmény | HTTP | ms | Kérésazonosító |\n|---|---|---|---:|---|\n'+results.map(x=>'| '+[x.name,x.status,x.http,x.ms,x.requestId].join(' | ')+' |').join('\n')+'\n\nA külső szolgáltatói elfogadás külön szükséges. A read mód nem végez üzleti próbát.\n');
 if(!pass)process.exitCode=1;
}
async function call(name,route,token,body,options={}){
 step=name;
 const {method=body?'POST':'GET',codes=[body?201:200],headers={},web=false,inspect}=options;
 assert(write||['GET','OPTIONS'].includes(method));
 const t=performance.now();
 const res=await fetch((web?c.web:c.api)+route,{method,signal:AbortSignal.timeout(15000),redirect:'manual',
 headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{}),...headers},body:body?JSON.stringify(body):undefined});
 const info={http:res.status,ms:Math.round(performance.now()-t)};
 const id=res.headers.get('x-request-id');if(id&&/^[0-9a-f-]{36}$/.test(id))info.requestId=id;
 const text=await res.text();
 try{
  assert(codes.includes(res.status));assert(!res.headers.has('x-powered-by'));
  if(!web&&local)assert(info.requestId&&res.headers.has('strict-transport-security'));
  if(res.status>=400)assert(!/QueryFailedError|node_modules|stack trace|DATABASE_URL|SQLSTATE| at \w+ \(/i.test(text));
  const data=res.headers.get('content-type')?.includes('json')&&text?JSON.parse(text):text;
  if(inspect)inspect(data,res.headers);
  record(name,'PASS',info);return data;
 }catch(e){record(name,'FAIL',info);throw e}
}
const check=(name,ok)=>{step=name;assert(ok);record(name,'PASS')};
async function readOnly(){
 await call('Next.js bejelentkezési oldal','/login',null,null,{web:true,inspect:(s,h)=>assert(h.get('content-type').includes('text/html')&&s.includes('/_next/'))});
 await call('API életjel','/health/live',null,null,{inspect:x=>assert.equal(x.status,'ok')});
 await call('PostgreSQL, Redis, engedélyezett CORS','/health/ready',null,null,{headers:{Origin:c.web},inspect:(x,h)=>{
  assert.deepEqual(x.checks,{postgres:'up',redis:'up'});assert.equal(x.status,'ready');assert.equal(h.get('access-control-allow-origin'),c.web);
  assert.equal(h.get('access-control-allow-credentials'),'true');
 }});
 await call('CORS idegen eredet','/health/ready',null,null,{headers:{Origin:'https://untrusted.invalid'},inspect:(_,h)=>assert(!h.has('access-control-allow-origin'))});
 await call('CORS előzetes kérés','/auth/login',null,null,{method:'OPTIONS',codes:[204,200],headers:{Origin:c.web,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,content-type'},inspect:(_,h)=>assert.equal(h.get('access-control-allow-origin'),c.web)});
 await call('Swagger zárva','/api/docs',null,null,{codes:[404,403]});
 await call('OAuth szolgáltatólista','/auth/external/providers',null,null,{inspect:x=>assert(!/secret|clientSecret|access_token/i.test(JSON.stringify(x)))});
 for(const p of ['google','microsoft','facebook'])await call('Visszatérési oldal · '+p,'/auth/external/callback/'+p,null,null,{web:true,inspect:(_,h)=>assert.equal(h.get('referrer-policy'),'no-referrer')});
}
const jwt=async (name,a,role)=>{
 const x=await call(name,'/auth/login',null,{email:a.email,password:a.password}, {inspect:(x,h)=>{assert(!h.has('set-cookie'));assert.equal(x.access_token.split('.').length,3)}});
 const claims=JSON.parse(Buffer.from(x.access_token.split('.')[1],'base64url'));
 check(name+' · szerep, jti és lejárat',claims.role===role&&claims.exp>Math.floor(Date.now()/1000)&&claims.exp-claims.iat===3600&&!!claims.jti);
 return x.access_token;
};
const types='HERO TEXT BUTTON IMAGE LOGO NAV PRODUCT_GRID EMPTY_BOX REVIEWS VIDEO DIVIDER PROMOTION COUNTDOWN FAQ GALLERY CAROUSEL SOCIAL_LINKS CATEGORY_GRID NEWSLETTER CONTACT'.split(' ');
const image='data:image/png;base64,'+fs.readFileSync(path.join(__dirname,'sample.png')).toString('base64');
function layout(shop,i){
 let {title,items}=shop;
 const values={
 HERO:{title,subtitle:i?'Letisztult terek, kézzel készült tárgyak':'Kis szériák, természetes anyagok'},
 TEXT:{text:i?'Új műhelykollekció':'Fenntartható választás'},
 BUTTON:{text:'Újdonságok'},IMAGE:{url:image,caption:'Műhelyválogatás'},LOGO:{text:title},
 NAV:{links:[{id:'home',text:'Főoldal',targetPageId:shop.page.id}]},
 PRODUCT_GRID:{title:'Kínálatunk',productIds:items.map(x=>x.id)},EMPTY_BOX:{children:[{id:'badge',type:'TEXT',content:{text:'Kézi munka'},styles:{layoutMode:'free',left:'30px',top:'15px',position:'absolute',width:'190px',height:'55px'}}]},
 REVIEWS:{title:'Vevőink írták'},VIDEO:{caption:'Bemutatófilm helye'},PROMOTION:{title:'Műhelynap',text:'Próbáld ki a MINTA10 kupont!'},
 COUNTDOWN:{title:'Következő nyílt nap',deadline:'2030-05-01T10:00:00.000Z'},
 FAQ:{title:'Gyakori kérdések',itemsText:'Hogyan fizethetek?|Átvételkor.'},
 GALLERY:{title:'Részletek',itemsText:image+'|Műhely'},CAROUSEL:{title:'Válogatás',itemsText:image+'|Műhely'},
 SOCIAL_LINKS:{title:'Közösség'},CATEGORY_GRID:{title:'Kategóriáink'},NEWSLETTER:{title:'Műhelyhírek'},CONTACT:{title:'Kapcsolat',text:'Kérdezz a termékekről a boltnál.'}};
 return types.map(type=>({type,config:{...(type==='EMPTY_BOX'?{content:{},children:values.EMPTY_BOX.children}:{content:values[type]||{}}),styles:type==='EMPTY_BOX'?{height:'110px'}:{layoutMode:'flow'}}}));
}
async function createFixtures(){
 const suffix=crypto.randomBytes(5).toString('hex');
 const state={suffix,accounts:{},shops:[]};
 const save=()=>fs.writeFileSync(privatePath,JSON.stringify(state,null,2),{mode:0o600});
 if(local){
  const token=await jwt('Bootstrap admin',{email:'admin@platform.hu',password:adminPassword},'admin');
  await call('Adminisztrátori hozzáférés','/analytics/platform',token);
 }
 for(const [name,role] of [['owner','store_owner'],['other','store_owner'],['delegate','store_owner'],['buyer','user']]){
  const a=state.accounts[name]={email:name+'-'+suffix+'@example.test',password:secret()};save();
  await call('Regisztráció · '+name,'/user',null,{...a,role});
 }
 const {owner,other,delegate,buyer}=state.accounts;
 const tokens=[await jwt('Tulajdonos',owner,'store_owner'),await jwt('Másik tulajdonos',other,'store_owner')];
 const staff=await jwt('Munkatárs',delegate,'store_owner'),user=await jwt('Vásárló',buyer,'user');
 await call('Vásárló nem admin','/analytics/platform',user,null,{codes:[403]});
 for(let i=0;i<2;i++){
  const t=tokens[i],title=i?'Terra Kerámia':'Menta Textil';
  const s=await call('Bolt · '+title,'/store',t,{name:title+' '+suffix});
  const shop={title,id:s.id,slug:s.slug,items:[]};state.shops.push(shop);save();
  for(let j=0;j<2;j++){
   const name=(i?['Kőris csésze','Mázas tál']:['Len táska','Pamut kendő'])[j];
   const p=await call('Termék · '+name,'/product/store/'+s.id,t,{name,categoryName:(i?['Csészék','Tálak']:['Táskák','Kendők'])[j],price:3200+j*300,stock:18,imageUrl:image});
   shop.items.push({id:p.id,name,price:3200+j*300});
  }
  const p=shop.items[0];
  await call('Ár és audit írása','/product/'+p.id+'?storeId='+s.id,t,{price:3400},{method:'PATCH',codes:[200]});p.price=3400;
  await call('Kupon','/coupon/store/'+s.id,t,{code:'MINTA10',discountType:'PERCENTAGE',discountValue:10});
  const page=await call('Nyitóoldal','/page',t,{storeId:s.id,slug:'kezdo',title:'Kezdőlap',isHome:true});shop.page={id:page.id,slug:page.slug,title:page.title};
  const blocks=layout(shop,i);
  await call('Builder publikálás','/component/store/'+s.id+'/builder',t,{config:{primaryColor:i?'#983c1e':'#176652',backgroundColor:i?'#fff5ec':'#edf8f3'},pages:[{...shop.page,components:blocks}]},{method:'PUT',codes:[200]});
  const stored=await call('Nyilvános komponensek','/component/page/'+page.id);
  check('20 egyedi komponens',stored.length===20&&types.every(type=>stored.some(b=>b.type===type)));
  check('Szabad és strukturált elrendezés',stored.find(b=>b.type==='EMPTY_BOX').config.children[0].styles.layoutMode==='free'&&stored.find(b=>b.type==='TEXT').config.styles.layoutMode==='flow');
  await call('Telepített bővítmények állapota','/installed-plugins/store/'+s.id,t,null,{inspect:x=>assert(!JSON.stringify(x).includes('apiKey'))});
  await call('Bolti XML','/marketplace/feeds/'+s.slug+'/arukereso-xml',null,null,{inspect:x=>assert(x.includes(p.id)&&x.includes(s.slug))});
  const o=await call('Utánvétes próbarendelés','/order',user,{store_id:s.id,customerName:'Próba Elek',customerEmail:buyer.email,city:'Pécs',address:'Minta utca 1.',phone:'0612345678',shippingZip:'7624',total:3400,paymentMethod:'cash',items:[{product_id:p.id,product_name:p.name,quantity:1,unit_price:p.price}]},{headers:{'idempotency-key':crypto.randomUUID()}});
  shop.order=o.id;save();
  await call('Feladás','/order/'+o.id+'?storeId='+s.id,t,{status:'SHIPPED'},{method:'PATCH',codes:[200]});
  await call('Átvétel','/order/'+o.id+'/confirm-delivery?storeId='+s.id,t,{paymentCollected:true,paymentMethod:'cash'},{codes:[200,201]});
  await call('Igazolt vásárlói értékelés','/reviews/store/'+s.id+'/product/'+p.id,user,{rating:5,comment:'A terméket rendben átvettem.'});
  await call('Bolti analitika','/analytics/store/'+s.id,t);
  const logs=await call('Tulajdonosi napló','/audit-logs/store/'+s.id,t);
  check('Napló tartalma és titokszűrés',logs.logs.some(l=>l.entityId===p.id)&&!JSON.stringify(logs).includes(owner.password));
  await call('Idegen napló tiltott','/audit-logs/store/'+s.id,tokens[1-i],null,{codes:[403,404]});
  if(!i){
   const team='/store-team/store/'+s.id;
   const role=await call('Raktáros jogosultsága',team+'/roles',t,{name:'Raktáros',canManageOrders:true});
   await call('Delegált hozzáadása',team+'/members',t,{email:delegate.email,roleId:role.id});
   await call('Rendelés olvasható','/order/'+o.id,staff);
   await call('Munkatárs naplója tiltott','/audit-logs/store/'+s.id,staff,null,{codes:[403,404]});
  }
 }
 await call('Kilépés','/auth/logout',tokens[0],null,{method:'POST',codes:[200,201,204]});
 await call('Visszavont munkamenet','/store/my-stores',tokens[0],null,{codes:[401]});
 save();return state;
}
async function browserRun(state){
 step='Chromium indítás';
 const {chromium}=require('playwright');
 const args=local?['--ignore-certificate-errors-spki-list='+fs.readFileSync(path.join(configPath,'cert-pin'),'utf8')]:[];
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,args});
 try{
  const page=await b.newPage();page.setDefaultTimeout(13000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.name));
  await page.route('**/*',r=>[c.api,c.web].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
  const a=state.accounts.buyer;
  step='UI belépés';
  await page.goto(c.web+'/login');
  await page.getByLabel('Email',{exact:true}).fill(a.email);
  await page.getByLabel('Jelszó',{exact:true}).fill(a.password);
  await page.getByRole('button',{name:'Bejelentkezés',exact:true}).click();
  await page.waitForURL(c.web+'/customer/dashboard');
  await page.reload();await page.waitForLoadState('domcontentloaded');
  check('Böngészős JWT és cookie-határ',await page.evaluate(()=>!!localStorage.getItem('token')&&!document.cookie.includes(localStorage.getItem('token'))));
  for (const shop of state.shops){
   step='Storefront · '+shop.title;
   await page.goto(c.web+'/shop/'+shop.slug);
   await page.getByText(shop.title,{exact:true}).first().waitFor();
   await page.waitForFunction(()=>Array.from(document.images).some(im=>im.src.startsWith('data:image/png')&&im.naturalWidth>10));
   check(step,errors.length===0);
  }
  const shop=state.shops[0],p=shop.items[0];
  step='Kosár';
  await page.goto(c.web+'/shop/'+shop.slug+'/product/'+p.id);
  await page.getByRole('button',{name:/Kosárba rakom/}).click();
  await page.getByRole('link',{name:/Tovább a pénztárhoz/}).click();
  await page.waitForURL('**/checkout*');record(step,'PASS');
  step='Böngészős utánvét';
  await page.waitForFunction(email=>document.querySelector('input[name="email"]')?.value===email,a.email);
  const fields={Név:'Próba Elek',Email:a.email,Telefon:'0612345678',Irányítószám:'7624',Város:'Pécs',Cím:'Minta utca 1.'};
  for(const [label,v] of Object.entries(fields)){
   const input=page.getByLabel(label,{exact:true});
   await input.fill(v);await input.blur();assert.equal(await input.inputValue(),v);
  }
  check('Űrlap érvényes',await page.locator('input[name="email"]').evaluate(el=>el.form.checkValidity()));
  await page.getByRole('button',{name:'Utánvét',exact:true}).click();
  const [res]=await Promise.all([page.waitForResponse(r=>r.url()===c.api+'/order'&&r.request().method()==='POST'),page.getByRole('button',{name:/^Fizetés/}).click()]);
  check('Böngészős utánvétes rendelés',res.status()===201&&!!(await res.json()).id&&errors.length===0);
  await call('Készlet két levonás után','/store/by-slug/'+shop.slug+'?productId='+p.id,null,null,{inspect:x=>assert.equal(x.products[0].stock,16)});
 }finally{await b.close()}
}
async function main(){
 assert(dir&&configPath&&approval);
 if(local){
  const read=n=>fs.readFileSync(path.join(configPath,n),'utf8').trim();
  const env=require('node:util').parseEnv(read('backend.env'));
  assert.equal(new URL(env.DATABASE_URL).pathname,'/qa_release');assert.equal(new URL(env.DATABASE_URL).hostname,'localhost');
  c={api:env.BACKEND_URL,web:env.FRONTEND_URL,id:read('id')};adminPassword=env.INITIAL_ADMIN_PASSWORD||read('admin.private');
 }else c=JSON.parse(fs.readFileSync(configPath,'utf8'));
 policy(mode,c,approval);fs.mkdirSync(dir,{mode:0o700});folder=dir;
 privatePath=path.join(local?configPath:path.dirname(configPath),'credentials-'+crypto.randomUUID()+'.json');
 await readOnly();
 if(write){
  if(local&&fs.existsSync(path.join(configPath,'demo.ready'))){
   const state=JSON.parse(fs.readFileSync(path.join(configPath,'demo.ready'),'utf8'));
   for(const shop of state.shops)await call('Mentett bolt · '+shop.title,'/component/page/'+shop.page.id,null,null,{inspect:x=>assert.equal(x.length,20)});
   record('Meglévő minta megtartva, nincs új írás','PASS');
  }else{
   if(local&&fs.existsSync(path.join(configPath,'seed.lock')))throw Error('check previous run');
   if(local)fs.writeFileSync(path.join(configPath,'seed.lock'),'started',{flag:'wx'});
   const previous=local&&fs.existsSync(path.join(configPath,'smtp.ok'))?fs.readFileSync(path.join(configPath,'smtp.ok'),'utf8').trim().split('\n').length:0;
   const state=await createFixtures();
   await browserRun(state);
   if(local){
    step='Három SMTP átvétel';
    let count=0;
    for(let i=0;i<30;i++){
     if(fs.existsSync(path.join(configPath,'smtp.ok')))count=fs.readFileSync(path.join(configPath,'smtp.ok'),'utf8').trim().split('\n').length;
     if(count-previous>=3)break;
     await new Promise(r=>setTimeout(r,300));
    }
    check(step,count-previous===3);
   }
   if(local)fs.copyFileSync(privatePath,path.join(configPath,'demo.ready'),fs.constants.COPYFILE_EXCL);
  }
 }
}
if(require.main===module)main().catch(e=>{
 if(folder&&!results.some(x=>x.status==='FAIL'))record(step,'FAIL',{kind:e.name});
 console.error('Megszakadt:',step,e.name);process.exitCode=1;
}).finally(()=>{if(folder)finish()});
