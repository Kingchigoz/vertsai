import json,hashlib,re,datetime,subprocess
from pathlib import Path
p=Path('.agent/importer');load=lambda n:json.loads((p/n).read_text());sha=lambda b:hashlib.sha256(b).hexdigest();f=load('PHASE_5_FILES.json');m=json.loads(Path('tests/fixtures/import-phase-5-hashes.json').read_text());a=load('PHASE_5_ALLOWLIST.json');allowed={r['path'] for r in a['existing']+a['new']};allowed.add(load('PHASE_5_TEST_NARROWING_AUTHORIZATION.json')['path'])
for n in ['PHASE_5_DESKTOP_INTERPRETATION_AUTHORIZATION.json','PHASE_5_COACH_MEMORY_AUTHORIZATION.json']:
 d=load(n)
 for k in ['additional_existing_paths','additional_new_paths']:
  for r in d[k]:allowed.add(r['path'] if isinstance(r,dict) else r)
for r in load('PHASE_5_REVERSAL_INTERPRETATION_AUTHORIZATION.json')['paths']:allowed.add(r['path'])
for n in ['PHASE_5_MECHANICAL_TEST_WIRING_AUTHORIZATION.json','PHASE_5_FULL_MECHANICAL_TEST_FOLLOWON_AUTHORIZATION.json']:
 for r in load(n)['paths']:allowed.add(r['path'])
rows={r['path']:r for r in f['files']};sections=re.split(r'(?m)^diff --git ',(p/'PHASE_5_FILES.diff').read_bytes().decode())[1:];patches=[]
for sec in sections:
 lines=sec.splitlines(keepends=True);path=lines[0].strip().split(' b/',1)[1];row=rows[path];assert path in allowed,path
 old=b'' if row['kind']=='new' else Path(row['baseline_backup']).read_bytes()
 if row['kind']!='new':assert sha(old)==row['old_sha256'],path
 original=old.decode().splitlines(keepends=True);out=[];cursor=0;i=0
 while i<len(lines):
  if not lines[i].startswith('@@ '):i+=1;continue
  match=re.match(r'@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@',lines[i]);assert match,path
  start=int(match[1]);count=int(match[2] or 1);target=start-1 if count else start;assert target>=cursor,(path,target,cursor);out+=original[cursor:target];before=[];after=[];i+=1;last=None
  while i<len(lines) and not lines[i].startswith('@@ '):
   line=lines[i]
   if line.startswith('\\ No newline'):
    if last in [' ','-']:before[-1]=before[-1].removesuffix('\n')
    if last in [' ','+']:after[-1]=after[-1].removesuffix('\n')
   elif line[:1] in [' ','-','+']:
    last=line[0]
    if last in [' ','-']:before.append(line[1:])
    if last in [' ','+']:after.append(line[1:])
   else:assert False,(path,line)
   i+=1
  assert original[target:target+len(before)]==before,path;out+=after;cursor=target+len(before)
 out+=original[cursor:];assert ''.join(out).encode()==Path(path).read_bytes(),path;assert sha(Path(path).read_bytes())==row['new_sha256'];patches.append({'path':path,'exact_patch_reconstruction':True})
assert len(patches)==len(rows)==129
for path,s in m['candidate_files'].items():assert sha(Path(path).read_bytes())==s,path
for path,s in m['unchanged'].items():assert sha(Path(path).read_bytes())==s,path
for path,r in m['explicit_supersessions'].items():assert r['old']==m['accepted_phase4_union'][path] and r['new']==sha(Path(path).read_bytes()),path
for path,r in m['retired_historical'].items():assert sha(Path(path).read_bytes())!=r['sha256'],path
v=load('PHASE_5_VERIFICATION.json');bindings=[]
def walk(x):
 if isinstance(x,dict):
  if isinstance(x.get('path'),str) and isinstance(x.get('sha256'),str) and len(x['sha256'])==64:
   path=x['path'];actual=sha(Path(path).read_bytes());expected=x.get('current_sha256',x['sha256']);assert actual==expected,(path,actual,expected);bindings.append(path)
  for y in x.values():walk(y)
 elif isinstance(x,list):
  for y in x:walk(y)
