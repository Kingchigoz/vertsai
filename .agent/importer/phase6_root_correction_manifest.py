from pathlib import Path
import json,hashlib,datetime
b=Path('.agent/importer');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();manifest=Path('tests/fixtures/import-phase-6-hashes.json');m=json.loads(manifest.read_text());base=json.loads((b/'PHASE_6_BASELINE.json').read_text());original={r['path']:r['sha256'] for r in base['files']}
assert original==m['accepted_phase5_union']; assert len(original)==256
for r in base['files']:assert sha(r['backup'])==r['sha256'],r['path']
assert set(m['existing_changes'])==set(m['explicit_supersessions'])
for p,x in m['existing_changes'].items():
 assert x['old']==x['accepted_sha256']==original[p]
 assert x['new']==sha(p)==m['candidate_files'][p]==m['explicit_supersessions'][p]['new']
 assert x['old']==m['explicit_supersessions'][p]['old']
assert set(m['unchanged'])==set(original)-set(m['existing_changes'])
for bucket in ['unchanged','candidate_files','frozen_manifests','authority']:
 for p,h in m[bucket].items(): assert sha(p)==h,(bucket,p)
for p,x in m['retired_historical'].items():assert sha(p)!=x['sha256'],p
files=json.loads((b/'PHASE_6_FILES.json').read_text());rows={r['path']:r['new'] for r in files['files']};assert len(rows)==57;assert rows=={**m['candidate_files'],str(manifest):sha(manifest)}
expected={**original,**m['candidate_files'],str(manifest):sha(manifest)};assert len(expected)==285
for p,h in expected.items():assert sha(p)==h,p
r={'at_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'status':'PASS_CURRENT_FROZEN_CORRECTION_MANIFEST_NOT_ACCEPTANCE','manifest_sha256':sha(manifest),'files_sha256':sha(b/'PHASE_6_FILES.json'),'accepted_phase5_union':256,'original_backups_verified':256,'individual_accepted_supersessions':len(m['existing_changes']),'unchanged_accepted':len(m['unchanged']),'candidate_self_excluded':len(m['candidate_files']),'review_rows':len(rows),'frozen_prior_manifests':len(m['frozen_manifests']),'retired_historical':len(m['retired_historical']),'expected_current_union_count':len(expected),'expected_current_union':expected,'independent_acceptance':False}
out=b/'PHASE_6_CORRECTION_MANIFEST_ROOT_VERIFICATION.json';out.write_text(json.dumps(r,indent=2)+'\n');print('PASS manifest',r['manifest_sha256'],'expected current union285, accepted baseline256, explicit28/unchanged228;57rows exact')
