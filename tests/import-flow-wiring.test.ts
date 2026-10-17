import assert from 'node:assert/strict';
import {test} from 'node:test';
import {controllerFor} from './helpers/import-phase-3-slice-12.ts';
import type {ImportClientPort} from '../components/app/import/import-client-port.ts';
import {ImportFlowHooks,needsPlatformContext,matchReviewReady,retainMatchSnapshot,shouldOfferSharedLayout,uploadSelectedFile,type ImportFlowHookPort} from '../components/app/import-flow/flow-hooks.ts';
import {PLATFORMS,canonicalPlatformId,screenPlatformId,cashHistoryAvailable} from '../components/app/import-flow/platforms.ts';
import {IMPORT_PLATFORM_IDS} from '../lib/trading/import/platforms.ts';
import {readDates,recognizeSide} from '../components/app/import-flow/read-file.ts';
import {simpleMappingEdits} from '../components/app/import-flow/simple-mapping.ts';
import {projectSharedImportLayout} from '../lib/trading/import/shared-layout.ts';
import {sharedLayoutFixture} from './helpers/shared-layout-fixture.ts';
import type {ImportUiController,ImportUiState} from '../lib/trading/import/import-ui-state.ts';
import type {ImportPlatformContext} from '../lib/trading/import/platform-context.ts';
function deferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(done=>{resolve=done;});return {promise,resolve};}
function fixture(){
 const f=sharedLayoutFixture('ZZPRIV'),layout=projectSharedImportLayout('other',f.source,f.draft)!;
 let state={accountId:'account',sessionId:'session',session:{state:'reviewing',artifactDigest:f.source.artifactDigest,structuralSchemaFingerprint:layout.structuralSchemaFingerprint},review:{report:{state:{draft:{entries:[]}}}},progress:null,archivedSession:null,jobId:'',busy:null,error:null} as unknown as ImportUiState;
 const listeners=new Set<()=>void>(),calls:{read:unknown[];set:unknown[];offer:unknown[];upload:unknown[];file:unknown[]}={read:[],set:[],offer:[],upload:[],file:[]};
 let context:ImportPlatformContext={version:1,accountId:'account',sessionId:'session',platformId:'other',platformRevision:1};
 const set=(value:ImportUiState)=>{state=value;listeners.forEach(fn=>fn());};
 const controller={getSnapshot:()=>state,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>listeners.delete(fn);},async startNew(){set({...state,sessionId:'reserved',session:{...state.session!,state:'awaiting-upload'},busy:'Reserving an import'});set({...state,busy:null});},setFile(file:unknown){calls.file.push(file);},async upload(...args:unknown[]){calls.upload.push(args);}} as unknown as ImportUiController;
 const offer={version:1 as const,status:'suggested' as const,layout,agreeingTraders:3,confirmationRequired:true as const,columnSuggestionsOnly:true as const};
 const port={read:async(input:unknown)=>{calls.read.push(input);return {ok:true,value:context};},set:async(input:unknown)=>{calls.set.push(input);const v=input as {platformId:ImportPlatformContext['platformId']};context={...context,platformId:v.platformId,platformRevision:context.platformRevision+1};return {ok:true,value:context};},offer:async(input:unknown)=>{calls.offer.push(input);return {ok:true,value:offer};}} as ImportFlowHookPort;
 return {f,layout,offer,controller,port,calls,get:()=>state,set,getContext:()=>context,setContext:(value:ImportPlatformContext)=>{context=value;}};
}
test('central catalog covers every closed platform and aliases are explicit and reversible',()=>{
 assert.deepEqual(new Set(PLATFORMS.map(p=>canonicalPlatformId(p.id))),new Set(IMPORT_PLATFORM_IDS));
 for(const [id,canonical] of [['ttp','trade-the-pool'],['mt5','metatrader-5'],['sierra','sierra-chart'],['matchtrader','match-trader'],['topstepx','topstepx-projectx'],['projectx','topstepx-projectx']] as const){assert.equal(canonicalPlatformId(id),canonical);assert.equal(screenPlatformId(canonical,id),id);}
 assert.equal(canonicalPlatformId('__proto__'),null);assert.equal(canonicalPlatformId('not-a-platform'),null);assert.equal(screenPlatformId('ibkr','ttp'),'ibkr');assert.equal(cashHistoryAvailable,false);
 for(const id of ['tradingview','oanda','etrade','fidelity','das','moomoo','other']){const p=PLATFORMS.find(p=>p.id===id)!;assert.equal(p.verified,false);assert.deepEqual(p.steps,[]);}
});
test('platform read uses two keys; URL hints never overwrite saved selection and explicit changes use independent revision',async()=>{
 const f=fixture(),hooks=new ImportFlowHooks(f.controller,f.port);await hooks.read();assert.deepEqual(f.calls.read[0],{accountId:'account',sessionId:'session'});
 f.setContext({...f.getContext(),platformId:'tradovate'});const saved=await hooks.persist('ibkr',false);assert.equal(saved?.platformId,'tradovate');assert.equal(f.calls.set.length,0);
 const changed=await hooks.persist('ibkr',true);assert.equal(changed?.platformId,'ibkr');assert.deepEqual(f.calls.set[0],{version:1,accountId:'account',sessionId:'session',expectedRevision:1,platformId:'ibkr'});
 const fail=new ImportFlowHooks(f.controller,{...f.port,set:async()=>({ok:false,code:'stale-revision',currentRevision:9})});await assert.rejects(fail.persist('other',true),/not saved/);
});
test('transient navigation or changed explicit selection discards stale platform responses before writing',async()=>{
 const f=fixture(),pending=deferred<Awaited<ReturnType<ImportFlowHookPort['read']>>>(),hooks=new ImportFlowHooks(f.controller,{...f.port,read:()=>pending.promise});const result=hooks.persist('ibkr',true);const old=f.get();f.set({...old,accountId:'other'});f.set(old);pending.resolve({ok:true,value:f.getContext()});assert.equal(await result,null);assert.equal(f.calls.set.length,0);
 const g=fixture(),next=deferred<Awaited<ReturnType<ImportFlowHookPort['read']>>>();let current=true;const selection=new ImportFlowHooks(g.controller,{...g.port,read:()=>next.promise}).persist('ibkr',true,()=>current);current=false;next.resolve({ok:true,value:g.getContext()});assert.equal(await selection,null);assert.equal(g.calls.set.length,0);
});
test('offers run once per source and platform revision, never use stale responses, and failures leave manual matching available',async()=>{
 const f=fixture(),hooks=new ImportFlowHooks(f.controller,f.port);const [a,b]=await Promise.all([hooks.offer(f.getContext()),hooks.offer(f.getContext())]);assert.ok(a?.offer);assert.ok(b?.offer);assert.equal(f.calls.offer.length,1);await hooks.offer(f.getContext());assert.equal(f.calls.offer.length,1);
 await hooks.offer({...f.getContext(),platformRevision:2});assert.equal(f.calls.offer.length,2);
 const g=fixture(),pending=deferred<Awaited<ReturnType<ImportFlowHookPort['offer']>>>(),late=new ImportFlowHooks(g.controller,{...g.port,offer:()=>pending.promise});const response=late.offer(g.getContext());g.set({...g.get(),session:{...g.get().session!,artifactDigest:'different-source'}});pending.resolve({ok:true,value:g.offer});assert.equal(await response,null);
 const failed=new ImportFlowHooks(f.controller,{...f.port,offer:async()=>({ok:false,code:'account-inactive'})});const fallback=await failed.offer(f.getContext());assert.equal(fallback?.offer,null);assert.match(fallback?.notice??'',/still match/);
});
test('existing presets, edited drafts and archived recovery do not depend on shared platform offers',()=>{
 const f=fixture();assert.equal(shouldOfferSharedLayout(f.get(),f.getContext(),false),true);assert.equal(shouldOfferSharedLayout(f.get(),f.getContext(),true),false);
 assert.equal(shouldOfferSharedLayout({...f.get(),review:{report:{state:{draft:{entries:[{}]}}}}} as unknown as ImportUiState,f.getContext(),false),false);
 for(const patch of [{session:null,archivedSession:{jobId:'job'}},{session:{state:'job-linked'}},{progress:{state:'completed'}},{jobId:'job'}]){const state={...f.get(),...patch} as ImportUiState;assert.equal(needsPlatformContext(state),false);assert.equal(shouldOfferSharedLayout(state,f.getContext(),false),false);}
});
test('platform save must finish before CSV upload; revoked file/header/back or destination consent blocks continuation',async()=>{
 for(const reason of ['account','file','header','back'] as const){const f=fixture();f.set({...f.get(),session:{...f.get().session!,state:'awaiting-upload'}});let current=true;const pending=deferred<boolean>();const work=uploadSelectedFile(f.controller,{name:'original.csv'} as File,()=>current,()=>pending.promise);assert.equal(f.calls.file.length,0);assert.equal(f.calls.upload.length,0);if(reason==='account'){const old=f.get();f.set({...old,accountId:'other'});f.set(old);}else current=false;pending.resolve(true);await work;assert.deepEqual(f.calls.upload,[],reason);assert.deepEqual(f.calls.file,[],reason);}
 const f=fixture();f.set({...f.get(),session:{...f.get().session!,state:'awaiting-upload'}});const pending=deferred<boolean>();const work=uploadSelectedFile(f.controller,{name:'original.csv'} as File,()=>true,()=>pending.promise);assert.equal(f.calls.upload.length,0);pending.resolve(true);await work;assert.deepEqual(f.calls.upload,[['auto',true]]);
 const denied=fixture();await uploadSelectedFile(denied.controller,{name:'file.csv'} as File,()=>true,async()=>false);assert.deepEqual(denied.calls.upload,[]);
});
test('shared date and side adapters preserve ambiguous/local/offset meanings and use source offsets without assigning an IANA zone',()=>{
 assert.equal(readDates(['03/04/2026 09:31:00']).length,2);assert.ok(readDates(['03/04/2026 09:31:00']).every(candidate=>candidate.timezoneRequired));assert.equal(readDates(['2026-10-03T09:31:00Z'])[0]?.timezoneRequired,false);assert.equal(readDates(['2026-10-03T09:31:00-04:00'])[0]?.format,'yyyy-MM-ddTHH:mm:ssXXX');assert.equal(readDates(['2026-09-18 9:31:00 AM'])[0]?.format,'yyyy-MM-dd hh:mm:ss a');assert.deepEqual(readDates(['2026-10-03 09:31:00','']),[]);assert.deepEqual(readDates(['2026-02-30 09:31:00']),[]);
 for(const word of ['Long','Short','BTO','STC','__proto__'])assert.equal(recognizeSide(word),null);assert.equal(recognizeSide(' Bot '),'buy');
 const f=fixture();const edits=simpleMappingEdits({columns:f.f.source.headers.map((header,ordinal)=>({header,ordinal})),timestamp:0,symbol:1,action:2,quantity:3,price:4,fees:null,pnl:null,numbers:{decimalSeparator:'.',groupingSeparator:null},sides:[{word:'BUY',side:'buy'},{word:'SELL',side:'sell'}],quantitySign:'unsigned',dateFormat:'yyyy-MM-ddTHH:mm:ssXXX',timezone:null,currency:'USD',precision:{pricesAreExact:true,priceScale:2},existingTargets:[]});const time=edits.find(edit=>edit.kind==='set-time');assert.ok(time&&time.kind==='set-time');assert.deepEqual(time.value?.timezone,{kind:'from-source'});
});

