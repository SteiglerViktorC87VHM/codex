// Isolated lab only. No provider request, real provider identifiers never supplied.
'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const D=process.env.LAB_PATH;
async function go(){
 const state=JSON.parse(fs.readFileSync(D+'/demo.ready'));
 const env=require('node:util').parseEnv(fs.readFileSync(D+'/backend.env','utf8'));
 assert.equal(env.BACKEND_URL,'https://127.0.0.1:19443');
 assert.equal(new URL(env.DATABASE_URL).pathname,'/qa_release');
 assert.equal(new URL(env.DATABASE_URL).hostname,'localhost');
 assert.equal(process.env.NODE_EXTRA_CA_CERTS,D+'/cert.pem');
 assert.notEqual(process.env.NODE_TLS_REJECT_UNAUTHORIZED,'0');
 const password=env.INITIAL_ADMIN_PASSWORD||fs.readFileSync(D+'/admin.private','utf8').trim();
 const request=async(route,token,data,expected=data?[201]:[200])=>{
  const r=await fetch(env.BACKEND_URL+route,{method:data?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:data?JSON.stringify(data):undefined,redirect:'error',signal:AbortSignal.timeout(8000)});
  assert(expected.includes(r.status),'status '+r.status);
  return r.json();
 };
 const login=async a=>(await request('/auth/login',null,a)).access_token;
 const admin=await login({email:'admin@platform.hu',password}),owner=await login(state.accounts.owner),other=await login(state.accounts.other);
 const store_id=state.shops[0].id;
 const defs=[['stripe-payment','payment'],['billingo-invoice','invoice'],['easypost-shipping','logistics']];
 const catalog=await request('/plugins',admin);
 assert(Array.isArray(catalog));
 const installed=await request('/installed-plugins/store/'+store_id,owner);
 for(const [identifier,category] of defs){
  const fields=[{name:'apiKey',label:'Tesztkulcs',type:'password'}];
  if(category==='invoice')fields.push({name:'blockId',label:'Tömb',type:'number'});
  const ui_manifest=category==='payment'?{authType:'OAUTH',actionUrl:'/stripe/connect'}:{authType:'API_KEY',fields};
  const p=catalog.find(x=>x.identifier===identifier)||await request('/plugins',admin,{name:identifier,identifier,category,version:'1',sdk_version:'1',ui_manifest});
  assert.equal(p.category,category);
  if(category==='payment'){console.log(identifier,'catalog only, no Connect call');continue}
  const key='synthetic-'+crypto.randomUUID();
  const i=installed.find(x=>x.plugin_id===p.id)||await request('/installed-plugins',owner,{plugin_id:p.id,store_id,enabled:false,config:{apiKey:key,...(category==='invoice'?{blockId:1}:{})}});
  assert(!JSON.stringify(i).includes(key));
  const read=await request('/installed-plugins/'+i.id,owner);
  assert(!JSON.stringify(read).includes('synthetic-')&&!read.enabled);
  await request('/installed-plugins/'+i.id,other,null,[403,404]);
  console.log(identifier,'disabled, masked, foreign access denied');
 }
}
go().catch(e=>{console.error('FAIL',e.name,/^status [0-9]+$/.test(e.message)?e.message:e.stack.split('\n').find(x=>x.includes('plugins.cjs:'))?.match(/plugins.cjs:\d+/)?.[0]);process.exitCode=1});
