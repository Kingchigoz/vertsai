from pathlib import Path
import json,hashlib,subprocess,tempfile
read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
b=read('.agent/importer/PHASE_5_AUDITED_BASELINE.json');records={r['path']:r for r in b['files']};m=read('tests/fixtures/import-phase-5-hashes.json');permitted=set(m['correction_changes'])|{'tests/fixtures/import-phase-5-hashes.json'}
changed={p for p,r in records.items() if sha(p)!=r['sha256']};assert changed==permitted,(changed,permitted)
history=Path('.agent/importer/phase5-pre-audit-correction');history.mkdir(exist_ok=True);held=[]
for r in [*b['artifacts'],records['tests/fixtures/import-phase-5-hashes.json']]:
 assert sha(r['backup'])==r['sha256'];target=history/Path(r['path']).name
 if target.exists():assert sha(target)==r['sha256']
 else:target.write_bytes(Path(r['backup']).read_bytes())
 held.append({'original_path':r['path'],'private_backup':r['backup'],'preserved_path':str(target),'sha256':r['sha256']})
Path('.agent/importer/PHASE_5_CORRECTION_HISTORY.json').write_text(json.dumps({'audited_baseline_sha256':sha('.agent/importer/PHASE_5_AUDITED_BASELINE.json'),'immutable_original_evidence':held,'production_sources_private_backup':b['backup']+'/source','source_count':b['count']},indent=2)+'\n')
diffs=[];out=[]
for p in sorted(changed):
 r=records[p];assert sha(r['backup'])==r['sha256'];run=subprocess.run(['git','diff','--no-index','--no-ext-diff','--',r['backup'],p],capture_output=True,text=True);assert run.returncode==1;lines=run.stdout.splitlines(keepends=True)
 for i,line in enumerate(lines):
  if line.startswith('diff --git '):lines[i]=f'diff --git a/{p} b/{p}\n'
  elif line.startswith('--- '):lines[i]=f'--- a/{p}\n'
  elif line.startswith('+++ '):lines[i]=f'+++ b/{p}\n'
 diffs.append(''.join(lines));out.append({'path':p,'audited_sha256':r['sha256'],'corrected_sha256':sha(p),'audit_backup':r['backup'],'reason':m['correction_changes'].get(p,{}).get('reason','Closed correction manifest binds original baseline and packet; self excluded')})
Path('.agent/importer/PHASE_5_CORRECTION_FILES.diff').write_text(''.join(diffs));scratch=Path(tempfile.mkdtemp(prefix='vertsai-phase5-correction-diff-',dir='/private/tmp'))
for r in out:
 dest=scratch/r['path'];dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(Path(r['audit_backup']).read_bytes())
cmd=['git','apply','--whitespace=nowarn',str(Path('.agent/importer/PHASE_5_CORRECTION_FILES.diff').resolve())];run=subprocess.run(cmd,cwd=scratch,capture_output=True,text=True);assert run.returncode==0,run.stderr
assert all(sha(scratch/r['path'])==r['corrected_sha256'] for r in out)
Path('.agent/importer/PHASE_5_CORRECTION_FILES.json').write_text(json.dumps({'version':1,'status':m['status'],'audited_baseline':{'path':'.agent/importer/PHASE_5_AUDITED_BASELINE.json','sha256':sha('.agent/importer/PHASE_5_AUDITED_BASELINE.json')},'packet':m['correction_packet'],'manifest_sha256':sha('tests/fixtures/import-phase-5-hashes.json'),'review_files':len(out),'actual_corrected_sources':len(m['correction_changes']),'files':out,'diff_sha256':sha('.agent/importer/PHASE_5_CORRECTION_FILES.diff'),'exact_temporary_patch_replay':{'workspace':str(scratch),'command':cmd,'exit_code':run.returncode,'all_hashes_exact':True}},indent=2)+'\n');print(len(out),'narrow review files',sha('.agent/importer/PHASE_5_CORRECTION_FILES.diff'))
