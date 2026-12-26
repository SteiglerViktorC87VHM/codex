"""Summarize selected smoke reports without copying credentials, URLs, response bodies or raw events."""
import json,sys,datetime
from pathlib import Path
if len(sys.argv)<3:raise SystemExit('python3 release/collect.py NEW_DIR RUN_DIR [RUN_DIR ...]')
out=Path(sys.argv[1])
rows=[]
for i,p in enumerate(sys.argv[2:],1):
 s=json.loads((Path(p)/'result.json').read_text())
 mode=s['mode']
 if mode not in ('local','stage','read'):raise SystemExit('mode')
 checks=s['checks']
 passed=sum(c['status']=='PASS' for c in checks)
 stamp=datetime.datetime.fromisoformat(s['utc']).isoformat()
 rows.append(dict(run=i,utc=stamp,mode=mode,checks=len(checks),passed=passed,ok=bool(s['passed'] and passed==len(checks) and passed),externalAcceptance=False))
out.mkdir(mode=0o700)
(out/'summary.json').write_text(json.dumps(rows,indent=2))
(out/'summary.md').write_text('# Technikai összesítő\n\n| Futás | UTC | Mód | Siker / összes | Döntés |\n|---|---|---|---|---|\n'+''.join('| {run} | {utc} | {mode} | {passed}/{checks} | '.format(**r)+('PASS' if r['ok'] else 'FAIL')+' |\n' for r in rows)+'\nA szolgáltatói és felhasználói elfogadás külön döntés. A read mód és az ismételt, csak olvasó helyi próba nem igazolja az írási műveleteket.\n')
if not all(r['ok'] for r in rows):sys.exit(1)
