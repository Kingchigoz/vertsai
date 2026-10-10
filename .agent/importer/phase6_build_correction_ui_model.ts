import {writeFileSync} from 'node:fs';
import {withEnrichment,phase6RepositoryFixture,phase6Harness,phase6Port,phase6Fixture,phase6RichFixture,phase6ComponentFixture} from '../../tests/helpers/import-phase-6.ts';
import {loadUi,uiAccounts} from '../../tests/helpers/import-phase-3-slice-12.ts';
import {ok} from '../../tests/helpers/import-phase-5.ts';
import {shardRetainedImportSource} from '../../lib/trading/import/retained-source.ts';
const output=process.argv[2];if(!output||!output.startsWith('/private/tmp/'))throw new Error('private fixture model path required');
await withEnrichment(async()=>{
 const runtime=loadUi();
 async function committed(kind:'desktop'|'reversal',component=false){
  const f=component?await phase6ComponentFixture():await phase6RepositoryFixture(kind),unit=f.page.units[0]!;
  const controller=new runtime.controller.ImportUiController(phase6Port(f.h).port,uiAccounts,{mode:'generic',accountId:'account',sessionId:f.request.sessionId});await controller.initialize();await controller.compareEnrichment();
  const state=structuredClone(controller.getSnapshot());
  const combined=ok(await f.h.enrichment.previewEnrichmentUnit('owner',{version:1,...f.request,expectedRevision:1,unitId:unit.unitId,allocationRule:null}));
  const preview=kind==='reversal'?ok(await f.h.enrichment.previewEnrichmentUnit('owner',{version:1,...f.request,expectedRevision:1,unitId:unit.unitId,allocationRule:'realised-net-of-row-fee'})):combined;
  const receipt=ok(await f.h.enrichment.applyEnrichmentUnit('owner',{version:1,...f.request,expectedRevision:1,unitId:unit.unitId,previewDigest:preview.previewDigest,acknowledgeFinancialChange:true,allocationAcknowledgment:preview.allocationAcknowledgment}));
  const after=await f.h.trades.getTrade('owner',f.before[0]!.id);if(!after?.financial)throw new Error('missing real enriched member');const history=await f.h.enrichmentReaders.readHistoricalEnrichment('owner',after);if(!history)throw new Error('missing real proof');
  const pageAfter=ok(await f.h.enrichment.listEnrichmentUnits('owner',{version:1,...f.request,expectedRevision:1,pageIndex:0}));
  f.h.put('users/owner/accounts/account',undefined);const unavailable=await f.h.enrichmentReaders.readHistoricalEnrichment('owner',after);if(unavailable!==null)throw new Error('historical deletion was not refused');
  const historicalGroup=f.h.enrichmentReaders.historicalEnrichmentGroup(after,history);if(kind==='reversal'&&!historicalGroup)throw new Error('missing actual historical group projection');
  return {state,combined,preview,receipt,before:f.before,after,history,historicalGroup,unavailable,pageAfter,page:f.page};
 }
 async function laterAllocation(){
  const f=await phase6RepositoryFixture('reversal'),unit=f.page.units[0]!;
  const combined=ok(await f.h.enrichment.previewEnrichmentUnit('owner',{version:1,...f.request,expectedRevision:1,unitId:unit.unitId,allocationRule:null}));
  const first=ok(await f.h.enrichment.applyEnrichmentUnit('owner',{version:1,...f.request,expectedRevision:1,unitId:unit.unitId,previewDigest:combined.previewDigest,acknowledgeFinancialChange:true,allocationAcknowledgment:null}));
  const before=await f.h.trades.listTrades('owner',{accountId:'account'}),controller=new runtime.controller.ImportUiController(phase6Port(f.h).port,uiAccounts,{mode:'generic',accountId:'account',sessionId:f.request.sessionId});await controller.initialize();await controller.compareEnrichment();const state=structuredClone(controller.getSnapshot()),page=state.enrichmentUnits!;if(page.classificationCounts['allocation-available']!==1)throw new Error('Actual later allocation discovery missing');
  const preview=ok(await f.h.enrichment.previewEnrichmentUnit('owner',{version:1,...f.request,expectedRevision:1,unitId:unit.unitId,allocationRule:'realised-net-of-row-fee'})),receipt=ok(await f.h.enrichment.applyEnrichmentUnit('owner',{version:1,...f.request,expectedRevision:1,unitId:unit.unitId,previewDigest:preview.previewDigest,acknowledgeFinancialChange:true,allocationAcknowledgment:preview.allocationAcknowledgment}));
  const after=await f.h.trades.getTrade('owner',f.before[0]!.id);if(!after?.financial)throw new Error('Missing allocated member');const history=await f.h.enrichmentReaders.readHistoricalEnrichment('owner',after);if(!history||history.proof.previousReceipts[0]?.receiptId!==first.receiptId)throw new Error('Missing actual prior receipt linkage');const pageAfter=ok(await f.h.enrichment.listEnrichmentUnits('owner',{version:1,...f.request,expectedRevision:1,pageIndex:0})),historicalGroup=f.h.enrichmentReaders.historicalEnrichmentGroup(after,history);f.h.put('users/owner/accounts/account',undefined);const unavailable=await f.h.enrichmentReaders.readHistoricalEnrichment('owner',after);if(unavailable!==null)throw new Error('Missing unavailable history');return {state,combined,preview,receipt,before,after,history,page,pageAfter,historicalGroup,unavailable};
 }
 const desktop=await committed('desktop'),reversal=await committed('reversal'),component=await committed('desktop',true),allocation=await laterAllocation();
 const rich=phase6RichFixture().source;const csv=[rich.headers,...rich.rows.map(row=>row.cells)].map(row=>row.join(';')).join('\r\n')+'\r\n';
 const conflictFixture=await phase6RepositoryFixture('desktop',undefined,csv.replace('120.00 USD','121.00 USD'));
 const conflictController=new runtime.controller.ImportUiController(phase6Port(conflictFixture.h).port,uiAccounts,{mode:'generic',accountId:'account',sessionId:conflictFixture.request.sessionId});await conflictController.initialize();await conflictController.compareEnrichment();const conflict=structuredClone(conflictController.getSnapshot());if(conflict.enrichmentUnits?.classificationCounts.conflict!==1)throw new Error('real conflict missing');
 const h=phase6Harness();h.seed();const fixture=phase6Fixture(),session=ok(await h.sessions.beginImportSession('owner',{accountId:'account',requestId:'00000000-0000-4000-8000-000000000060'})),ref={accountId:'account',sessionId:session.sessionId};ok(await h.sessions.acceptImportSessionSource('owner',ref,ok(shardRetainedImportSource(fixture.source))));
 const controller=new runtime.controller.ImportUiController(phase6Port(h).port,uiAccounts,{mode:'generic',...ref});await controller.initialize();const suggested=structuredClone(controller.getSnapshot());await controller.applyProviderPreset('ibkr/flex-stock-executions');if(controller.getSnapshot().error)throw new Error(controller.getSnapshot().error!);const blank=structuredClone(controller.getSnapshot());
 const path=`users/owner/importSessions/${session.sessionId}`;h.put(path+'/state/draft',{...h.store.get(path+'/state/draft')!,draft:fixture.draft,confirmations:fixture.confirmations});await controller.refresh();await controller.preview();if(controller.getSnapshot().error)throw new Error(controller.getSnapshot().error!);const ibkr=structuredClone(controller.getSnapshot());
 const models={version:1,derivation:'Actual retained source, ordinary approvals and durable jobs, explicit enrichment transactions and public proof readers; isolated in-memory datastore only',desktop,reversal,conflict,suggested,blank,ibkr,correction:{component,laterAllocation:allocation}};
 writeFileSync(output,JSON.stringify(models,null,2)+'\n');console.log(JSON.stringify({output,states:10,desktop:desktop.receipt.members,reversal:reversal.receipt.members,alreadyApplied:reversal.pageAfter.classificationCounts,conflict:conflict.enrichmentUnits?.classificationCounts}));
});
