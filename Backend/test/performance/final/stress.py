"""One local ladder per mode, after completed P1. Only for the disposable read.cjs fixture."""
import os,subprocess,json,sys
from pathlib import Path
assert os.environ['DATABASE_NAME']=='perf26_p1' and os.environ['PERF_SYNTHETIC']=='yes'
raw=Path(os.environ['OUT'])
def check(label):
 m=json.load((raw/(label+'.json')).open())
 assert m.get('finished')
 if m['stopped'] or any(p is None for p in m['p95']):
  print(json.dumps(dict(label=label,stopped=m['stopped'],gates={'normal':False})),flush=True)
  return False
 t=[json.loads(line) for line in (raw/(label+'.jsonl')).open()]
 t=t[m['warm']//5:-1]
 cores=(t[-1]['cpu']-t[0]['cpu'])/(t[-1]['ms']-t[0]['ms'])/1000
 g=lambda r:sum(r['client'].values())
 gen=(g(t[-1])-g(t[0]))/(t[-1]['ms']-t[0]['ms'])/1000
 ram=max(r['mem'] for r in t)
 wait=sum(r['api'][0]['pool']['waiting']>.8*m['vu'] for r in t)
 gates={'latency':max(m['p95'])<1000,'errors':m['bad']/m['total']<=.01,'host':cores<1.7,'generator':gen<.8,'ram':ram<6.8e9,'queue':wait<3,'normal':not m['stopped']}
 print(json.dumps(dict(label=label,cores=cores,gen=gen,ram=ram,peak_p95=max(m['p95']),wait=wait,gates=gates)),flush=True)
 return all(gates.values())
for mode in 'ABC':
 if not all(check('P1-'+str(r)+mode) for r in [1,2,3]):continue
 for level in (250,500,1000,2500,5000,10000):
  label='stress'+str(level)+mode
  if not (raw/(label+'.json')).exists():
   r=subprocess.run(['node','--env-file=.env','test/performance/final/read.cjs'],env=dict(os.environ,SERIES='stress',MODE=mode,HEADROOM='verified',LEVEL=str(level)))
   if r.returncode and not (raw/(label+'.json')).exists():sys.exit(r.returncode)
  if not check(label):break
