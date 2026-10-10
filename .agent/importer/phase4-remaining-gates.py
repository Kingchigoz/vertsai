import json,pathlib,subprocess,time,re
root=pathlib.Path.cwd(); prior=json.loads((root/'.agent/importer/PHASE_3_CORRECTION_VERIFICATION.json').read_text());out=root/'.agent/importer/PHASE_4_GATES.json'
data=json.loads(out.read_text()) if out.exists() else {'version':1,'gates':{}}
commands={n:prior['gates'][n]['command'] for n in ['focused','slice11','slice10','accepted','foundations','legacy','ui-calendar']}
commands={'phase4-focused':['node','--experimental-strip-types','--test',*[f'tests/import-phase-4-{n}.test.ts'for n in ['worker-contract','worker-repository','worker-route','progress','retention','ui','end-to-end','hashes']]],**commands}
for name,command in commands.items():
 if name not in ['foundations','legacy','ui-calendar']:continue
 log=f'/private/tmp/vertsai-phase4-preserved-{name}.log';started=time.monotonic()
 with open(log,'w')as f:p=subprocess.run(command,stdout=f,stderr=subprocess.STDOUT,cwd=root)
 text=pathlib.Path(log).read_text();summary={k:int(v) for k,v in re.findall(r'^# (tests|suites|pass|fail|cancelled|skipped|todo) (\d+)\s*$',text,re.M)}
 data['gates'][name]={'command':command,'exit':p.returncode,'seconds':round(time.monotonic()-started,3),'summary':summary,'log':log};out.write_text(json.dumps(data,indent=2)+'\n');print(name,p.returncode,summary,flush=True)
 with open(root/'.agent/importer/PHASE_4_PROGRESS.md','a')as f:f.write(f'\nPreserved {name}: exit{p.returncode}, {summary}, log {log}.\n')
 if p.returncode:raise SystemExit(p.returncode)
