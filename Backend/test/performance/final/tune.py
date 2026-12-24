"""Re-establish headroom after a machine restart. Existing observations are read, never replaced."""
import subprocess,json,os
from pathlib import Path
out=Path(os.environ['OUT'])
assert os.environ['DATABASE_NAME']=='perf26_p1' and os.environ['PERF_SYNTHETIC']=='yes'
def trial(label,**kw):
 path=out/(label+'.json')
 if not path.exists():
  subprocess.run(['node','--env-file=.env','test/performance/final/read.cjs'],env=dict(os.environ,**{k:str(v) for k,v in kw.items()}))
 m=json.load(path.open())
 if not m.get('finished') or m['stopped'] or None in m['p95']:return False
 s=[json.loads(line) for line in path.with_suffix('.jsonl').open()][1:-1]
 assert all(r['api'][0]['pool']['max']==kw.get('BENCH_POOL',10) for r in s)
 cores=(s[-1]['cpu']-s[0]['cpu'])/(s[-1]['ms']-s[0]['ms'])/1000
 g=lambda r:sum(r['client'].values())
 gen=(g(s[-1])-g(s[0]))/(s[-1]['ms']-s[0]['ms'])/1000
 wait=sum(r['api'][0]['pool']['waiting']>.8*m['vu'] for r in s)
 ok=max(m['p95'])<1000 and m['bad']/m['total']<=.01 and cores<1.7 and gen<.8 and max(r['mem'] for r in s)<6.8e9 and wait<3
 print(json.dumps(dict(label=label,cores=cores,gen=gen,p95=max(m['p95']),wait=wait,passed=ok)),flush=True)
 return ok
approved={}
for v,modes in [(10,'ABC'),(50,'BCA'),(100,'CAB')]:
 for mode in modes:
  if v>10 and approved.get(mode)!={50:10,100:50}[v]:continue
  if trial('cal'+str(v)+mode,SERIES='calibration',MODE=mode,LEVEL=v):approved[mode]=v
print('approved',approved,flush=True)
v=approved['A']
for r,order in enumerate([(10,6,16),(6,16,10),(16,10,6)],1):
 for size in order:trial(f'tune{v}-{r}-p{size}A',SERIES='tune',BENCH_POOL=size,REP=r,LEVEL=v)
