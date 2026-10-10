from pathlib import Path
import json,hashlib,re,datetime
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
binding=lambda p:{'path':p,'sha256':sha(p)}
old_path='/private/tmp/vertsai-phase6-ui-model-corrected-1.json';new_path='/private/tmp/vertsai-phase6-ui-model-final-backend-2.json';old=json.load(open(old_path));new=json.load(open(new_path));differences=[]
def compare(a,b,path='$'):
 assert type(a)==type(b),(path,type(a),type(b))
 if isinstance(a,dict):
  assert set(a)==set(b),(path,set(a),set(b))
  for k in sorted(a):compare(a[k],b[k],path+'.'+k)
 elif isinstance(a,list):
  assert len(a)==len(b),(path,len(a),len(b))
  for i,(x,y) in enumerate(zip(a,b)):compare(x,y,path+'['+str(i)+']')
 elif a!=b:differences.append({'path':path,'tested':a,'current_model':b})
compare(old,new)
time_keys={'createdAt','updatedAt','completedAt','appliedAt','builtAt'};opaque_keys={'unitId','unitDigest','receiptId','previewDigest','proofDigest','signature','approvalDigest','shardDigests[0]'}
for row in differences:
 key=row['path'].rsplit('.',1)[-1]
 assert key in time_keys|opaque_keys,row
 if key in time_keys:
  assert all(isinstance(v,str) and re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z',v) for v in [row['tested'],row['current_model']]),row
  row['category']='Independent fixture creation/application time; execution/source/confirmation timestamps unchanged'
 else:
  assert all(isinstance(v,str) and re.fullmatch(r'(enrich-)?[a-f0-9]{64}',v) for v in [row['tested'],row['current_model']]),row
  row['category']='Canonical unit digest now uses unit-local replay material; derived preview/receipt/proof/signature/approval digests change accordingly'
pre=json.load(open('.agent/importer/PHASE_6_SOURCES_MODEL_CURRENT_GENERATION_BEFORE.json'));post=json.load(open('.agent/importer/PHASE_6_SOURCES_MODEL_CURRENT_GENERATION_AFTER.json'));assert pre['project_typed_sources']==post['project_typed_sources'];assert pre['candidate_sources']==post['candidate_sources']
isolation=json.load(open('.agent/importer/PHASE_6_BROWSER_ISOLATION.json'));assert isolation['modelPath']==old_path;assert isolation['modelSha256']==sha(old_path)
# Keep browser runtime/model untouched. Current semantic readers are checked independently.
proof=json.load(open('/private/tmp/vertsai-phase6-ui-model-final-reader-check.json'));assert proof['status']=='PASS';assert all(r['readonlyWrites']==0 for r in proof['records'])
backend=[p for p in pre['candidate_sources'] if p.startswith(('lib/firestore/','lib/trading/','lib/server/'))]+['tests/helpers/import-phase-6.ts','tests/helpers/import-phase-5.ts','.agent/importer/phase6_build_ui_model.ts','.agent/importer/phase6_browser_model_reader_check.ts']
for p in backend:assert sha(p)==post['project_typed_sources'][p],p
result={'version':1,'status':'CURRENT_BACKEND_MODEL_AND_PROJECTIONS_VERIFIED; regenerated model was NOT Chrome tested','at_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'tested_model':binding(old_path),'new_separate_model':binding(new_path),'generator':binding('.agent/importer/phase6_build_ui_model.ts'),'model_generation_log':binding('/private/tmp/vertsai-phase6-ui-model-final-backend-2.log'),'source_boundaries':[binding('.agent/importer/PHASE_6_SOURCES_MODEL_CURRENT_GENERATION_BEFORE.json'),binding('.agent/importer/PHASE_6_SOURCES_MODEL_CURRENT_GENERATION_AFTER.json')],'backend_source_sha256':{p:sha(p) for p in sorted(set(backend))},'all_actual_typed_sources_stable_during_generation':True,'actual_reader_check':binding('/private/tmp/vertsai-phase6-ui-model-final-reader-check.json'),'actual_reader_check_log':binding('/private/tmp/vertsai-phase6-ui-model-final-reader-check.log'),'actual_reader_check_script':binding('.agent/importer/phase6_browser_model_reader_check.ts'),'actual_current_old_and_new_receipt_results':proof['records'],'exact_leaf_differences':differences,'difference_count':len(differences),'comparison':'Recursive complete model equality except enumerated exact digest/identifier and fixture-created time differences. Every amount, numeric alias, metric basis/state, allocation amount/rule/ack state, classification/reason/count, currency, source/mapping/confirmation/workflow interpretation, original member/trade ID, executed source timestamp, financial-group descriptor and historical/unavailable projection is byte-equivalent. No digest/timestamp blanket suppression: only individually enumerated closed leaf keys with strict string formats.','historical_test_proof_current_semantics':'Both Chrome-tested synthetic receipts remain structurally valid but current semantic replay/read rejects their old pre-final unit digest. Both newly generated receipts are accepted by the current real repository. No accepted or live Phase6 receipt existed; no migration/write. Original Chrome evidence is immutable evidence of tested user-visible projections, not a claim that its old synthetic proof still passes the final backend.','browser_proof':binding('.agent/importer/PHASE_6_CHROME_BROWSER_PASS.json'),'tested_runtime_isolation':binding('.agent/importer/PHASE_6_BROWSER_ISOLATION.json'),'no_browser_runtime_model_or_workspace_replacement':True}
Path('.agent/importer/PHASE_6_POST_BROWSER_MODEL_VERIFICATION.json').write_text(json.dumps(result,indent=2)+'\n');print(len(differences),'strictly enumerated nonfinancial differences; all typed/candidate sources stable')
