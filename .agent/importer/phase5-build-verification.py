from pathlib import Path
from collections import Counter
import json,hashlib,subprocess,re,datetime,os

root=Path.cwd()
chrome_pending=os.environ.get('PHASE5_CHROME_PENDING')=='1'
read=lambda p:json.loads(Path(p).read_text())
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
bind=lambda p:{'path':str(p),'sha256':sha(p),'bytes':Path(p).stat().st_size}
stamp=lambda:datetime.datetime.now(datetime.timezone.utc).isoformat()
manifest_path='tests/fixtures/import-phase-5-hashes.json'
m=read(manifest_path);gates=read('.agent/importer/PHASE_5_GATE_RESULTS.json');cfg=read('.agent/importer/PHASE_5_GATES.json')
correction_packet='.agent/importer/PHASE_5_CORRECTION_PACKET.md'
assert sha(correction_packet)=='d14e04b76d4a4ed6967d91d24abb8cc88c2181e725400d1c07ea414289604f27'
assert m['correction_packet']=={'path':correction_packet,'sha256':sha(correction_packet)}
audited=read('.agent/importer/PHASE_5_AUDITED_BASELINE.json');audited_records={r['path']:r for r in audited['files']}
old_manifest=read(audited_records[manifest_path]['backup'])
assert sha(audited_records[manifest_path]['backup'])=='699aa570e03d62268ed32ef0886a385bf369b7315671aca499fddc8a3a89326b'
permitted_corrections={'app/app/trades/[tradeId]/page.tsx','lib/firestore/import-financial-groups.ts','lib/firestore/trades.ts','tests/import-phase-5-edits.test.ts','tests/import-phase-5-readers.test.ts','tests/import-phase-5-ui.test.ts','tests/import-phase-5-security-resources.test.ts','components/app/TradeFinancialEvidence.tsx'}
assert set(m['correction_changes'])<=permitted_corrections
for p,h in old_manifest['candidate_files'].items():
 if p not in m['correction_changes']:assert sha(p)==h,('audit-frozen source changed',p)
for p,r in old_manifest['explicit_supersessions'].items():
 assert m['explicit_supersessions'][p]['old']==r['old'] and m['explicit_supersessions'][p]['reason'].startswith(r['reason'])
required=['phase5-focused','desktop-interpretation',*cfg['preserved'],'affected-financial-consumers','A1-provenance','types','lint','whitespace','full','post-full-types','final-hash-guards','full-mechanical-affected']
assert set(required)<=set(gates)
mechanical_paths={'app/app/calendar/page.tsx','tests/account-days-repository.test.ts','tests/account-performance-repository.test.ts','tests/trade-paging.test.ts','tests/trade-validation.test.ts','tests/helpers/import-phase-5.ts','tests/import-phase-5-hashes.test.ts','tests/trade-import-action.test.ts'}
followon_path='.agent/importer/PHASE_5_FULL_MECHANICAL_TEST_FOLLOWON_AUTHORIZATION.json';followon=read(followon_path)
assert sha(followon_path)=='b87250a2168a4137f455bb115a97dd3b31b9f689ddc7d7c7883542580f24c946'
followon_paths=set(followon['extra_existing_paths'])
assert followon_paths=={'tests/trade-review-repository.test.ts','tests/trade-setup-link.test.ts','tests/trade-playbook-ux.test.ts','tests/trades-ux.test.ts'}
mechanical_paths.update(followon_paths)
followon_accounting=followon_paths|{'tests/helpers/import-phase-5.ts','tests/import-phase-5-hashes.test.ts','tests/trade-import-action.test.ts'}
route_fix=read('.agent/importer/PHASE_5_ROUTING_DIAGNOSTIC_TYPE_FIX.json')
route_text=Path(route_fix['path']).read_text();assert route_text.count('state.diagnostics?.[0]?.code')==2
assert hashlib.sha256(route_text.replace('state.diagnostics?.[0]?.code','state.diagnostics[0]?.code').encode()).hexdigest()==route_fix['tested_before_nullable_type_fix_sha256']
assert sha(route_fix['path'])==route_fix['current_sha256']
preserved_gate_deltas={}
for name in required:
 g=gates[name];assert sha(g['log'])==g['log_sha256'],name
 assert g['candidate_before']==g['candidate_after'],(name,'candidate sources changed during command')
 delta={p:{'tested_sha256':g['candidate_after'].get(p),'final_sha256':h} for p,h in m['candidate_files'].items() if g['candidate_after'].get(p)!=h}
 if delta:
  if route_fix['path'] in delta:assert delta[route_fix['path']]['tested_sha256']==route_fix['tested_before_nullable_type_fix_sha256'],name
  assert set(delta)<=mechanical_paths,(name,'unclassified source delta',delta)
  if name=='phase5-focused':assert set(delta)-followon_accounting<={'tests/trade-import-action.test.ts'},(name,delta)
  if name in ['post-authorization-guards','ui-calendar','engine-security','affected-financial-consumers','A1-provenance']:assert set(delta)<=followon_accounting,(name,delta)
  assert name not in ['types','lint','whitespace','full','post-full-types','final-hash-guards','full-mechanical-affected'],name
  preserved_gate_deltas[name]={'source_differences':delta,'classification':'Later changes limited to explicit test dependency wiring/hash accounting and behavior-preserving Calendar server compatibility branch. Exact engine/financial/controller code exercised by this already-passed array remains unchanged. Final four test-only followon changes and two closed hash bookkeeping modules are separately pinned, exactly invertible and exercised by152 affected tests plus current hash guards/full suite. Affected full arrays/current hash guards/full suite/post-full types were rerun; contract §204 prevents gratuitous broad repeats.'}
 assert g['exit_code']==(1 if name=='full' else 0),(name,g['exit_code'])
 if g['summary']:
  assert g['summary']['cancelled']==g['summary']['todo']==0,name
  assert g['summary']['skipped']==0,name
  assert g['summary']['fail']==(1 if name=='full' else 0),name
