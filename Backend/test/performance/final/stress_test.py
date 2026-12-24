from pathlib import Path
import tempfile,subprocess,os,json
with tempfile.TemporaryDirectory() as test:
 for mode in 'ABC':
  name=Path(test)/('P1-1'+mode)
  name.with_suffix('.json').write_text(json.dumps(dict(finished=True,warm=0,bad=0,total=1000,vu=100,p95=[1001 if mode=='A' else 150],stopped='')))
  name.with_suffix('.jsonl').write_text(''.join(json.dumps(dict(cpu=(1800000 if mode=='B' else 900000)*i,client=dict(user=100000*i),mem=100,ms=i*1000,api=[dict(pool=dict(waiting=99 if mode=='C' else 0))]))+'\n' for i in range(5)))
 result=subprocess.check_output(['python',str(Path(__file__).resolve().with_name('stress.py'))],env=dict(os.environ,DATABASE_NAME='perf26_p1',PERF_SYNTHETIC='yes',OUT=test),cwd=test)
 assert [[k for k,v in json.loads(line)['gates'].items() if not v] for line in result.splitlines()]==[['latency'],['host'],['queue']]
 for mode in 'ABC':
  name=Path(test)/('P1-1'+mode)
  name.with_suffix('.json').write_text(json.dumps(dict(finished=True,p95=[None]*3,stopped='resource')))
  name.with_suffix('.jsonl').write_text('')
 result=subprocess.check_output(['python',str(Path(__file__).resolve().with_name('stress.py'))],env=dict(os.environ,DATABASE_NAME='perf26_p1',PERF_SYNTHETIC='yes',OUT=test),cwd=test)
 assert [json.loads(line)['stopped'] for line in result.splitlines()]==['resource']*3
