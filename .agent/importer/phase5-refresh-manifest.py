from pathlib import Path
import json,hashlib,os
sha=lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(Path(p).read_text())
base=read('.agent/importer/PHASE_5_IMPLEMENTATION_BASE.json');allow=read('.agent/importer/PHASE_5_ALLOWLIST.json');baseline=read('.agent/importer/PHASE_5_BASELINE.json')
accepted={r['path']:r['sha256'] for r in baseline['files']};existing={r['path']:r for r in base['files']};fresh={r['path'] for r in allow['new']};addenda=[]
for id,name in [('P5-A1','TEST_NARROWING'),('P5-A2','DESKTOP_INTERPRETATION'),('P5-A3','REVERSAL_INTERPRETATION'),('P5-A4','INTERPRETATION_CLOSURE'),('P5-A5','COACH_MEMORY')]:
 ap=f'.agent/importer/PHASE_5_{name}_ADDENDUM.md';au=f'.agent/importer/PHASE_5_{name}_AUTHORIZATION.json';auth=read(au);addenda.append({'id':id,'addendum':{'path':ap,'sha256':sha(ap)},'authorization':{'path':au,'sha256':sha(au)}})
 if id=='P5-A1':existing[auth['path']]={'path':auth['path'],'current_implementation_base_sha256':auth['pre_edit_sha256'],'boundary':'Two exact runtime assertions only; all other bytes and Account case preserved'}
 for r in auth.get('additional_existing_paths',[]):existing.setdefault(r['path'],dict(r,current_implementation_base_sha256=r['pre_edit_sha256']))
 for r in auth.get('paths',[]):
  if r.get('additional_file_scope'):existing.setdefault(r['path'],dict(r,current_implementation_base_sha256=r['original_source_sha256']))
 fresh.update(r['path'] for r in auth.get('additional_new_paths',[]))
wiring_path='.agent/importer/PHASE_5_MECHANICAL_TEST_WIRING_AUTHORIZATION.json';wiring=read(wiring_path)
assert sha(wiring_path)=='4c2207baa23659db745a3ba1091433cdbe07ed80559e1dbbfc2524c992f415f6'
for r in wiring['paths']:
 if r['path'] not in existing:existing[r['path']]={'path':r['path'],'current_implementation_base_sha256':r['current_sha256'],'boundary':'Pinned nine-line real dependency wiring; all assertions/fixtures/mock behavior unchanged'}
followon_path='.agent/importer/PHASE_5_FULL_MECHANICAL_TEST_FOLLOWON_AUTHORIZATION.json';followon=read(followon_path)
assert sha(followon_path)=='b87250a2168a4137f455bb115a97dd3b31b9f689ddc7d7c7883542580f24c946'
for r in followon['paths']:
 assert sha(r['path'])==r['proposed_post_sha256']
 existing[r['path']]={'path':r['path'],'current_implementation_base_sha256':r['pre_edit_sha256'],'boundary':r['maximum_change']}
excluded={'components/app/insights/InsightsScreen.tsx','components/app/insights/InsightCharts.tsx','lib/insights/view.ts'}
reasons=read('.agent/importer/PHASE_5_SUPERSESSION_REASONS.json')
source_old={r['path']:r['sha256'] for r in read('.agent/importer/PHASE_5_SOURCE_BASELINE.json')['files']}
def reason(p,r):
 if p in reasons:return reasons[p]
 if p in followon['extra_existing_paths']:return next(r['maximum_change'] for r in followon['paths'] if r['path']==p)
 if p.startswith('tests/'):return f"{p}: truthful newly used financial token/group aggregate mocks or nullable typing only; all existing value/security/resource assertions retained."
 if p.startswith('lib/insights/detectors/'):return f"{p}: independently guard incomplete individual financial outcomes; retain existing known-only detector thresholds and ranking."
 return f"{p}: {r['boundary']}; nullable complete-total versus individual-outcome coverage handling and current owned token basis only, preserving legacy known-only behavior."
changes={p:{'old':r['current_implementation_base_sha256'],'accepted_sha256':accepted.get(p),'pre_definition_sha256':r.get('pre_definition_sha256',source_old.get(p,r['current_implementation_base_sha256'])),'definition_implementation_base_sha256':r.get('implementation_base_sha256',r['current_implementation_base_sha256']),'current_implementation_base_sha256':r['current_implementation_base_sha256'],'new':sha(p),'reason':reason(p,r)} for p,r in existing.items() if p not in excluded and sha(p)!=r['current_implementation_base_sha256']}
candidate={p:r['new'] for p,r in changes.items()};candidate.update({p:sha(p) for p in sorted(fresh) if p!='tests/fixtures/import-phase-5-hashes.json'})
sup={p:{'old':accepted[p],'new':candidate[p],'reason':changes[p]['reason']} for p in sorted(set(candidate)&set(accepted)) if candidate[p]!=accepted[p]}
for p,old in accepted.items():
 if p not in sup:assert sha(p)==old,(p,'protected accepted change')