for name,command in cfg['preserved'].items():assert gates[name]['command']==command,name
for name in ['phase5-focused','affected-financial-consumers','types','whitespace','full']:assert gates[name]['command']==cfg[name],name
assert gates['post-full-types']['command']==cfg['types']
for p,h in m['candidate_files'].items():assert sha(p)==h,p
for p,h in m['unchanged'].items():assert sha(p)==h,p
assert len(m['accepted_phase4_union'])==159
assert len(m['explicit_supersessions'])+len(m['unchanged'])==159
for p,r in m['explicit_supersessions'].items():assert r['old']==m['accepted_phase4_union'][p] and r['new']==sha(p) and r['reason'],p
for p,r in m['retired_historical'].items():assert sha(p)!=r['sha256'],p
assert len(m['retired_historical'])==10
for r in [m['contract'],m['allowlist'],m['implementation_base'],m['accepted_baseline'],m['source_baseline']]:assert sha(r['path'])==r['sha256']
for r in m['scope_addenda']:
 for key in ['addendum','authorization']:assert sha(r[key]['path'])==r[key]['sha256']
for p,h in m['frozen_manifests'].items():assert sha(p)==h,p
files=read('.agent/importer/PHASE_5_FILES.json');replay=read('.agent/importer/PHASE_5_DIFF_REPLAY.json')
assert files['candidate_manifest_sha256']==sha(manifest_path)
assert files['diff_sha256']==replay['source_diff_sha256']==sha('.agent/importer/PHASE_5_FILES.diff')
assert files['review_file_count']==len(m['candidate_files'])+1==replay['count']
for r in files['files']:assert sha(r['path'])==r['new_sha256']==replay['files'][r['path']],r['path']

narrow=read('.agent/importer/PHASE_5_CORRECTION_FILES.json')
assert narrow['manifest_sha256']==sha(manifest_path) and narrow['diff_sha256']==sha('.agent/importer/PHASE_5_CORRECTION_FILES.diff')
assert narrow['actual_corrected_sources']==len(m['correction_changes']) and narrow['review_files']==len(m['correction_changes'])+1
for r in narrow['files']:assert sha(r['path'])==r['corrected_sha256'] and sha(r['audit_backup'])==r['audited_sha256']
for r in audited['artifacts']:assert sha(r['backup'])==r['sha256']
account='lib/firestore/accounts.ts';account_hash='fccc70016dc821076a594e20045a4b5bd0dfb48c768f381e2585addfb46a3256'
assert sha(account)==account_hash
a1=read('.agent/importer/PHASE_5_TEST_NARROWING_AUTHORIZATION.json');wiring_path='.agent/importer/PHASE_5_MECHANICAL_TEST_WIRING_AUTHORIZATION.json';wiring=read(wiring_path)
assert sha(wiring_path)=='4c2207baa23659db745a3ba1091433cdbe07ed80559e1dbbfc2524c992f415f6'
assert m['administrative_scope_exceptions']==[{'authorization':{'path':p,'sha256':sha(p)}} for p in [wiring_path,followon_path]]
assert gates['full-mechanical-affected']['command']==['node','--experimental-strip-types','--test',*followon['extra_existing_paths']]
followon_inverse={}
for r in followon['paths']:
 assert sha(r['path'])==r['proposed_post_sha256'] and sha(r['patch'])==r['patch_sha256']
 assert sha(r['backup'])==r['pre_edit_sha256']==r['source_baseline_sha256']
 lines=Path(r['patch']).read_text().split('\n');hunks=[];i=0
 while i<len(lines):
  header=re.match(r'^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@',lines[i])
  if not header:i+=1;continue
  h={'start':int(header[1])-1,'old':[],'new':[]};i+=1
  while i<len(lines) and not lines[i].startswith('@@ '):
   line=lines[i];i+=1
   if line.startswith(' '):h['old'].append(line[1:]);h['new'].append(line[1:])
   elif line.startswith('-'):h['old'].append(line[1:])
   elif line.startswith('+'):h['new'].append(line[1:])
  hunks.append(h)
 prior=Path(r['path']).read_text().split('\n')
 for h in reversed(hunks):
  assert prior[h['start']:h['start']+len(h['new'])]==h['new']
  prior[h['start']:h['start']+len(h['new'])]=h['old']
 assert hashlib.sha256('\n'.join(prior).encode()).hexdigest()==r['pre_edit_sha256']
 followon_inverse[r['path']]={'current':r['proposed_post_sha256'],'exact_inverse_original':r['pre_edit_sha256'],'patch':bind(r['patch']),'existing_assertions_preserved':True}
