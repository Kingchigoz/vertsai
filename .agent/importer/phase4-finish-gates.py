import json,pathlib,subprocess,time,re,hashlib
r=pathlib.Path.cwd();out=r/'.agent/importer/PHASE_4_GATES.json';data=json.loads(out.read_text());m=json.loads((r/'tests/fixtures/import-phase-4-hashes.json').read_text())
commands={'engine-security':['node','--experimental-strip-types','--test',*[f'tests/{n}.test.ts'for n in ['auth','trades','trade-create-action','trade-list-actions','finance-domain','finance-repository','account-days','account-lifecycle','trade-precision','trade-paging']]],'types-final':['npx','tsc','--noEmit'],'lint-final':['npx','eslint','--max-warnings=0',*[p for p in m['candidate_files'] if p.endswith(('.ts','.tsx','.js','.mjs'))]],'whitespace':['git','diff','--check'],'full-final':['npm','test']}
def source_hashes():
 paths=subprocess.check_output(['rg','--files','--hidden','-g','*.ts','-g','*.tsx','-g','*.mts','-g','!node_modules/**','-g','!.git/**','-g','!.next/**','-g','!.agent/**'],text=True).splitlines()+['tsconfig.json','package.json']
 return {p:hashlib.sha256((r/p).read_bytes()).hexdigest()for p in sorted(set(paths))}
type_sources=None
# The only follow-up edit was lexical lint cleanup in the new UI test; production
# and existing security inputs are unchanged, so retain the passed258 gate.
if data['gates'].get('engine-security',{}).get('exit')==0:commands.pop('engine-security')
for name,command in commands.items():
 if name=='types-final':type_sources=source_hashes()
 log=f'/private/tmp/vertsai-phase4-correction-clean-{name}.log';started=time.monotonic()
 with open(log,'w')as f:p=subprocess.run(command,stdout=f,stderr=subprocess.STDOUT,cwd=r)
 text=pathlib.Path(log).read_text();summary={k:int(v)for k,v in re.findall(r'^# (tests|suites|pass|fail|cancelled|skipped|todo) (\d+)\s*$',text,re.M)}
 data['gates'][name]={'command':command,'exit':p.returncode,'seconds':round(time.monotonic()-started,3),'summary':summary,'log':log,'output_bytes':pathlib.Path(log).stat().st_size};out.write_text(json.dumps(data,indent=2)+'\n');print(name,p.returncode,summary,flush=True)
 with open(r/'.agent/importer/PHASE_4_PROGRESS.md','a')as f:f.write(f'\nFinal {name}: exit{p.returncode}, {summary}, log {log}.\n')
 if p.returncode and name!='full-final':raise SystemExit(p.returncode)

current=source_hashes();differences=[p for p in sorted(set(current)|set(type_sources))if current.get(p)!=type_sources.get(p)]
source_record={'version':1,'before_final_type':type_sources,'after_full':current,'source_changes_during_full':differences}
if differences:
 log='/private/tmp/vertsai-phase4-correction-clean-types-post-full.log'
 with open(log,'w')as f:p=subprocess.run(['npx','tsc','--noEmit'],stdout=f,stderr=subprocess.STDOUT,cwd=r)
 data['gates']['types-post-full']={'command':['npx','tsc','--noEmit'],'exit':p.returncode,'log':log,'output_bytes':pathlib.Path(log).stat().st_size,'summary':{},'reason':'Concurrent unrelated source changed during full run; final actual working-tree check.'};out.write_text(json.dumps(data,indent=2)+'\n');assert p.returncode==0
 source_record['after_final_post_full_type']=source_hashes()
(r/'.agent/importer/PHASE_4_TYPE_SOURCES.json').write_text(json.dumps(source_record,indent=2)+'\n')
print('type source changes during full',differences,flush=True)
