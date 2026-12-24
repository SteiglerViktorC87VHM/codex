"""Confirm the last local calibration with remaining headroom. Fall back only if needed."""
import json,os,subprocess
from pathlib import Path
out=Path(os.environ['OUT'])
gates=[json.loads(line) for line in Path(os.environ['GATE_LOG']).read_text().splitlines() if line.startswith('{"label":')]
for mode in 'ABC':
 for v in [100,50,10]:
  if not any(row['label']==f'cal{v}{mode}' and row['passed'] for row in gates):continue
  name=out/f'sustain{v}{mode}.json'
  if not name.exists():subprocess.run(['node','--env-file=.env','test/performance/final/read.cjs'],env=dict(os.environ,SERIES='sustain',LEVEL=str(v),MODE=mode))
  m=json.load(name.open())
  if not m.get('finished') or m['stopped'] or None in m['p95']:continue
  data=[json.loads(x) for x in name.with_suffix('.jsonl').open()][6:-1]
  secs=(data[-1]['ms']-data[0]['ms'])/1000
  cores=(data[-1]['cpu']-data[0]['cpu'])/1e6/secs
  gen=(sum(data[-1]['client'].values())-sum(data[0]['client'].values()))/1e6/secs
  waiting=sum(x['api'][0]['pool']['waiting']>.8*v for x in data)
  ok=max(m['p95'])<1000 and m['bad']/m['total']<=.01 and cores<1.7 and gen<.8 and max(x['mem'] for x in data)<6.8e9 and waiting<3
  print(json.dumps(dict(label=name.stem,cores=cores,gen=gen,waiting=waiting,passed=ok)),flush=True)
  if ok:break
