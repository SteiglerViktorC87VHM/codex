"""Read the JSON parts of REQUEST_LOG=true service output. No request parameters."""
import sys,json,re,collections,math
from pathlib import Path
src=Path(sys.argv[1])
rows={}
for line in src.open(errors='replace'):
 pos=line.find('{"requestId"')
 if pos<0:continue
 try:r=json.JSONDecoder().raw_decode(line[pos:])[0]
 except ValueError:continue
 if re.fullmatch('[a-f0-9-]{36}',str(r.get('requestId'))) and isinstance(r.get('status'),int) and isinstance(r.get('durationMs'),int):
  rows[r['requestId']]=r
if not rows:raise SystemExit('No HTTP events. Check REQUEST_LOG and time window.')
t=sorted(r['durationMs'] for r in rows.values())
errors=[k for k,r in rows.items() if r['status']>=500]
print(json.dumps(dict(samples=len(rows),status=collections.Counter(r['status'] for r in rows.values()),
 serverErrorPercent=round(100*len(errors)/len(rows),3),p95_ms=t[math.ceil(.95*len(t))-1],
 sample5xxRequestIds=errors[:8],scope='supplied log, server time only'),indent=2))
