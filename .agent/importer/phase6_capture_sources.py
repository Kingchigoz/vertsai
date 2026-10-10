from pathlib import Path
import subprocess,json,hashlib,sys,datetime
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
label=sys.argv[1];target=Path(f'.agent/importer/PHASE_6_SOURCES_{label}.json')
if target.exists():raise RuntimeError('never overwrite source boundary '+str(target))
command=['rg','--files','--hidden','-g','!node_modules/**','-g','!.next/**','-g','!.git/**','-g','!.agent/**']
paths=sorted(set(subprocess.run(command,capture_output=True,text=True,check=True).stdout.splitlines()))
source_extensions={'.ts','.tsx','.mts','.cts','.js','.jsx','.mjs','.cjs','.json','.css','.csv','.rules'}
project={p:sha(p) for p in paths if Path(p).is_file() and Path(p).suffix in source_extensions}
typed_command=['rg','--files','--hidden','-g','*.ts','-g','*.tsx','-g','*.mts','-g','!node_modules/**','-g','!.next/**','-g','!.git/**']
typed_paths=sorted(set(subprocess.run(typed_command,capture_output=True,text=True,check=True).stdout.splitlines()))
typed={p:sha(p) for p in typed_paths}
generated=sorted(Path('.next/dev/types').rglob('*.ts')) if Path('.next/dev/types').exists() else []
candidate_paths=json.load(open('tests/fixtures/import-phase-6-hashes.json'))['candidate_files'];candidate_actual={p:sha(p) for p in candidate_paths};candidate_actual['tests/fixtures/import-phase-6-hashes.json']=sha('tests/fixtures/import-phase-6-hashes.json')
data={'version':1,'at_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'label':label,'inventory_command':command,'project_sources':project,'typed_inventory_command':typed_command,'project_typed_sources':typed,'project_count':len(project),'typed_count':len(typed),'canonical_generated_types':{str(p):sha(p) for p in generated if not p.name.endswith(' 2.ts')},'duplicate_generated_paths':[str(p) for p in generated if p.name.endswith(' 2.ts')],'tsconfig_sha256':sha('tsconfig.json'),'candidate_manifest_sha256':sha('tests/fixtures/import-phase-6-hashes.json'),'candidate_sources':candidate_paths,'candidate_actual_sources':candidate_actual}
target.write_text(json.dumps(data,indent=2)+'\n');print(label,len(project),len(typed),'duplicates',len(data['duplicate_generated_paths']))