test('saved matcher controls wait for the matching review and tolerate only expected later confirmation revisions',()=>{
 const f=fixture(),base=f.get(),session={...base.session!,draftRevision:4};const inspection={accountId:'account',sessionId:'session',draftRevision:4,artifactDigest:session.artifactDigest,structuralSchemaFingerprint:session.structuralSchemaFingerprint};
 const waiting={...base,session,inspection,review:null} as unknown as ImportUiState;assert.equal(matchReviewReady(waiting,f.getContext()),false);
 const review={session:{accountId:'account',sessionId:'session',draftRevision:4},report:{state:{draftRevision:4},review:{evaluation:{structuralSchemaFingerprint:session.structuralSchemaFingerprint}}}};const restored={...waiting,review} as unknown as ImportUiState;assert.equal(matchReviewReady(restored,f.getContext()),true);
 assert.equal(matchReviewReady({...restored,review:{...restored.review!,session:{...restored.review!.session,sessionId:'other'}}},f.getContext()),false);
 const confirmed={...restored,session:{...session,draftRevision:5},review:{...review,session:{...review.session,draftRevision:5},report:{...review.report,state:{draftRevision:5}}}} as unknown as ImportUiState;assert.equal(matchReviewReady(confirmed,f.getContext()),true,'same source remains mounted across confirmation revisions');
});

