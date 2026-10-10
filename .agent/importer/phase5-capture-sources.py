from pathlib import Path
import subprocess,json,hashlib,sys,datetime
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
command=['rg','--files','--hidden','-g','*.ts','-g','*.tsx','-g','*.mts','-g','!node_modules/**','-g','!.next/**','-g','!.git/**']
result=subprocess.run(command,capture_output=True,text=True,check=True)
paths=sorted(set(result.stdout.splitlines()))
generated=sorted(Path('.next/dev/types').rglob('*.ts')) if Path('.next/dev/types').exists() else []
data={'version':1,'at_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'label':sys.argv[1],'command':command,'project_typed_source_count':len(paths),'project_typed_sources':{p:sha(p) for p in paths},'tsconfig_sha256':sha('tsconfig.json'),'canonical_generated_types':{str(p):sha(p) for p in generated if not p.name.endswith(' 2.ts')},'duplicate_generated_paths':[str(p) for p in generated if p.name.endswith(' 2.ts')],'candidate_manifest_sha256':sha('tests/fixtures/import-phase-5-hashes.json')}
Path(f'.agent/importer/PHASE_5_TYPED_SOURCES_{sys.argv[1]}.json').write_text(json.dumps(data,indent=2)+'\n')
print(sys.argv[1],len(paths),'project sources',len(data['duplicate_generated_paths']),'generated duplicates')
