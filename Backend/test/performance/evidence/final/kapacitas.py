"""Recalculate the original admission conditions on completed and interrupted trials."""
from pathlib import Path
import json
import pandas as pd
d=Path(__file__).parent
records=[]
for file in sorted((d/'meres'/'read').glob('*.json')):
 name=file.stem
 if not name.startswith(('confirm','sustain','cal','stress','P1-','tune')): continue
 m=json.loads(file.read_text())
 r=dict(run=name,utc=m['utc'],epoch='I' if m['utc']<'2026-12-24T17:03' else 'II',mode=m['m'],vu=m['vu'],warm=m['warm'],seconds=m['seconds'],think_ms=m['thinkMs'],stopped=m['stopped'],peak=m['peak'],total=m['total'],bad=m['bad'])
 assert r['think_ms']==1000
 a=[json.loads(line) for line in file.with_suffix('.jsonl').read_text().splitlines()]
 r['max_queue_all']=max(x['api'][0]['pool']['waiting'] for x in a)
 if not m.get('finished') or m['stopped'] or None in m['p95']:
  r.update(passed=False,reason='stopped / no stable window')
 else:
  z=a[m['warm']//5:-1]
  secs=(z[-1]['ms']-z[0]['ms'])/1000
  host=(z[-1]['cpu']-z[0]['cpu'])/1e6/secs
  gen=(sum(z[-1]['client'].values())-sum(z[0]['client'].values()))/1e6/secs
  ram=max(i['mem'] for i in z)
  waiting=sum(i['api'][0]['pool']['waiting']>.8*m['vu'] for i in z)
  p95=max(m['p95'])
  checks=dict(latency=p95<1000,errors=m['bad']/m['total']<=.01,host=host<1.7,generator=gen<.8,ram=ram<6.8e9,queue=waiting<3)
  r.update(peak_p95=p95,cpu=host,generator=gen,ram_bytes=ram,queue_violations=waiting,passed=all(checks.values()),reason=','.join(k for k,v in checks.items() if not v))
 records.append(r)
x=pd.DataFrame(records).sort_values('utc')
v=pd.read_csv(d/'adat'/'http.csv')[['run','rps','n','unexpected']]
x=x.merge(v,on='run',how='left')
assert x[x.run.str.startswith('P1-')].passed.sum()==9
assert set(x[x.passed & (x.seconds==300) & (x.epoch=='II')].run)=={'sustain50A','sustain100B','sustain100C'}
assert x[x.run=='stress1000B'].iloc[0].max_queue_all==754
assert x[x.run=='confirm500B'].iloc[0].reason=='host,queue'
assert x[x.run=='confirm250B'].iloc[0].reason=='latency,host,queue'
assert len(x[(x.seconds==300)&(x.passed)])==14
x.to_csv(d/'adat/kapacitas.csv',index=False,encoding='utf-8-sig',float_format='%.6f')
x.to_json(d/'adat/kapacitas.json',orient='records',force_ascii=False,indent=1)
print(x[x.run.str.startswith(('sustain','confirm','stress1000'))][['run','passed','reason']].to_string(index=False))