manifest={'version':1,'phase':5,'status':'implementation-in-progress','contract':{'path':'.agent/importer/PHASE_5_CONTRACT.md','sha256':sha('.agent/importer/PHASE_5_CONTRACT.md')},'allowlist':{'path':'.agent/importer/PHASE_5_ALLOWLIST.json','sha256':sha('.agent/importer/PHASE_5_ALLOWLIST.json')},'implementation_base':{'path':'.agent/importer/PHASE_5_IMPLEMENTATION_BASE.json','sha256':sha('.agent/importer/PHASE_5_IMPLEMENTATION_BASE.json')},'accepted_baseline':{'path':'.agent/importer/PHASE_5_BASELINE.json','sha256':sha('.agent/importer/PHASE_5_BASELINE.json')},'scope_addenda':addenda,'accepted_phase4_union':dict(sorted(accepted.items())),'explicit_supersessions':sup,'existing_changes':dict(sorted(changes.items())),'candidate_files':dict(sorted(candidate.items())),'unchanged':{p:v for p,v in sorted(accepted.items()) if p not in sup},'retired_historical':read('tests/fixtures/import-phase-4-hashes.json')['retired_historical'],'concurrent_unmodified_allowed':{p:{'baseline':existing[p]['current_implementation_base_sha256'],'current':sha(p),'attribution':'external changes, no Sol Phase5 edit; preserve'} for p in sorted(excluded)},'scope_deviation':{'path':'lib/firestore/coach-memory.ts','attribution':'Sol prior out-of-scope edit fully restored to001e7a1a... before P5-A5 authorization; subsequent edits derive from that exact authorized base','restoration_evidence':'.agent/importer/PHASE_5_COACH_SCOPE_RESTORATION.json'},'source_baseline':{'path':'.agent/importer/PHASE_5_SOURCE_BASELINE.json','sha256':sha('.agent/importer/PHASE_5_SOURCE_BASELINE.json')},'frozen_manifests':{p:sha(p) for p in ['tests/fixtures/import-phase-3-slice-10-hashes.json','tests/fixtures/import-phase-3-slice-11-hashes.json','tests/fixtures/import-phase-3-slice-12-hashes.json','tests/fixtures/import-phase-4-hashes.json']},'scope_lineage':{'A3_pre_edit_ancestry':read('.agent/importer/PHASE_5_REVERSAL_INTERPRETATION_AUTHORIZATION.json')['paths'],'supplement_definitions':{p:sha(p) for p in ['.agent/importer/PHASE_5_DESKTOP_INTERPRETATION_DEFINITION.json','.agent/importer/PHASE_5_REVERSAL_INTERPRETATION_DEFINITION.json','.agent/importer/PHASE_5_INTERPRETATION_CLOSURE_DEFINITION.json','.agent/importer/PHASE_5_COACH_MEMORY_DEFINITION.json']}},'self_hash_excluded':True,'disabled_deployment':True}
manifest['administrative_scope_exceptions']=[{'authorization':{'path':p,'sha256':sha(p)}} for p in [wiring_path,followon_path]]
packet_path='.agent/importer/PHASE_5_CORRECTION_PACKET.md'
if Path(packet_path).exists():
 assert sha(packet_path)=='d14e04b76d4a4ed6967d91d24abb8cc88c2181e725400d1c07ea414289604f27'
 audited=read('.agent/importer/PHASE_5_AUDITED_BASELINE.json');old_path=next(r['backup'] for r in audited['files'] if r['path']=='tests/fixtures/import-phase-5-hashes.json');old=read(old_path)
 assert sha(old_path)=='699aa570e03d62268ed32ef0886a385bf369b7315671aca499fddc8a3a89326b'
 permitted={'lib/firestore/import-financial-groups.ts':'P5-F1 consistent original owned-account existence and bounded read-only group transaction','lib/firestore/trades.ts':'P5-F2 account existence and valid token at every bounded aggregate fence','app/app/trades/[tradeId]/page.tsx':'P5-F1 explicit unavailable historical projection retaining evidence without links','components/app/TradeFinancialEvidence.tsx':'P5-F1 historical-unavailable rendering only','tests/import-phase-5-edits.test.ts':'P5-F1 actual owner/archived/deletion/race/failure/bound controls','tests/import-phase-5-security-resources.test.ts':'P5-F1/F2 actual bounded negative controls','tests/import-phase-5-ui.test.ts':'P5-F1 actual route projection and retained evidence/no-member SSR controls','tests/import-phase-5-readers.test.ts':'P5-F2 actual initial/final account deletion/malformed/failure/legacy positive and retry/read-bound controls'}
 correction={p:{'audited_sha256':h,'corrected_sha256':manifest['candidate_files'][p],'reason':permitted[p]} for p,h in old['candidate_files'].items() if manifest['candidate_files'][p]!=h}
 assert set(correction)<=set(permitted)
 for p,r in old['explicit_supersessions'].items():
  manifest['explicit_supersessions'][p]['reason']=r['reason']+(' Correction: '+permitted[p]+'.' if p in correction else '')
  manifest['existing_changes'][p]['reason']=manifest['explicit_supersessions'][p]['reason']
 manifest['correction_packet']={'path':packet_path,'sha256':sha(packet_path)};manifest['audited_candidate']={'manifest_sha256':sha(old_path),'baseline_path':'.agent/importer/PHASE_5_AUDITED_BASELINE.json','baseline_sha256':sha('.agent/importer/PHASE_5_AUDITED_BASELINE.json')};manifest['correction_changes']=correction
manifest['status']=os.environ.get('PHASE5_MANIFEST_STATUS','implementation-in-progress')
Path('tests/fixtures/import-phase-5-hashes.json').write_text(json.dumps(manifest,indent=2)+'\n');print(len(candidate),'candidates',len(sup),'supersessions',len(manifest['unchanged']),'protected',sha('tests/fixtures/import-phase-5-hashes.json'))