for r in wiring['paths']:
 assert sha(r['path'])==r['proposed_post_sha256']
 assert sha(r['patch'])==r['patch_sha256']
 prior=Path(r['path']).read_text();lines=[line[1:]+'\n' for line in Path(r['patch']).read_text().split('\n') if line.startswith('+') and not line.startswith('+++')]
 assert len(lines)==9
 for line in lines:
  assert prior.count(line)==1;prior=prior.replace(line,'')
 assert hashlib.sha256(prior.encode()).hexdigest()==r['current_sha256']
 if r['path']==a1['path']:
  assert hashlib.sha256(prior.encode()).hexdigest()==a1['expected_post_edit_sha256']
  for edit in a1['edits']:
   assert prior.count(edit['insert']+edit['anchor'])==1;prior=prior.replace(edit['insert']+edit['anchor'],edit['anchor'])
  assert hashlib.sha256(prior.encode()).hexdigest()==a1['pre_edit_sha256']
case=a1['frozen_account_case']['exact_text'];assert case in Path(a1['path']).read_text() and len(case.encode())==507
assert hashlib.sha256(case.encode()).hexdigest()==a1['frozen_account_case']['sha256']
full=Path(gates['full']['log']).read_text()
failures=[{'name':a,'detail':b} for a,b in re.findall(r'^[ \t]*not ok \d+ - ([^\n]+)\n(.*?)(?=^[ \t]*(?:# Subtest:|ok \d+|not ok \d+)|\Z)',full,re.M|re.S)]
leaf=[r for r in failures if "type: 'test'" in r['detail']]
assert len(leaf)==1 and 'account' in leaf[0]['detail'].lower(),leaf
assert 'tests/trade-validation.test.ts' in leaf[0]['detail']

old_full=read('.agent/importer/PHASE_4_VERIFICATION.json')['gates']['full-final']
old_text=Path(old_full['log']).read_text();subtests=lambda s:Counter(re.findall(r'^\s*# Subtest: (.*)$',s,re.M))
old_names=subtests(old_text);new_names=subtests(full)
added=dict(new_names-old_names);removed=dict(old_names-new_names)
test_inventory={}
for p in sorted(Path('tests').rglob('*.test.ts')):
 text=p.read_text();names=re.findall(r'\b(?:test|it|describe)\(\s*["\']([^"\'\n]+)["\']',text)
 hits={name:added[name] for name in names if name in added}
 if hits:test_inventory[str(p)]={'sha256':sha(p),'added_literal_names':hits,'importer_file':str(p) in m['candidate_files']}
def source_tap_counts(text):
 current=None;records={}
 for line in text.splitlines():
  warning=re.search(r'Warning: Module type of file://'+re.escape(str(root))+r'/(tests/[^ ]+\.test\.ts) ',line)
  if warning:current=warning[1];records.setdefault(current,{'tests':0,'suites':0,'names':Counter()})
  if current:
   name=re.match(r'^\s*# Subtest: (.*)$',line)
   if name:records[current]['names'][name[1]]+=1
   kind=re.match(r"^\s*type: '(test|suite)'$",line)
   if kind:records[current][{'test':'tests','suite':'suites'}[kind[1]]]+=1
 return records
old_by_file=source_tap_counts(old_text);new_by_file=source_tap_counts(full)
for records,summary in [(old_by_file,old_full['summary']),(new_by_file,gates['full']['summary'])]:
 assert sum(r['tests'] for r in records.values())==summary['tests']
 assert sum(r['suites'] for r in records.values())==summary['suites']
source_growth={}
for p in sorted(set(old_by_file)|set(new_by_file)):
 old=old_by_file.get(p,{'tests':0,'suites':0,'names':Counter()});new=new_by_file.get(p,{'tests':0,'suites':0,'names':Counter()})
 if old!=new:source_growth[p]={'old_tests':old['tests'],'current_tests':new['tests'],'old_suites':old['suites'],'current_suites':new['suites'],'added_names':dict(new['names']-old['names']),'removed_names':dict(old['names']-new['names']),'current_source_sha256':sha(p),'importer_file':p in m['candidate_files'],'attribution':'Phase5 implementation' if p in m['candidate_files'] else 'Unrelated concurrent development/Insights/coach changes; Sol never edited this test'}
first_text=Path(followon['first_full']['path']).read_text();assert sha(followon['first_full']['path'])==followon['first_full']['sha256']
first_to_final={'added':dict(subtests(full)-subtests(first_text)),'removed':dict(subtests(first_text)-subtests(full))}
audited_gates=read(next(r['backup'] for r in audited['artifacts'] if r['path']=='.agent/importer/PHASE_5_GATE_RESULTS.json'));audited_full=audited_gates['full'];assert sha(audited_full['log'])==audited_full['log_sha256']
audited_text=Path(audited_full['log']).read_text();audited_to_corrected={'baseline':bind(audited_full['log']),'baseline_summary':audited_full['summary'],'added':dict(subtests(full)-subtests(audited_text)),'removed':dict(subtests(audited_text)-subtests(full))}

growth={'baseline':bind(old_full['log']),'baseline_summary':old_full['summary'],'current':bind(gates['full']['log']),'current_summary':gates['full']['summary'],'added_subtest_multiset':added,'removed_subtest_multiset':removed,'source_attribution':test_inventory,'actual_per_file_typed_TAP_count_and_names':source_growth,'first_failed_to_final_subtest_multiset':first_to_final,'audited_to_corrected_subtest_multiset':audited_to_corrected,'first_failed_count_analysis':bind('.agent/importer/PHASE_5_FIRST_FULL_COUNT_GROWTH.json'),'classification':'Actual complete TAP name multiset AND per-file module-warning assignment of every type:test/type:suite record; both counts independently sum to actual footer. New importer focused69 and interpretation8 tests are separate from concurrent development/Insights additions and renamed old controls. First failed full retained independently; final pinned test-only amendments preserve all test names/counts unless an explicit concurrent source delta is recorded.'}
Path('.agent/importer/PHASE_5_FULL_TEST_COUNT_CHANGE.json').write_text(json.dumps(growth,indent=2)+'\n')

