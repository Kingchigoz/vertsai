import sys,json,subprocess,datetime,hashlib,pathlib,re
j=json.load(open('.agent/importer/PHASE_6_GATES.json'));prefix=sys.argv[1];keys=sys.argv[2:] or list(j['gates']);target=f'.agent/importer/PHASE_6_GATE_{prefix}.json';records=[]
for key in keys:
 c=['npx','eslint','--max-warnings=0','lib/server/import-financial-policy.ts','tests/import-phase-3-session-repository.test.ts'] if key=='phase6-admin-lint' else j['gates'][key]['command'];log=f'/private/tmp/vertsai-phase6-{prefix}-{key}.log'
 if pathlib.Path(log).exists():raise RuntimeError('never overwrite '+log)
 subprocess.run(['python3','.agent/importer/phase6_capture_sources.py',prefix+'-'+key+'-BEFORE'],check=True)
 start=datetime.datetime.now(datetime.timezone.utc).isoformat();print('START '+key,flush=True)
 with open(log,'w') as output:r=subprocess.run(c,stdout=output,stderr=subprocess.STDOUT)
 subprocess.run(['python3','.agent/importer/phase6_capture_sources.py',prefix+'-'+key+'-AFTER'],check=True)
 text=pathlib.Path(log).read_text();summary={k:int(v) for k,v in re.findall(r'^# (tests|suites|pass|fail|cancelled|skipped|todo) (\d+)$',text,re.M)}
 record={'key':key,'command':c,'started_at':start,'finished_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'exit_code':r.returncode,'log':log,'log_sha256':hashlib.sha256(pathlib.Path(log).read_bytes()).hexdigest(),'summary':summary}
 record['source_before']={ 'path':f'.agent/importer/PHASE_6_SOURCES_{prefix}-{key}-BEFORE.json'};record['source_after']={'path':f'.agent/importer/PHASE_6_SOURCES_{prefix}-{key}-AFTER.json'}
 for field in ['source_before','source_after']:record[field]['sha256']=hashlib.sha256(pathlib.Path(record[field]['path']).read_bytes()).hexdigest()
 records.append(record);pathlib.Path(target).write_text(json.dumps({'status':'running' if key!=keys[-1] else 'completed','records':records},indent=2)+'\n');print('END '+key+' '+json.dumps(record),flush=True)
