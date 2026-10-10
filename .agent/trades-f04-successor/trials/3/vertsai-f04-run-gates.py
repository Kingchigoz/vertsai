from pathlib import Path
import datetime,hashlib,json,re,stat,subprocess,sys,time
root=Path('/Users/king/Documents/vertsai');tmp=Path('/private/tmp')
commands=[('focused', ['node', '--experimental-strip-types', '--test', 'tests/trade-symbols-f04.test.ts', 'tests/trades-f04-successor.test.ts', 'tests/trades-r4-successor.test.ts', 'tests/trade-entry.test.ts', 'tests/trades.test.ts', 'tests/trade-create-action.test.ts', 'tests/tradingview-symbols.test.ts']), ('typescript', ['npx', 'tsc', '--noEmit', '--incremental', 'false']), ('eslint', ['npx', 'eslint', '--max-warnings', '0']), ('fullSuite', ['npm', 'test'])]
record={'startedAtUTC':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gates':{}}
for name,argv in commands:
 log=tmp/f'vertsai-f04-live-{name}.log';started=time.time()
 with log.open('w') as out: result=subprocess.run(argv,cwd=root,stdout=out,stderr=subprocess.STDOUT)
 b=log.read_bytes();item={'status':'PASS' if result.returncode==0 else 'FAIL','exitCode':result.returncode,'argv':argv,'durationSeconds':round(time.time()-started,3),'log':str(log),'sha256':hashlib.sha256(b).hexdigest(),'bytes':len(b)}
 if name in ['focused','fullSuite']:
  lines=b.decode().splitlines();summary={}
  for key in ['tests','suites','pass','fail','cancelled','skipped','todo']:
   hits=[re.fullmatch(r'# '+key+r' (\d+)',line) for line in lines];values=[int(m.group(1)) for m in hits if m];assert values,key;summary[key]=values[-1]
  item['summary']=summary
 record['gates'][name]=item;(tmp/'vertsai-f04-live-gates.json').write_text(json.dumps(record,indent=2)+'\n');print(json.dumps({name:item}),flush=True)
 if result.returncode!=0:sys.exit(result.returncode)
record['completedAtUTC']=datetime.datetime.now(datetime.timezone.utc).isoformat();(tmp/'vertsai-f04-live-gates.json').write_text(json.dumps(record,indent=2)+'\n')
