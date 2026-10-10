from pathlib import Path
import json,hashlib,subprocess,tempfile
m=json.load(open('tests/fixtures/import-phase-5-hashes.json'));base=json.load(open('.agent/importer/PHASE_5_IMPLEMENTATION_BASE.json'));bases={r['path']:Path(base['backup'])/r['path'] for r in base['files']}
extras={'tests/trade-validation.test.ts':'/private/tmp/vertsai-phase5-source-baseline-bf5_uqys','lib/trading/import/mapping-spec.ts':'/private/tmp/vertsai-phase5-desktop-supplement-ck8q1ree','lib/trading/import/provenance.ts':'/private/tmp/vertsai-phase5-desktop-supplement-ck8q1ree','components/app/import/ImportMappingEditor.tsx':'/private/tmp/vertsai-phase5-desktop-supplement-ck8q1ree','components/app/import/ImportContextEditor.tsx':'/private/tmp/vertsai-phase5-A3-authorized-base-lce49wuj','lib/firestore/coach-memory.ts':'/private/tmp/vertsai-phase5-A5-authorized-base-sx4okgnc'}
for p,root in extras.items():bases.setdefault(p,Path(root)/p)
for r in json.load(open('.agent/importer/PHASE_5_MECHANICAL_TEST_WIRING_AUTHORIZATION.json'))['paths']:bases.setdefault(r['path'],Path(r['backup']))
for r in json.load(open('.agent/importer/PHASE_5_FULL_MECHANICAL_TEST_FOLLOWON_AUTHORIZATION.json'))['paths']:bases.setdefault(r['path'],Path(r['backup']))
sha=lambda b:hashlib.sha256(b).hexdigest();diff=[];records=[]
for p in sorted([*m['candidate_files'],'tests/fixtures/import-phase-5-hashes.json']):
 r=m['existing_changes'].get(p);old=bases[p].read_bytes() if r else b'';new=Path(p).read_bytes();assert not r or sha(old)==r['old'],p;oldpath=bases[p] if r else Path('/dev/null');result=subprocess.run(['git','diff','--no-index','--no-ext-diff','--',str(oldpath),p],capture_output=True);assert result.returncode in [0,1],result.stderr
 lines=result.stdout.decode('utf8').splitlines(keepends=True)
 for i,line in enumerate(lines):
  if line.startswith('diff --git '):lines[i]=f'diff --git a/{p} b/{p}\n'
  elif line.startswith('--- '):lines[i]='--- '+('a/'+p if r else '/dev/null')+'\n'
  elif line.startswith('+++ '):lines[i]=f'+++ b/{p}\n'
 diff.append(''.join(lines));records.append({'path':p,'kind':'existing' if r else 'new','old_sha256':sha(old) if r else None,'old_bytes':len(old),'baseline_backup':str(oldpath) if r else None,'new_sha256':sha(new),'new_bytes':len(new),'reason':r['reason'] if r else 'New closed Phase5 contract implementation/test/doc path','accepted_sha256':m['accepted_phase4_union'].get(p),'pre_definition_sha256':r['pre_definition_sha256'] if r else None})
Path('.agent/importer/PHASE_5_FILES.diff').write_text(''.join(diff));Path('.agent/importer/PHASE_5_FILES.json').write_text(json.dumps({'version':1,'status':m['status'],'implementation_base_sha256':sha(Path('.agent/importer/PHASE_5_IMPLEMENTATION_BASE.json').read_bytes()),'candidate_manifest_sha256':sha(Path('tests/fixtures/import-phase-5-hashes.json').read_bytes()),'files':records,'review_file_count':len(records),'candidate_source_count':len(m['candidate_files']),'manifest_self_excluded_from_its_own_hash_table':True,'diff_sha256':sha(Path('.agent/importer/PHASE_5_FILES.diff').read_bytes()),'concurrent_excluded':m['concurrent_unmodified_allowed'],'note':'Exact implementation-base to candidate diff, including externally bound new manifest; coordination artifacts and unrelated concurrent changes excluded. No Git mutation.'},indent=2)+'\n')
scratch=Path(tempfile.mkdtemp(prefix='vertsai-phase5-diff-replay-',dir='/private/tmp'))
for r in records:
 if r['kind']=='existing':
  target=scratch/r['path'];target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(Path(r['baseline_backup']).read_bytes())
cmd=['git','apply','--whitespace=nowarn',str(Path('.agent/importer/PHASE_5_FILES.diff').resolve())];p=subprocess.run(cmd,cwd=scratch,capture_output=True,text=True);assert p.returncode==0,p.stderr;actual={r['path']:sha((scratch/r['path']).read_bytes())for r in records};assert all(actual[r['path']]==r['new_sha256']for r in records)
Path('.agent/importer/PHASE_5_DIFF_REPLAY.json').write_text(json.dumps({'version':1,'status':'byte-exact-replay-pass','workspace':str(scratch),'command':cmd,'cwd':str(scratch),'exit_code':p.returncode,'stdout':p.stdout,'stderr':p.stderr,'source_diff_sha256':sha(Path('.agent/importer/PHASE_5_FILES.diff').read_bytes()),'files':actual,'count':len(actual),'no_git_repository_or_working_tree_mutation':True},indent=2)+'\n');print(len(records),'exact files',sha(Path('.agent/importer/PHASE_5_FILES.diff').read_bytes()))