typed=[read(f'.agent/importer/PHASE_5_TYPED_SOURCES_{label}.json') for label in ['BEFORE_FULL','BEFORE_POST_FULL_TYPES','AFTER_POST_FULL_TYPES']]
assert typed[1]['project_typed_sources']==typed[2]['project_typed_sources'],'type sources changed during final tsc'
current={p:sha(p) for p in typed[2]['project_typed_sources']};assert current==typed[2]['project_typed_sources'],'typed sources changed after final tsc'
typed_changes={p:{'before_full':typed[0]['project_typed_sources'].get(p),'after_post_full_types':h} for p,h in typed[2]['project_typed_sources'].items() if typed[0]['project_typed_sources'].get(p)!=h}
assert all(p not in m['candidate_files'] for p in typed_changes),'importer source changed during final gates'
assert not typed[2]['duplicate_generated_paths']
types={'command':gates['post-full-types']['command'],'actual_working_tree':True,'after_final_full_suite':gates['post-full-types']['started_at']>gates['full']['finished_at'],'snapshot_bindings':[bind(f'.agent/importer/PHASE_5_TYPED_SOURCES_{label}.json') for label in ['BEFORE_FULL','BEFORE_POST_FULL_TYPES','AFTER_POST_FULL_TYPES']],'project_source_count':typed[2]['project_typed_source_count'],'during_tsc_sources_byte_equal':True,'current_sources_byte_equal_to_final_tsc':True,'changes_between_full_and_final_tsc':typed_changes,'tsconfig_unchanged':all(r['tsconfig_sha256']==typed[0]['tsconfig_sha256'] for r in typed),'generated_environment':'Earlier development generated duplicate files disappeared externally; Sol never moved, deleted or backed up .next files. Final actual scan contains zero duplicate generated files; no altered command/config or snapshot substitute.'}
assert types['after_final_full_suite'] and types['tsconfig_unchanged']

for r in read('.agent/importer/PHASE_5_CONSUMER_AUDIT.json')['consumer_table']:assert sha(r['path'])==r['sha256'],('consumer ledger stale',r['path'])
browser=read('.agent/importer/PHASE_5_CHROME_BROWSER_PASS.json')
assert sha('.agent/importer/PHASE_5_CHROME_BROWSER_PASS.json')=='48e100d10b655c2c0045424828c3e6055baaa5467291465fe0881d6551ce110d'
assert sha('.agent/importer/PHASE_5_BROWSER_SHUTDOWN.json')=='1ba85f6863005077035d5ec71a625aebcbb827192bf785a35fba1b0704403230'
for r in browser['artifacts']:
 assert sha(r['path'])==r['sha256'],r['path']
runtime=browser['runtime_bindings'];current_deltas=[]
for r in runtime:
 if sha(r['path'])!=r['sha256']:current_deltas.append({**r,'current_sha256':sha(r['path'])})
assert len(runtime)==68 and [r['path'] for r in current_deltas]==['lib/trading/trades.ts']
fixtures={p:bind(p) for p in ['tests/fixtures/import-phase-5-desktop.csv','tests/fixtures/import-phase-5-reversal.csv']}
assert fixtures['tests/fixtures/import-phase-5-reversal.csv']['sha256']=='67555dafe156305ad31aefd12a2785a6137fb79851114c0a57b92ce502f2aa9d'
exact=read('.agent/importer/PHASE_5_EXACT_FIXTURE_BINDINGS.json')
assert exact['fixtures']['desktop']['bytes']==160 and exact['fixtures']['reversal']['bytes']==305

tests_by_requirement={f'F5-{n:02d}':[] for n in range(1,12)}
for name in subtests(Path(gates['phase5-focused']['log']).read_text()):
 match=re.match(r'(F5-\d{2})',name)
 if match:tests_by_requirement[match[1]].append(name)
requirements={
'F5-01':'Closed financial schema/aliases/raw authority, zero versus null, independent provenance replay and exact decomposition.',
'F5-02':'Exact fee-less desktop mapping→source→v2 dual acknowledgment→handoff→real fenced engine;12100 gross/11450 reported net/unknown fees.',
'F5-03':'Missing report and fee actual persisted completion stays unavailable, partial reports never sum into authority; known zero remains known.',
'F5-04':'Original newest-first five-row reversal;48000/1000 gross,48435 combined once, two unknown individuals; losing/zero/missing/permutation/repeated crossings.',
'F5-05':'Current canonical account days, DST/non-midnight and month boundary; lifetime known once, affected day/month/equity withheld.',
'F5-06':'Real transactions: pending/final member rollback, lost response, manual/worker race, stale fence, corrupt bindings, retry, edit/delete invalidation, exact duplicates and cross-account source isolation.',
'F5-07':'Actual edit action/parser/repository/draft: unknown blank versus0, preserved metadata closure, exact original executions, explicit economic acknowledgment, original history, stale and move guards.',
'F5-08':'Actual account/day/Calendar/Coach/Insights consumers, owned group joins, mixed legacy/v2, page and token fences, fm2 memory races and truthful individual-outcome withholding.',
'F5-09':'Source/interpretation/item/shard/plan/group/join limits, hostile requests, no forged authority, default-disabled writer and stored-v2 recovery; existing Calendar8000 cap and worker250-write/8MB controls preserved.',
'F5-10':'Actual controller/recovery/current joins, both unchecked/reset acknowledgments, global102-trade counts, stale original USD, accessible truthful UI and actual Chrome desktop/mobile controls.',
'F5-11':'Immutable execution/job/claim identities and old evaluator1 regressions, fee-bearing values, source/saved-map/retention/worker compatibility, exact closed hash/supersession/retired guards.'}
for key in requirements:
 assert tests_by_requirement[key],key
 for name in tests_by_requirement[key]:assert name in subtests(full) and name not in {r['name'] for r in failures},('control missing from final current full',name)

