"""Recompute the evidence tables. No synthesized latency samples."""
import numpy as np,pandas as pd, json,statistics,math
from pathlib import Path
from collections import Counter
home=Path(__file__).resolve().parent
raw=home/'meres'; out=home/'adat'; out.mkdir(exist_ok=True)
def write(name,rows):
 if not len(rows):return
 frame=pd.DataFrame(rows)
 frame.to_csv(out/(name+'.csv'),encoding='utf-8-sig',float_format='%.6f',index=False)
 frame.to_json(out/(name+'.json'),orient='records',force_ascii=False,indent=1)
def pct(x,q):return x[math.ceil(q*len(x))-1] if len(x) else None
def summarize(d,seconds):
 x=sorted(d.ms);n=len(x)
 stats=dict(n=n,min_ms=x[0],mean_ms=np.mean(x),median_ms=statistics.median(x),p90=pct(x,.90),p95=pct(x,.95),p99=pct(x,.99),p999=pct(x,.999) if n>=10000 else None,max_ms=x[-1],sd_ms=np.std(x,ddof=1) if n>1 else None)
 hits=sum(d.cache=='HIT');miss=sum(d.cache=='MISS')
 return dict(**stats,rps=n/seconds if seconds else None,ok_s=(n-d.bad.sum())/seconds if seconds else None,unexpected=d.bad.sum(),error_pct=100*d.bad.mean(),timeout=d.timeout.sum(),status=json.dumps(dict(sorted(Counter(d.status).items()))),bytes_d=d.bytes.sum(),mean_bytes=d.bytes.mean(),hit=hits,miss=miss,hit_pct=100*hits/(hits+miss) if hits+miss else None)
def jsonl(p):
 return [json.loads(s) for s in p.open() if s.startswith('{') and s.strip().endswith('}')]
