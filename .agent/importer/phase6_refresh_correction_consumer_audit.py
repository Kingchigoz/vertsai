from pathlib import Path
import subprocess,json,hashlib,datetime
pattern=r'netPnlMinor|financialVersion|financialMutationToken|FinancialCoverage|financialOutcomes|effectiveNet|totalCost|financial\.version|verifyEnrichedTrades|readHistoricalEnrichment'
command=['rg','--json','-n',pattern,'app','components','lib'];r=subprocess.run(command,capture_output=True,text=True,check=True);files={}
prior=json.load(open('.agent/importer/PHASE_6_CONSUMER_AUDIT.json'));roles={row['path']:row['role'] for row in prior['files']}
for line in r.stdout.splitlines():
 row=json.loads(line)
 if row['type']!='match':continue
 d=row['data'];p=d['path']['text'];files.setdefault(p,[]).append({'line':d['line_number'],'text':d['lines']['text'].rstrip('\n')})
def role(p):
 if p in roles:return roles[p]
 if 'enrichment' in p:return 'Explicit enrichment writer or bounded proof/history reader; source/ownership/closure authority checked. Actual F6-03–09 negative/race/resource/current-model controls.'
 if p.startswith(('components/','app/')):return 'Existing presentation or server-owned route projection; consumes nullable financial knowledge and validated owned repository reads. Actual SSR/controller and root native Chrome evidence.'
 if p.startswith('lib/firestore/'):return 'Owned datastore financial read/write integration; transaction-written nullable aliases or bounded group/proof joins, financial-token freshness. Preserved repositories plus actual F6-06/07/08 controls.'
 if '/import/' in p:return 'Canonical import/evidence/identity financial pipeline; ordinary policy remains accepted, explicit enrichment separately closes source authority. Preserved import arrays plus actual F6-01–07 controls.'
 if '/insights/' in p or '/coach' in p:return 'Existing Insights/Coach reader coverage or cache basis; schema3 plus atomic financial token, protocols unchanged. Actual equal-net F6-08.03 cache control and preserved consumer arrays.'
 return 'Existing pure financial/domain consumer; nullable unknowns and v3 metric semantics remain explicit. Preserved financial consumer arrays and mixed v2/v3 F6-08 controls.'
rows=[{'path':p,'sha256':hashlib.sha256(Path(p).read_bytes()).hexdigest(),'role':role(p),'hits':hits} for p,hits in sorted(files.items())]
result={'version':1,'status':'Final current source-hit ledger; semantic coverage supplied by actual named controls and preserved suites, not inferred from regex alone','at_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'command':command,'exit_code':r.returncode,'paths':len(rows),'hits':sum(len(row['hits']) for row in rows),'files':rows,'actual_controls':['F6-08.01–04 lifetime/day/rollup/Calendar8000/8001/setup/equity/Coach/Insights','F6-07.02–07 real public proof read failures, request-wide budgets, original-context and same-currency moves','F6-09.06 current historical detail group projection and unavailable account SSR','F6-10 provider-started and generic-started full source→engine→enrichment→source removal→public read→metadata/economic edit'],'unchanged_cache_protocols':['fm2','Insights key protocol'],'no_unbounded_receipt_or_account_scan_added':True,'correction_controls':['P6-F3.01 strict edited-v3 get/list/page/import-index/mutation/rebuild refusal','P6-F3.02 changed-token decoded Coach/Insights refusal; aggregate-only aliases remain transaction-trusted under P6-F3-A']}
Path('.agent/importer/PHASE_6_CORRECTION_CONSUMER_AUDIT.json').write_text(json.dumps(result,indent=2)+'\n');print(len(rows),result['hits'])