packet_control_names=[name for name in subtests(Path(gates['phase5-focused']['log']).read_text()) if name.startswith('P5-F')]
assert len(packet_control_names)==4
for name in packet_control_names:assert name in subtests(full) and name not in {r['name'] for r in failures}
correction_browser=None
if not chrome_pending:
 correction_browser=read('.agent/importer/PHASE_5_CORRECTION_CHROME_BROWSER_PASS.json')
 assert correction_browser['status'].startswith('PASS'),correction_browser['status']
 for r in correction_browser['artifacts']:assert sha(r['path'])==r['sha256']
correction_isolation=read('.agent/importer/PHASE_5_CORRECTION_BROWSER_ISOLATION.json')
for p,h in correction_isolation['runtimeHashes'].items():assert sha(p)==h
assert sha(correction_isolation['model']['path'])==correction_isolation['model']['sha256']
correction_model=read(correction_isolation['model']['path'])
assert correction_model['model']['group'] is None and correction_model['model']['groupUnavailable'] is True and correction_model['original_account_exists'] is False
for p,h in correction_model['source_bindings'].items():assert sha(p)==h
source_base=read('.agent/importer/PHASE_5_SOURCE_BASELINE.json')
allow=read('.agent/importer/PHASE_5_ALLOWLIST.json');allowed={r['path'] for r in allow['existing']}
for r in m['scope_addenda']:
 a=read(r['authorization']['path'])
 if r['id']=='P5-A1':allowed.add(a['path'])
 allowed.update(p['path'] for p in a.get('additional_existing_paths',[]))
 allowed.update(p['path'] for p in a.get('paths',[]) if p.get('additional_file_scope'))
allowed.add(wiring['extra_existing_path']);allowed.update(followon_paths)
confirmed={r['path'] for r in read('.agent/importer/PHASE_5_OUTSIDE_SCOPE_ATTRIBUTION.json')['items'] if 'Unrelated concurrent' in r.get('attribution','')}
confirmed.add('tests/coach-room.test.ts')
outside=[]
for r in source_base['files']:
 p=r['path']
 if p not in allowed and Path(p).exists() and sha(p)!=r['sha256']:
  assert p in confirmed,('unattributed outside delta',p)
  outside.append({'path':p,'source_baseline_sha256':r['sha256'],'current_sha256':sha(p),'attribution':'Unrelated concurrent work; Sol never edited during Phase5; excluded from candidate/diff; preserved.'})
unused=[{'path':p,'current_sha256':sha(p),'concurrent_excluded':p in m['concurrent_unmodified_allowed']} for p in sorted(allowed-set(m['existing_changes']))]

head=subprocess.run(['git','rev-parse','HEAD'],capture_output=True,text=True,check=True).stdout.strip()
staged=subprocess.run(['git','diff','--cached','--name-only'],capture_output=True,text=True,check=True).stdout
assert head=='ffa03c9c743e2684e603d157f5d20ebdfe94a7ad' and not staged
port=subprocess.run(['lsof','-nP','-iTCP:4319','-sTCP:LISTEN'],capture_output=True,text=True)
if not chrome_pending:assert port.returncode==1 and not port.stdout,'owned fixture still listens'
process_log='/private/tmp/vertsai-phase5-correction-final-process-list.log'
active=[s for s in Path(process_log).read_text().splitlines() if ('node --experimental-strip-types --test ' in s or 'node --experimental-strip-types --input-type' in s or 'next' in s and '--port 4319' in s) and not re.search(r'\b(?:zsh|bash|python3)\b',s)]
if chrome_pending:assert all('next' in s and '--port 4319' in s for s in active),active
else:assert not active,active
process={'at_utc':stamp(),'original_fixture_shutdown':bind('.agent/importer/PHASE_5_BROWSER_SHUTDOWN.json'),'correction_fixture_shutdown':bind('.agent/importer/PHASE_5_CORRECTION_BROWSER_SHUTDOWN.json') if Path('.agent/importer/PHASE_5_CORRECTION_BROWSER_SHUTDOWN.json').exists() else None,'correction_fixture_held_only_for_pending_Chrome':bool(chrome_pending and port.returncode==0),'listener_check':{'command':['lsof','-nP','-iTCP:4319','-sTCP:LISTEN'],'exit_code':port.returncode,'stdout':port.stdout,'stderr':port.stderr},'process_snapshot':{'command':['ps','-axo','pid,ppid,etime,command'],'exit_code':0,'actual_saved_output':bind(process_log)},'test_or_owned_fixture_processes':active,'no_unrelated_processes_stopped':True}
Path('.agent/importer/PHASE_5_CORRECTION_FINAL_PROCESS_CLEANUP.json').write_text(json.dumps(process,indent=2)+'\n')

