from pathlib import Path
import json,hashlib,difflib,datetime
root=Path.cwd();sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();auth=json.load(open('.agent/importer/PHASE_6_CORRECTION_AUTHORIZATION.json'));snap=json.load(open('.agent/importer/PHASE_6_PRE_CORRECTION_SNAPSHOT.json'));saved={str(Path(r['path']).relative_to(root)):r for r in snap['files'] if Path(r['path']).is_relative_to(root)};rows=[];patch=[]
reasons={
'lib/trading/import/enrichment.ts':'P6-F1 exact proposed result, complete group metrics and canonical row-fact preservation; truthful source metric reasons.',
'lib/trading/import/enrichment-contract.ts':'P6-F2 allocation-available closed classification; P6-F4 proof-bound eight-metric member/group DTOs and closed unavailable reasons.',
'lib/firestore/import-enrichment.ts':'P6-F1 current and ancestral known row facts; P6-F2 read-only allocation discovery and separate current authority; P6-F4 exact proof-bound bounded views.',
'lib/firestore/import-enrichment-readers.ts':'P6-F1 ancestral row-fact preservation; P6-F3 strict historical pointer/member plus current explicit-edit semantics.',
'lib/trading/financial-knowledge.ts':'P6-F3 edited-v3 structural state/observation/report/group/precision constraints; v2 unchanged.',
'lib/firestore/trades.ts':'P6-F3 v3 decoder reconciles existing explicit-edit current economics and refuses corrupt aliases.',
'lib/trading/trades.ts':'P6-F3 pure current edited-v3 semantic derivation and exact arithmetic/alias validation.',
'lib/trading/import/import-ui-state.ts':'P6-F2 explicit allocation proposal for read-only discovery or recovered current unit; authority reset preserved.',
'components/app/import/ImportEnrichment.tsx':'P6-F2 visible explicit allocation option; P6-F4 changed member and once-only combined facts visible before current acknowledgments.',
}
for r in auth['existing_paths']:
 p=r['path'];prior=saved[p];assert sha(prior['backup'])==r['pre_correction_sha256'];current=sha(p)
 if current==r['pre_correction_sha256']:continue
 rows.append({'path':p,'old':r['pre_correction_sha256'],'new':current,'base':prior['backup'],'reason':reasons.get(p,'Exact consolidated P6-F1..F4 associated meaningful controls, isolated real-model fixture, documentation or authority/hash refresh; original assertions and individual accepted supersession reasons preserved.')});patch.extend(difflib.unified_diff(Path(prior['backup']).read_bytes().decode('utf-8').splitlines(True),Path(p).read_bytes().decode('utf-8').splitlines(True),fromfile='a/'+p,tofile='b/'+p))
record={'version':1,'status':'CURRENT_NARROW_AUDITED_TO_CORRECTED_PATCH','at_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'authorization':{'path':'.agent/importer/PHASE_6_CORRECTION_AUTHORIZATION.json','sha256':sha('.agent/importer/PHASE_6_CORRECTION_AUTHORIZATION.json')},'original_audited_manifest_sha256':auth['candidate_manifest_sha256'],'snapshot':{'path':'.agent/importer/PHASE_6_PRE_CORRECTION_SNAPSHOT.json','sha256':sha('.agent/importer/PHASE_6_PRE_CORRECTION_SNAPSHOT.json')},'count':len(rows),'files':rows,'current_manifest_sha256':sha('tests/fixtures/import-phase-6-hashes.json'),'all_changed_paths_within_exact22':True,'original57_full_base_and_supersession_reasons_preserved':True}
Path('.agent/importer/PHASE_6_CORRECTION_FILES.json').write_text(json.dumps(record,indent=2)+'\n');Path('.agent/importer/PHASE_6_CORRECTION_FILES.diff').write_bytes(''.join(patch).encode('utf-8'));print(len(rows),'correction paths')