test('actual controller preset reload retains the ready matcher through cleared inspection/review and drops it on navigation',async()=>{
 const f=fixture();let session={version:1,accountId:'account',sessionId:'session',state:'reviewing',artifactDigest:f.f.source.artifactDigest,structuralSchemaFingerprint:f.layout.structuralSchemaFingerprint,draftRevision:1};
 const inspection=()=>({accountId:'account',sessionId:'session',artifactDigest:session.artifactDigest,structuralSchemaFingerprint:session.structuralSchemaFingerprint,draftRevision:session.draftRevision,columnPageCount:1,columns:[],sampleRows:[]});
 const report=()=>({state:{draftRevision:session.draftRevision,draft:f.f.draft},review:{evaluation:f.f.mapping,confirmations:f.f.confirmations}});
 const port={list:async()=>({ok:true,value:[session]}),get:async()=>({ok:true,value:session}),inspect:async()=>({ok:true,value:inspection()}),review:async()=>({ok:true,value:{version:1,session,report:report()}}),applyProviderPreset:async()=>{session={...session,draftRevision:2};return {ok:true,value:{session,report:report()}};}} as unknown as ImportClientPort;
 const controller=controllerFor(port,'session');await controller.initialize();assert.equal(controller.getSnapshot().error,null);let retained=retainMatchSnapshot(null,controller.getSnapshot(),f.getContext());assert.ok(retained);let cleared=0;
 const unsubscribe=controller.subscribe(()=>{const state=controller.getSnapshot();const next=retainMatchSnapshot(retained,state,f.getContext());if(!state.inspection||!state.review){cleared++;assert.ok(next,'same-source reload keeps the mounted matcher');}retained=next;});
 await controller.applyProviderPreset('ttp/desktop-executions');unsubscribe();assert.equal(controller.getSnapshot().error,null);assert.ok(cleared>=2);assert.ok(retained);assert.equal(retained.state.session?.draftRevision,2);
 const old=controller.getSnapshot();assert.equal(retainMatchSnapshot(retained,{...old,accountId:'other'},f.getContext()),null);assert.equal(retainMatchSnapshot(retained,{...old,session:{...old.session!,artifactDigest:'another-file'},review:null},f.getContext()),null);
});