evidence_paths=[
'.agent/importer/PHASE_5_DEFINITION_EVIDENCE.json','.agent/importer/PHASE_5_IMPLEMENTATION_BASE.json','.agent/importer/PHASE_5_BASELINE.json','.agent/importer/PHASE_5_SOURCE_BASELINE.json','.agent/importer/PHASE_5_GATES.json',
'.agent/importer/PHASE_5_GATE_RESULTS.json','.agent/importer/PHASE_5_FILES.json','.agent/importer/PHASE_5_FILES.diff','.agent/importer/PHASE_5_DIFF_REPLAY.json',
'.agent/importer/PHASE_5_CONSUMER_AUDIT.json','.agent/importer/PHASE_5_FULL_TEST_COUNT_CHANGE.json','.agent/importer/PHASE_5_EXACT_FIXTURE_BINDINGS.json','.agent/importer/PHASE_5_FIXTURE_CAPTURE_COMMAND.json','.agent/importer/PHASE_5_MECHANICAL_TEST_WIRING_VERIFICATION.json',
'.agent/importer/PHASE_5_UI_DETECTOR_RUN.json','.agent/importer/PHASE_5_UI_DETECTOR.json','.agent/importer/PHASE_5_UI_DETECTOR.stderr.txt',
'.agent/importer/PHASE_5_BROWSER_FIRST_ROUND.json','.agent/importer/PHASE_5_BROWSER_CORRECTION_PACKET.json','.agent/importer/PHASE_5_CHROME_BROWSER_PASS.json','.agent/importer/PHASE_5_BROWSER_SHUTDOWN.json','.agent/importer/PHASE_5_BROWSER_ISOLATION.json','.agent/importer/PHASE_5_BROWSER_MODELS.json',
'.agent/importer/PHASE_5_POST_BROWSER_SOURCE_DELTA.json','.agent/importer/PHASE_5_FINAL_POST_BROWSER_SOURCE_DELTA.json','.agent/importer/PHASE_5_RECEIPT_TYPE_RELOCATION.json',
'.agent/importer/PHASE_5_NEW_WHITESPACE.json','.agent/importer/PHASE_5_MECHANICAL_TEST_WIRING_AUTHORIZATION.json','.agent/importer/PHASE_5_MECHANICAL_TEST_WIRING_IMPLEMENTATION.json','.agent/importer/PHASE_5_LEGACY_HARNESS_WIRING_REQUEST.json','.agent/importer/PHASE_5_TRADE_PAGING_WIRING_PROPOSED.diff','.agent/importer/PHASE_5_TRADE_VALIDATION_WIRING_PROPOSED.diff','.agent/importer/PHASE_5_TEST_NARROWING_IMPLEMENTATION.json','.agent/importer/PHASE_5_COACH_SCOPE_RESTORATION.json',
'.agent/importer/PHASE_5_OUTSIDE_SCOPE_ATTRIBUTION.json','.agent/importer/PHASE_5_COACH_ROOM_ATTRIBUTION.json','.agent/importer/PHASE_5_LATEST_OUTSIDE_CONCURRENT_PROGRESS.json','.agent/importer/PHASE_5_CORRECTION_FINAL_PROCESS_CLEANUP.json','.agent/importer/PHASE_5_CORRECTION_EVIDENCE_LOG_DEVIATION.json']
evidence_paths +=[correction_packet,'.agent/importer/PHASE_5_AUDIT_EVIDENCE.json','.agent/importer/PHASE_5_AUDIT_CONTROLS.ts','.agent/importer/PHASE_5_AUDITED_BASELINE.json','.agent/importer/PHASE_5_CORRECTION_FILES.json','.agent/importer/PHASE_5_CORRECTION_FILES.diff','.agent/importer/PHASE_5_CORRECTION_HISTORY.json','.agent/importer/PHASE_5_CORRECTION_BROWSER_MODEL.json','.agent/importer/PHASE_5_CORRECTION_MODEL_CAPTURE.ts','.agent/importer/PHASE_5_CORRECTION_BROWSER_ISOLATION.json','.agent/importer/PHASE_5_CORRECTION_BROWSER_PREFLIGHT.json']
if not chrome_pending:evidence_paths+=['.agent/importer/PHASE_5_CORRECTION_CHROME_BROWSER_PASS.json','.agent/importer/PHASE_5_CORRECTION_BROWSER_SHUTDOWN.json']
elif Path('.agent/importer/PHASE_5_CORRECTION_BROWSER_SHUTDOWN.json').exists():evidence_paths+=['.agent/importer/PHASE_5_CORRECTION_BROWSER_SHUTDOWN.json']
evidence_paths +=[followon_path,'.agent/importer/PHASE_5_FULL_MECHANICAL_TEST_FOLLOWON_REQUEST.json','.agent/importer/PHASE_5_FULL_MECHANICAL_TEST_FOLLOWON_IMPLEMENTATION.json','.agent/importer/PHASE_5_FULL_MECHANICAL_TEST_FOLLOWON_VERIFICATION.json','.agent/importer/PHASE_5_FIRST_FULL_FAILURE_DIAGNOSIS.json','.agent/importer/PHASE_5_FIRST_FULL_COUNT_GROWTH.json','.agent/importer/PHASE_5_NEW_CONCURRENT_FULL_TESTS.json','.agent/importer/PHASE_5_ROUTING_DIAGNOSTIC_TYPE_FIX.json']
evidence_paths +=[r['patch'] for r in followon['paths']]
evidence_paths +=[r[key]['path'] for r in m['scope_addenda'] for key in ['addendum','authorization']]
evidence_paths +=list(m['scope_lineage']['supplement_definitions'])
evidence_paths +=[f'.agent/importer/PHASE_5_TYPED_SOURCES_{label}.json' for label in ['BEFORE_FULL','BEFORE_POST_FULL_TYPES','AFTER_POST_FULL_TYPES']]
history=[p for folder in ['phase5-initial-gate-history','phase5-before-workflow-type-relocation','phase5-before-legacy-routing-test-update','phase5-before-final-mechanical-controls'] for p in Path('.agent/importer',folder).rglob('gates.json')]
frozen=[*m['frozen_manifests'],'.agent/importer/SLICE_10_ACCEPTANCE.md','.agent/importer/SLICE_11_ACCEPTANCE.md','.agent/importer/PHASE_3_ACCEPTANCE.md','.agent/importer/PHASE_3_HUMAN_CHECKPOINT.md','.agent/importer/PHASE_4_ACCEPTANCE.md','.agent/importer/PHASE_4_HUMAN_CHECKPOINT.md']
verification={
'version':1,'phase':5,'status':'CODE_GATE_COMPLETE_CHROME_PENDING' if chrome_pending else 'ready-for-independent-whole-phase-audit','independent_acceptance':False,'correction_status':'both code findings fixed; required narrow Chrome verification blocked by locked Mac' if chrome_pending else 'both consolidated audit findings fixed; final independent acceptance pending','completed_at_utc':stamp(),'observed_head':head,'staging':'empty','git_workflow_writes':False,
'authority':{k:m[k] for k in ['contract','allowlist','implementation_base','accepted_baseline','source_baseline','scope_addenda','scope_lineage','administrative_scope_exceptions','correction_packet','audited_candidate']},'candidate_manifest':bind(manifest_path),'candidate_status':m['status'],
'scope':{'allowed_existing_count':len(allowed),'candidate_source_count':len(m['candidate_files']),'review_file_count':files['review_file_count'],'accepted_union_count':159,'actual_accepted_supersessions':len(m['explicit_supersessions']),'protected_accepted_count':len(m['unchanged']),'accepted_union_exact':True,'candidate_hashes_exact':True,'all_retired10_absent':True,'immutable_self_excluded_manifest':True,'unused_allowed_paths':unused,'concurrent_outside_scope':outside,'concurrent_allowed_excluded':m['concurrent_unmodified_allowed'],'exact_changed_new_list':bind('.agent/importer/PHASE_5_FILES.json'),'exact_diff':bind('.agent/importer/PHASE_5_FILES.diff'),'byte_exact_temporary_baseline_patch_replay':bind('.agent/importer/PHASE_5_DIFF_REPLAY.json'),'ancillary_historical_raw_process_log_deviation':bind('.agent/importer/PHASE_5_CORRECTION_EVIDENCE_LOG_DEVIATION.json'),'prior_restored_deviations':['Two unneeded mapping-suggestion aliases restored byte-exact to73ccc985…; explicit mapping proves fixture without aliases.','Prior coach-memory edit restored byte-exact001e7a1a… before P5-A5; subsequent source starts from its authorized original base.'],'account_source':bind(account),'A1_test_current_wiring_post':bind(a1['path']),'A1_immutable_post_restored_by_exact_inverse_wiring':a1['expected_post_edit_sha256'],'administrative_exception':bind(wiring_path),'frozen_Account_case_sha256':a1['frozen_account_case']['sha256']},
'frozen_accepted_artifacts':{p:bind(p) for p in frozen},'gates':{name:gates[name] for name in required},'preserved_passed_gate_source_differences':preserved_gate_deltas,'gate_log_bindings':{gates[name]['log']:bind(gates[name]['log']) for name in required},
'whole_phase_controls':{key:{'required_behavior':requirements[key],'actual_passed_tests':tests_by_requirement[key],'each_named_control_present_and_passing_in_final_current_full':True} for key in requirements},
'full_suite':{'summary':gates['full']['summary'],'sole_known_failure':leaf[0],'all_reported_failure_records':failures,'classification':'Unchanged Account fake QuerySnapshot.empty leaf only; Account production and exact507-byte test case remain frozen. No new importer failure, timeout, cancel, skip or todo.','actual_test_count_change':bind('.agent/importer/PHASE_5_FULL_TEST_COUNT_CHANGE.json')},
'type_environment':types,'audit_correction':{'packet':bind(correction_packet),'original_audit':bind('.agent/importer/PHASE_5_AUDIT_EVIDENCE.json'),'immutable_audited_baseline':bind('.agent/importer/PHASE_5_AUDITED_BASELINE.json'),'preserved_submission':bind('.agent/importer/PHASE_5_CORRECTION_HISTORY.json'),'changed_sources':m['correction_changes'],'narrow_listing':bind('.agent/importer/PHASE_5_CORRECTION_FILES.json'),'narrow_diff':bind('.agent/importer/PHASE_5_CORRECTION_FILES.diff'),'meaningful_current_controls':packet_control_names,'all_named_controls_passing_in_final_full':True,'Chrome_historical_unavailable':{'status':'PENDING','reason':'Native installed Chrome cannot be controlled while Mac is locked; human unlock request pending. No alternate browser/pass invented.','preflight':bind('.agent/importer/PHASE_5_CORRECTION_BROWSER_PREFLIGHT.json')} if chrome_pending else bind('.agent/importer/PHASE_5_CORRECTION_CHROME_BROWSER_PASS.json'),'actual_model':bind('.agent/importer/PHASE_5_CORRECTION_BROWSER_MODEL.json'),'source_bytes_unchanged_after_correction_Chrome':None if chrome_pending else True,'source_copy_model_exact_before_pending_Chrome':True,'old_UI_component_unchanged':sha('components/app/TradeFinancialEvidence.tsx')==audited_records['components/app/TradeFinancialEvidence.tsx']['sha256']},
'consumer_audit':{'source_hits':bind('.agent/importer/PHASE_5_CONSUMER_AUDIT.json'),'method':'Actual rg source search with per-file hash and handling/exclusion for nullable values, additive coverage versus individual outcomes, and separate Finance ledger totals.','nullable_coalescing_log':bind('/private/tmp/vertsai-phase5-nullable-coalescing-audit.log'),'source_hit_log':bind('/private/tmp/vertsai-phase5-consumer-source-hits.log')},
'fixtures':{'raw_files':fixtures,'exact_original_mappings_confirmations_account_workflow_and_cells':bind('.agent/importer/PHASE_5_EXACT_FIXTURE_BINDINGS.json'),'binding_command':read('.agent/importer/PHASE_5_FIXTURE_CAPTURE_COMMAND.json')['command'],'binding_exit_code':0,'binding_log':bind('/private/tmp/vertsai-phase5-exact-fixture-bindings.log'),'desktop_gross_minor':12100,'desktop_reported_net_minor':11450,'desktop_costs':None,'reversal_gross_minor':[48000,1000],'reversal_combined_net_minor':48435,'reversal_individual_net_and_costs':None},
'browser':{'final_proof':bind('.agent/importer/PHASE_5_CHROME_BROWSER_PASS.json'),'first_round_preserved':bind('.agent/importer/PHASE_5_BROWSER_FIRST_ROUND.json'),'initial_consolidated_correction_packet':bind('.agent/importer/PHASE_5_BROWSER_CORRECTION_PACKET.json'),'detector_single_run':bind('.agent/importer/PHASE_5_UI_DETECTOR_RUN.json'),'isolation':bind('.agent/importer/PHASE_5_BROWSER_ISOLATION.json'),'real_engine_model_capture':bind('.agent/importer/PHASE_5_BROWSER_MODELS.json'),'actual_module_count_at_visual_test':68,'module_artifacts_current_unchanged':67,'actual_current_post_browser_deltas':current_deltas,'delta_controls':{'command':gates['phase5-focused']['command'],'log':gates['phase5-focused']['log'],'test':'F5-07.06 actual edit Server Action authenticates, preserves blank fees and refuses forged authority or unacknowledged economic change','supplement':bind('.agent/importer/PHASE_5_FINAL_POST_BROWSER_SOURCE_DELTA.json')},'artifact_count':len(browser['artifacts']),'native_installed_Chrome':True,'viewports':browser['viewports'],'limitations':browser['limitations'],'cleanup':process,'no_credentials_Firebase_live_routes':True,'no_new_UI_delta_after_confirmatory_round':True},
'whitespace':{'required_gate':gates['whitespace'],'new_file_additional_scan':bind('.agent/importer/PHASE_5_NEW_WHITESPACE.json'),'literal_fixture_exceptions':'Only required CRLF and desktop trailing empty row; pinned original160/305 bytes retained. No source whitespace findings.'},
'evidence_bindings':{str(p):bind(p) for p in evidence_paths},'historical_gate_evidence':{str(p):bind(p) for p in history},'first_failed_full_history':{'gate':read('.agent/importer/phase5-first-full-mechanical-history/PHASE_5_GATE_RESULTS.json')['full'],'history_files':{str(p):bind(p) for p in Path('.agent/importer/phase5-first-full-mechanical-history').rglob('*') if p.is_file()},'classification':bind('.agent/importer/PHASE_5_FIRST_FULL_FAILURE_DIAGNOSIS.json')},'full_mechanical_followon':{'authorization':bind(followon_path),'inverse_originals':followon_inverse,'actual_affected_gate':gates['full-mechanical-affected'],'no_production_UI_CSS_changes':True},
'deployment':{'financial_v2_writers_default_disabled':True,'writer_exact_flag':'IMPORT_FINANCIAL_V2_WRITES_ENABLED=1 plus deployed reader2','worker_activation':False,'index_deployment':False,'production_migration':False,'live_scheduler':False,'credentials_used':False,'network_or_production_writes':False,'operations_spec':bind('docs/import-phase-5-operations.md'),'Phase6':'Unstarted; separately defined only after independent Phase5 acceptance.'}}
Path('.agent/importer/PHASE_5_VERIFICATION.json').write_text(json.dumps(verification,indent=2)+'\n')
print('Ready',len(m['candidate_files']),'candidate sources',files['review_file_count'],'review files','manifest',sha(manifest_path),'verification',sha('.agent/importer/PHASE_5_VERIFICATION.json'))