walk(v);g=load('PHASE_5_GATE_RESULTS.json')
for name,r in g.items():
 assert sha(Path(r['log']).read_bytes())==r['log_sha256'];assert r['exit_code']==(1 if name=='full' else 0)
 if r.get('summary'):
  for k in ['cancelled','skipped','todo']:assert r['summary'].get(k,0)==0
  assert r['summary']['fail']==(1 if name=='full' else 0)
full=g['full'];assert full['summary']['tests']>=3425 and full['summary']['pass']==full['summary']['tests']-1;post=g['post-full-types'];assert post['command']==['npx','tsc','--noEmit'] and post['started_at']>full['finished_at']
typed=load('PHASE_5_TYPED_SOURCES_AFTER_POST_FULL_TYPES.json')
for path,s in typed['project_typed_sources'].items():assert sha(Path(path).read_bytes())==s,path
assert not typed['duplicate_generated_paths']
for n in ['PHASE_5_TYPED_SOURCES_BEFORE_FULL.json','PHASE_5_TYPED_SOURCES_BEFORE_POST_FULL_TYPES.json']:assert load(n)['project_typed_sources']==typed['project_typed_sources']
consumer=load('PHASE_5_CONSUMER_AUDIT.json')
for row in consumer['consumer_table']:assert sha(Path(row['path']).read_bytes())==row['sha256'],row['path']
source=load('PHASE_5_SOURCE_BASELINE.json');old=(Path(source['backup'])/'tests/trade-validation.test.ts').read_bytes();case=b'\n'.join(old.split(b'\n')[767:778]);assert len(case)==507 and sha(case)=='311e98991256caafea9c86ba086071125323528ebb882db048c393d460c15700';assert Path('tests/trade-validation.test.ts').read_bytes().count(case)==1;assert sha(Path('lib/firestore/accounts.ts').read_bytes())=='fccc70016dc821076a594e20045a4b5bd0dfb48c768f381e2585addfb46a3256'
head=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip();assert head=='ffa03c9c743e2684e603d157f5d20ebdfe94a7ad';assert not subprocess.check_output(['git','diff','--cached','--name-only'],text=True).strip()
proof={'at_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'status':'ROOT CORRECTED PHASE 5 CODE GATE PROOF PASS; Chrome confirmation and independent acceptance pending','HEAD':head,'staging':'empty','files_sha256':sha((p/'PHASE_5_FILES.json').read_bytes()),'manifest_sha256':sha(Path('tests/fixtures/import-phase-5-hashes.json').read_bytes()),'diff_sha256':sha((p/'PHASE_5_FILES.diff').read_bytes()),'verification_sha256':sha((p/'PHASE_5_VERIFICATION.json').read_bytes()),'review_files':len(rows),'candidate_sources':len(m['candidate_files']),'effective_authorized_paths':len(allowed),'patches':patches,'exact_in_memory_patch_reconstruction':True,'protected_accepted_files':len(m['unchanged']),'accepted_supersessions':len(m['explicit_supersessions']),'retired_historical':len(m['retired_historical']),'evidence_bindings_verified':len(bindings),'gate_logs_verified':len(g),'actual_full':full['summary'],'actual_final_types_after_full':True,'stable_typed_sources':len(typed['project_typed_sources']),'current_consumer_sources':len(consumer['consumer_table']),'frozen_Account_case_bytes':len(case),'administrative_scope_exceptions':['PHASE_5_MECHANICAL_TEST_WIRING_AUTHORIZATION.json','PHASE_5_FULL_MECHANICAL_TEST_FOLLOWON_AUTHORIZATION.json'],'browser_post_source_delta':'One disclosed pure trades.ts delta; all current visible UI unchanged; browser proof is bounded isolated fixture, not production write end-to-end.','all_match':True,'root_source_test_or_git_mutation':'none'}
(p/'PHASE_5_CORRECTED_FINAL_ROOT_VERIFICATION.json').write_text(json.dumps(proof,indent=2)+'\n');print(json.dumps({k:z for k,z in proof.items() if k!='patches'},indent=2))