def cpu(x):return x['user']+x['system']
def read():
 endpoint=[];resources=[];detail=[];cold=[];cross=[];per_min=[];series={};trials=[];node=[];history=[]
 for f in sorted((raw/'read').glob('*.json')):
  m=json.load(f.open())
  if not m.get('finished'):continue
  label=m['label'];seconds=m['seconds'];w=m['warm']
  key=dict(run=label,mode=m['m'],vu=m['vu'],nodes=m['nodes'])
  full=pd.read_csv(f.with_suffix('.csv'),low_memory=False)
  for _,row in full[full.start_ms.isin(['first','repeat'])].iterrows():cold.append({**key,**row.to_dict()})
  full.start_ms=pd.to_numeric(full.start_ms,errors='coerce')
  d=full[(full.start_ms>=w*1000)&(full.start_ms<(w+seconds)*1000)].copy()
  if not len(d):continue
  t=jsonl(f.with_suffix('.jsonl'))
  a,b=t[w//5],t[-2]
  if b['ms']<a['ms']+100:continue
  interval=(b['ms']-a['ms'])/1000
  ts=[r for r in t if a['ms']<=r['ms']<=b['ms']]
  meta={**key,'app':m['app'],'program':m['commit'],'utc':m['utc'],'warm':w,'seconds':seconds,'stopped':m['stopped'],'initiated_all':m['launched'],'complete_all':m['completed'],'stable_started':sum((d.endpoint%3)==0),'stable_ended':sum(d.endpoint%3==2)}
  trials.append(meta)
  detail.append({**key,**summarize(d,seconds)})
  for k,g in d.groupby('endpoint'):endpoint.append({**key,'endpoint':k,**summarize(g,seconds)})
  if label.startswith(('P1-','P2-')):
   series.setdefault((label[:2],m['m']),[]).append(d)
   for minute,h in d.groupby(((d.start_ms-1000*w)//60000).astype(int)):
    per_min.append({**key,'minute':minute+1,**summarize(h,min(60,seconds))})
  if 'shop' in d.columns:
   for shop,g in d.groupby('shop'):
    probes=g[g.endpoint==11]
    cross.append(dict(**key,shop=shop,n=len(g),bad=g.bad.sum(),probes=len(probes),denied=sum(probes.status==403)))
  def apis(x,k):return sum(r[k] for r in x['api'])
  def diff(k):return apis(b,k)-apis(a,k)
  def delta(k,q):return int(b[k][q])-int(a[k][q])
  def cache(x,field):return sum(r['cache'][scope][field] for r in x['api'] if r.get('cache') for scope in ['page','component'])
  def cc(field):return cache(b,field)-cache(a,field)
  def cost(r):return sum(cpu(u['cpu']) for u in r['api'])
  def pool(r,q):return sum(u['pool'][q] for u in r['api'] if u.get('pool'))
  def rss(r):return sum(u['mem']['rss'] for u in r['api'])/2**20
  def peak(q):return max(pool(r,q) for r in ts)
  for i,api in enumerate(b['api']):
   old=a['api'][i]
   node.append({**key,'node':i,'http':sum(d.node==i),'sql':api['sql']-old['sql'],'cpu_s':(cpu(api['cpu'])-cpu(old['cpu']))/1e6,'pool':api['pool']['max']})
  for left,right in zip(ts,ts[1:]):
   s=(right['ms']-left['ms'])/1000
   history.append({**key,'s':right['ms']/1000-w,'rps':(right['total']-left['total'])/s,'cores':(right['cpu']-left['cpu'])/1e6/s,'api_cores':(cost(right)-cost(left))/1e6/s,'rss_mib':rss(right),'wait':pool(right,'waiting'),'sql_s':(apis(right,'sql')-apis(left,'sql'))/s})
  n=b['total']-a['total']
  resources.append(dict(**key,interval=interval,completed_http=n,peak_inflight=d.inflight.max(),avg_inflight=d.ms.sum()/1000/seconds,cpu_cores=(b['cpu']-a['cpu'])/1e6/interval,api_cores=(cost(b)-cost(a))/1e6/interval,gen_cores=(cpu(b['client'])-cpu(a['client']))/1e6/interval,gen_mib=max(r['rss'] for r in ts)/2**20,response_mib_s=(b['bytesIn']-a['bytesIn'])/2**20/interval,api_rss_mib=max(map(rss,ts)),api_heap_mib=max(sum(u['mem']['heapUsed'] for u in r['api']) for r in ts)/2**20,gc=diff('gc'),gc_ms=diff('gcMs'),loop_p99_max=max(u['loopP99'] for r in ts for u in r['api']),sql=diff('sql'),sql_per_http=diff('sql')/n,sql_ms_mean=diff('sqlMs')/diff('sql'),sql_ge100=diff('slow'),pool_limit=pool(b,'max'),max_connected=peak('connected'),max_busy=peak('peakBusy'),max_wait=peak('peakWait'),pg_connections=max(r['pg']['numbackends'] for r in ts),pg_active=max(int(r['pg']['active']) for r in ts),pg_lock_max=max(int(r['pg']['locks']) for r in ts),deadlocks=delta('pg','deadlocks'),commits=delta('pg','xact_commit'),rollback=delta('pg','xact_rollback'),redis_in_mib=delta('r','total_net_input_bytes')/2**20,redis_out_mib=delta('r','total_net_output_bytes')/2**20,redis_commands=delta('r','total_commands_processed'),redis_memory=max(int(r['r']['used_memory']) for r in ts),redis_max_keys=max(int(r['r'].get('db0','keys=0').split(',')[0][5:]) for r in ts),redis_expired=delta('r','expired_keys'),redis_evicted=delta('r','evicted_keys'),redis_refused=delta('r','rejected_connections'),lru_bytes=max(sum((u.get('cache') or {}).get('payload',0) for u in r['api']) for r in ts),lru_evict=sum((u.get('cache') or {}).get('evicted',0) for u in b['api'])-sum((u.get('cache') or {}).get('evicted',0) for u in a['api']),lru_ttl=sum((u.get('cache') or {}).get('expired',0) for u in b['api'])-sum((u.get('cache') or {}).get('expired',0) for u in a['api']),local_hits=cc('localHits'),redis_hits=cc('redisHits'),fills=cc('fills'),fallbacks=cc('fallbacks')))
 pooled=[]
 for (p,m),frames in series.items():
  combined=pd.concat(frames)
  for k,g in [('all',combined),*combined.groupby('endpoint')]:
   pooled.append(dict(profile=p,mode=m,endpoint=k,runs=len(frames),**summarize(g,(300 if p=='P1' else 15)*len(frames))))
 for label,rows in zip(['futas','vegpont','http','eroforras','hideg','tenant','perc','egyesitett','peldany','idosor'],[trials,endpoint,detail,resources,cold,cross,per_min,pooled,node,history]):write(label,rows)
if __name__=='__main__':read()
def mixed():
 stages=[];resource=[];series=[];checks=[];individual=[];pool={};by_node=[]
 for f in sorted((raw/'mixed').glob('*.jsonl')):
  label=f.stem;j=jsonl(f)
  if not j:continue
  if j[-1]['event']!='invariants':continue
  checks.append({'run':label,'commit':j[0]['commit'],**j[-1]})
  frame=pd.read_csv(f.with_suffix('.csv'))
  frame['bad']=1-frame.expected
  for stage in (r for r in j if r['event']=='stage' and r['clients']):
   name=stage['label'];seconds=stage['seconds']
   h=frame[frame.stage==name];d=h[h.port>0]
   ops=h[h.port==0];n=len(d)
   key=dict(run=label,mode=label[-1],stage=name,vu=stage['clients'])
   assert n==stage['http']['count'] and len(ops)==stage['operations']['count']
   for level,x in [('http',d),('op',ops)]:
    stages.append(dict(**key,level=level,seconds=seconds,**summarize(x,seconds)))
    if name=='steady' and label.startswith('r'):pool.setdefault((level,label[-1]),[]).append((seconds,x))
    for k,g in x.groupby('action'):individual.append(dict(**key,level=level,action=k,**summarize(g,seconds)))
   samples=[r for r in j if r['event']=='sample' and r.get('stage')==name]
   a,b=samples[0],samples[-1]
   delta=lambda k: b[k]-a[k]
   df=lambda k:sum(u[k] for u in b['node'])-sum(u[k] for u in a['node'])
   rss=lambda r:sum(u['memory']['rss'] for u in r['node'])/2**20
   for idx,api in enumerate(b['node']):
    by_node.append(dict(**key,replica=idx,http=sum(d.port==4055+idx),sql=api['sqlCalls']-a['node'][idx]['sqlCalls'],cpu_s=(cpu(api['cpu'])-cpu(a['node'][idx]['cpu']))/1e6))
   resource.append(dict(**key,peak_inflight=d.inflight.max(),mean_inflight=d.ms.sum()/1000/seconds,sql=df('sqlCalls'),sql_per_http=df('sqlCalls')/n,sql_mean_ms=df('sqlMs')/max(1,df('sqlCalls')),sql_gt100=df('slow'),gc=df('gcCount'),gc_ms=df('gcMs'),redis_in_mib=delta('redisInput')/2**20,redis_out_mib=delta('redisOutput')/2**20,redis_cmd=delta('redisCommands'),redis_peak=max(r['redisBytes'] for r in samples),redis_exp=delta('redisExpired'),pg_max=max(r['pg']['connections'] for r in samples),pg_lock_max=max(r['pg']['lock_waits'] for r in samples),pg_deadlocks=b['pgdb']['deadlocks']-a['pgdb']['deadlocks'],pg_commits=int(b['pgdb']['xact_commit'])-int(a['pgdb']['xact_commit']),pg_rollback=int(b['pgdb']['xact_rollback'])-int(a['pgdb']['xact_rollback']),api_cores=sum(cpu(y['cpu'])-cpu(x['cpu']) for x,y in zip(a['node'],b['node']))/seconds/1e6,api_peak_mib=max(rss(r) for r in samples),gen_cores=(cpu(b['client'])-cpu(a['client']))/seconds/1e6,gen_mib=max(r['rss'] for r in samples)/2**20,peak_queue=max(u['queue'] for r in samples for u in r['node']),max_loop_p99=max(u['loopP99'] for r in samples for u in r['node'])))
   if label.startswith('soak') and name=='steady':
    # Adjacent half-open 60 s periods. Exclude the fractional tail from trend plots.
    for minute in range(round(seconds/60)):
     seg=d[(d.start_ms>=minute*60000)&(d.start_ms<(minute+1)*60000)]
     minute_samples=samples[minute*12+1:(minute+1)*12+1]
     if not minute_samples or not len(seg):continue
     series.append(dict(minute=minute+1,**summarize(seg,60),rss_mib=np.mean([rss(r) for r in minute_samples]),heap_mib=np.mean([sum(u['memory']['heapUsed'] for u in r['node'])/2**20 for r in minute_samples]),conn_max=max(r['pg']['connections'] for r in minute_samples),queued_max=max(u['queue'] for r in minute_samples for u in r['node']),db_mib=minute_samples[-1]['pgdb']['bytes']/2**20))
 united=[dict(level=l,mode=m,**summarize(pd.concat([x for _,x in rows]),sum(s for s,_ in rows))) for (l,m),rows in pool.items()]
 for name,data in zip(['vegyes','vegyes_eroforras','tartossag','vegallapot','muvelet','vegyes_egyesitett','vegyes_peldany'],[stages,resource,series,checks,individual,united,by_node]):write(name,data)
def reps():
 records=[];effects=[]
 for p,f in [('P1','http'),('P2','http'),('P3','vegyes')]:
  if not (out/(f+'.csv')).exists():continue
  x=pd.read_csv(out/(f+'.csv'))
  if p=='P3':x=x[(x.stage=='steady')&(x.level=='http')&x.run.str.startswith('r')]
  else:x=x[x.run.str.startswith(p+'-')]
  if len(x)!=9:continue
  for stat in ['p95','p99','rps','mean_ms']:
   groups={m:list(g.sort_values('run')[stat]) for m,g in x.groupby('mode')}
   for mode,values in groups.items():
    records.append(dict(profile=p,mode=mode,metric=stat,n=len(values),mean=np.mean(values),median=np.median(values),sd=np.std(values,ddof=1),low=min(values),high=max(values)))
   for a,b in [('A','B'),('A','C'),('B','C')]:
    pc=100*(np.array(groups[b])/np.array(groups[a])-1)
    effects.append(dict(profile=p,metric=stat,base=a,other=b,rep1=pc[0],rep2=pc[1],rep3=pc[2],median=np.median(pc),sd=np.std(pc,ddof=1)))
 write('ismetles',records);write('paronkent',effects)
if __name__=='__main__':mixed();reps()
def more():
 series=[]
 for folder in ['race','race_after']:
  for f in sorted((raw/folder).glob('*.log')):
   log=f.read_text();rows=jsonl(f);pay=rows[0];end=rows[-1]
   expected={'orders':53,'attempts':53,'items':53,'reservations':0,'stock':99,'used':1}
   assert end==expected and pay['success']==1
   series.append(dict(batch=folder,trial=f.stem,commit=log.splitlines()[0],**pay,**end,**{r['label']:str(dict(Counter(row['status'] for row in r['rows']))) for r in rows[1:-1]}))
 write('foglalas',series)
 f=json.load(open(raw/'fault.json'));rows=[]
 for stage,r in f['trafficByPhase'].items():
  rows.append(dict(phase=stage,n=len(r),errors=sum(a['status']!=200 for a in r),timeout=sum(bool(a.get('timeout')) for a in r),status=json.dumps(dict(Counter(a['status'] for a in r))),p95_ms=pct(sorted(a['ms'] for a in r),.95),max_ms=max(a['ms'] for a in r)))
 write('kieses',rows)
 rows=[]
 def nodes(n):
  yield n
  for child in n.get('Plans',[]):yield from nodes(child)
 for m in 'ABC':
  for r in json.load(open(raw/('plan'+m+'.json')))['trials']:
   plans=[p['plan'] for p in r['plans']]
   allnodes=[node for p in plans for node in nodes(p['Plan'])]
   rows.append(dict(mode=m,shop=r['slug'],kind=r['name'],bytes=r['bytes'],selects=len(plans),json_median=statistics.median(r['stringify']),ms_explain=sum(p['Execution Time'] for p in plans),indexes=', '.join(sorted(set(n['Index Name'] for n in allnodes if 'Index Name' in n))),sequential=', '.join(n['Relation Name'] for n in allnodes if n['Node Type']=='Seq Scan')))
 write('tervek',rows)
 samples=[]
 for file in sorted((raw/'browser').glob('*.jsonl')):
  for s in jsonl(file):
   if not s.get('samples'):continue
   for i,x in enumerate(s['samples']):
    g=x['profile']['geometry'];ed=x['editing'];web=x['shop']
    samples.append(dict(test=file.stem,blocks=s['size'],cycle=i+1,load=x['loadMs'],save=x['saveMs'],save_bytes=x['saveBytes'],undo=x['undoMs'],redo=x['redoMs'],resize=g['resizeMs'],move=g['dropMs'],guided=g['guided'],error_px=abs(g['actual']-g['offset']),heap=x['builder']['heapMiB'],shop_heap=x['storefront']['heapMiB'],edit=x['interactions']['editMs'],long_tasks=len(ed['long']),long_ms=sum(ed['long']),react=x['interactions']['reactCommits'],shop_lcp=web.get('lcp'),shop_cls=web.get('cls'),shop_ttfb=web['ttfb'],shop_bytes=web['transfer'],shop_script_s=web.get('ScriptDuration'),builder_ttfb=ed['ttfb'],builder_lcp=ed.get('lcp'),builder_cls=ed.get('cls'),builder_js_s=ed.get('ScriptDuration'),layout_s=ed.get('LayoutDuration'),image_bytes=(x.get('imageUpload') or {}).get('bytes')))
 write('bongeszo',samples)
if __name__=='__main__':more()
