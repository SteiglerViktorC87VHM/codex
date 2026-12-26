const test=require('node:test'),assert=require('node:assert/strict'),policy=require('./smoke.cjs');
const api='https://qa-api.example.test',web='https://qa-web.example.test';
const c={api,web,authorized:true,isolatedDatabase:true,mailSink:true,externalWritesDisabled:true,syntheticOnly:true,writeApproval:'SYNTHETIC '+api+' '+web};
const check=(mode,cfg=c,target='qa-api.example.test')=>policy(mode,cfg,target);
test('explicit read only',()=>{check('read',{api,web,authorized:true});assert.throws(()=>check('read',{api,web}));assert.throws(()=>check('prod'))});
test('isolated stage only',()=>{check('stage');for(const key of Object.keys(c))assert.throws(()=>check('stage',{...c,[key]:false}))});
test('wrong host, redirects or production',()=>{
 for(const api of ['https://api.example.test','http://qa-api.example.test','https://qa-api.example.test/page','https://qa-api.example.test@api.example.test']){
  assert.throws(()=>check('stage',{...c,api,writeApproval:'SYNTHETIC '+api+' '+web},new URL(api).hostname));
 }
 assert.throws(()=>check('stage',c,'other.example.test'));
});
test('local loopback is pinned',()=>{
 assert.throws(()=>check('local',c));
 check('local',{api:'https://127.0.0.1:19443',web:'https://127.0.0.1:19444',id:'qa0000000000'},'127.0.0.1');
});
