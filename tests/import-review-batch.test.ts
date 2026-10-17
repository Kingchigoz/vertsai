import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {runInThisContext} from 'node:vm';
import ts from 'typescript';
import {importLearningHarness,loadLearningAction} from './helpers/import-learning-harness.ts';
import {slice10Fixture} from './helpers/import-phase-3-slice-10.ts';
import {captureReviewedDetails,confirmReviewedDetails} from '../components/app/import-flow/review-actions.ts';
import {controllerFor} from './helpers/import-phase-3-slice-12.ts';
import {applyImportMappingReviewCommand,reviewImportMappingReviewState} from '../lib/trading/import/mapping-review-state.ts';
import {shardRetainedImportSource} from '../lib/trading/import/retained-source.ts';
import {decodeImportReviewBatchRequest,pendingBatchReviewRequests,type ImportReviewEditBatch,type ImportReviewConfirmationBatch} from '../lib/trading/import/review-batch.ts';
import type {ImportMappingDraftEdit} from '../lib/trading/import/mapping-workflow.ts';
import type {ImportClientPort} from '../components/app/import/import-client-port.ts';
function ok<T>(result:{ok:true;value:T}|{ok:false;code:string}):T{if(!result.ok)assert.fail(JSON.stringify(result));return result.value;}
async function fixture(){
 const h=importLearningHarness();h.seed();const f=slice10Fixture();const session=ok(await h.sessions.beginImportSession('owner',{accountId:'account',requestId:'00000000-0000-4000-8000-000000000091'})),reference={accountId:'account',sessionId:session.sessionId},path=`users/owner/importSessions/${session.sessionId}`;
 const accepted=ok(await h.sessions.acceptImportSessionSource('owner',reference,ok(shardRetainedImportSource(f.source))));
 const repo=h.load('@/lib/firestore/import-review-batch') as typeof import('../lib/firestore/import-review-batch.ts');
 const facade=h.load('@/lib/server/import-review-batch') as typeof import('../lib/server/import-review-batch.ts');
 const edits:ImportMappingDraftEdit[]=[...f.draft.entries.map(entry=>({version:1 as const,kind:'set-entry' as const,entry})),{version:1,kind:'set-action',value:f.draft.action},{version:1,kind:'set-time',value:f.draft.time},{version:1,kind:'set-currency',value:f.draft.currency},{version:1,kind:'set-fee-semantics',value:f.draft.feeSemantics},{version:1,kind:'set-financial-semantics',value:f.draft.financialSemantics},{version:1,kind:'set-workflow-context',value:f.draft.workflowContext}];
 const request:ImportReviewEditBatch={version:1,kind:'edits',...reference,expectedRevision:1,artifactDigest:f.source.artifactDigest,structuralSchemaFingerprint:accepted.source!.fingerprint.structural,edits};
 return {h,f,repo,facade,reference,path,request,edits};
}
function confirmationRequest(f:Awaited<ReturnType<typeof fixture>>,current:ReturnType<typeof ok<import('../lib/trading/import/session-review-contract.ts').ImportSessionReviewMutation>>):ImportReviewConfirmationBatch{return {version:1,kind:'confirmations',...f.reference,expectedRevision:current.session.draftRevision,artifactDigest:f.request.artifactDigest,structuralSchemaFingerprint:f.request.structuralSchemaFingerprint,draft:current.report.state.draft,requests:pendingBatchReviewRequests(current.report)};}

test('one transaction matches sequential changed-command revisions and persists only final draft/session',async()=>{
 const f=await fixture(),initial=f.h.store.get(f.path+'/state/draft')!;let report=ok(reviewImportMappingReviewState({version:1,source:f.f.source,state:{version:1,draftRevision:1,structuralSchemaFingerprint:f.request.structuralSchemaFingerprint,draft:initial.draft,confirmations:[]}}));
 for(const edit of f.edits)report=ok(applyImportMappingReviewCommand({version:1,source:f.f.source,state:report.state},{version:1,kind:'edit',expectedRevision:report.state.draftRevision,edit},null)).report;
 const writes=f.h.writes.length,result=ok(await f.repo.applyImportSessionReviewBatch('owner',f.request,'edits'));assert.deepEqual(result.report,report);assert.equal(f.h.writes.length-writes,2);assert.equal(result.session.draftRevision,report.state.draftRevision);assert.deepEqual(f.h.store.get(f.path+'/state/draft')!.draft,report.state.draft);
 const noops={...f.request,expectedRevision:result.session.draftRevision,edits:[f.edits[0]!,f.edits[0]!]};const before=f.h.writes.length,unchanged=ok(await f.repo.applyImportSessionReviewBatch('owner',noops,'edits'));assert.equal(unchanged.changed,false);assert.equal(unchanged.session.draftRevision,result.session.draftRevision);assert.equal(f.h.writes.length,before);
});
test('a decoded but invalid middle or final operation rolls back the entire batch',async()=>{
 for(const end of [false,true]){const f=await fixture(),bad:ImportMappingDraftEdit={version:1,kind:'set-money-denominations',value:[{target:'financial.commission',column:{ordinal:6,header:'Commission'}}]},first=f.edits[0]!,last:ImportMappingDraftEdit={version:1,kind:'set-action',value:f.f.draft.action};const request={...f.request,edits:end?[first,last,bad]:[first,bad,last]};assert.equal(decodeImportReviewBatchRequest(request,'edits').ok,true);const snapshot=structuredClone([...f.h.store]),writes=f.h.writes.length;assert.equal((await f.repo.applyImportSessionReviewBatch('owner',request,'edits')).ok,false);assert.equal(f.h.writes.length,writes);assert.deepEqual([...f.h.store],snapshot);}
});
test('confirmation batch binds every shown meaning and rejects omission, duplicate, drift or retry without writes',async()=>{
 const f=await fixture(),configured=ok(await f.repo.applyImportSessionReviewBatch('owner',f.request,'edits')),request=confirmationRequest(f,configured);assert.ok(request.requests.length>1);
 for(const change of [(r:ImportReviewConfirmationBatch)=>{r.requests=r.requests.slice(1);},(r:ImportReviewConfirmationBatch)=>{r.requests=[...r.requests,r.requests[0]!];},(r:ImportReviewConfirmationBatch)=>{r.requests=r.requests.map((q,i)=>i? q:{...q,acceptedValue:'another meaning'});},(r:ImportReviewConfirmationBatch)=>{r.requests=r.requests.map((q,i)=>i?q:{...q,mappingDigest:'0'.repeat(64)});},(r:ImportReviewConfirmationBatch)=>{r.requests=r.requests.map((q,i)=>i?q:{...q,schemaFingerprint:'0'.repeat(64)});},(r:ImportReviewConfirmationBatch)=>{r.draft={...r.draft,currency:{source:'file',value:'CAD',allowMixed:false}};}]){const bad=structuredClone(request);change(bad);const before=f.h.writes.length;assert.equal((await f.repo.applyImportSessionReviewBatch('owner',bad,'confirmations')).ok,false);assert.equal(f.h.writes.length,before);}
 const before=f.h.writes.length,confirmed=ok(await f.repo.applyImportSessionReviewBatch('owner',request,'confirmations'));assert.equal(f.h.writes.length-before,2);assert.equal(confirmed.session.draftRevision,request.expectedRevision+request.requests.length);assert.equal(confirmed.report.review.evaluation.readiness,'executable-mapping');assert.equal(pendingBatchReviewRequests(confirmed.report).length,0);assert.deepEqual(confirmed.report.state.draft,request.draft);
 const writes=f.h.writes.length;assert.equal((await f.repo.applyImportSessionReviewBatch('owner',request,'confirmations')).ok,false);assert.equal(f.h.writes.length,writes,'lost-response retry never reaccepts at a fresh revision');
});
test('ownership, active account, source and initial revision failures leave stored review untouched',async()=>{
 const f=await fixture();for(const bad of [{...f.request,expectedRevision:2},{...f.request,artifactDigest:'0'.repeat(64)},{...f.request,structuralSchemaFingerprint:'0'.repeat(64)},{...f.request,accountId:'foreign'}]){const writes=f.h.writes.length;assert.equal((await f.repo.applyImportSessionReviewBatch('owner',bad,'edits')).ok,false);assert.equal(f.h.writes.length,writes);}
 const writes=f.h.writes.length;f.h.seed('other');assert.equal((await f.repo.applyImportSessionReviewBatch('other',f.request,'edits')).ok,false);assert.equal(f.h.writes.length,writes);
 const account=f.h.store.get('users/owner/accounts/account')!;f.h.put('users/owner/accounts/account',{...account,status:'archived'});const before=f.h.writes.length;const inactive=await f.repo.applyImportSessionReviewBatch('owner',f.request,'edits');assert.equal(inactive.ok,false);if(!inactive.ok)assert.equal(inactive.code,'account-inactive');assert.equal(f.h.writes.length,before);
});
test('strict request decoding bounds counts/bytes and refuses mixed kinds, prototypes or malformed entries',async()=>{
 const f=await fixture();for(const bad of [{...f.request,edits:[]},{...f.request,edits:Array(65).fill(f.edits[0])},{...f.request,edits:[{version:1,kind:'set-entry'}]},{...f.request,commands:[]},{...f.request,edits:[{version:1,kind:'confirmation'}]},Object.assign(Object.create({unexpected:true}),f.request),{...f.request,edits:[{version:1,kind:'set-time',value:{format:'x'.repeat(600_001),timezone:null,dstFold:'require-per-value'}}]}])assert.equal(decodeImportReviewBatchRequest(bad,'edits').ok,false);
 assert.equal(decodeImportReviewBatchRequest(f.request,'confirmations').ok,false);
 const configured=ok(await f.repo.applyImportSessionReviewBatch('owner',f.request,'edits')),request=confirmationRequest(f,configured);assert.equal(decodeImportReviewBatchRequest({...request,requests:Array(257).fill(request.requests[0])},'confirmations').ok,false);
});
test('both action endpoints require authentication and paid access before any mutation',async()=>{
 let calls=0;const deps={'@/lib/auth/session':{getSessionUser:async()=>({uid:'owner'})},'@/lib/billing/access':{requirePaidAccess:async()=>{throw Error('unpaid');}},'@/lib/server/import-review-batch':{applyImportSessionReviewBatchForUser:async()=>{calls++;}}};const actions=loadLearningAction('app/app/trades/import/batch-actions.ts',deps);for(const name of ['applyImportDraftBatchAction','confirmImportDetailsBatchAction'])await assert.rejects(actions[name]!({}),/unpaid/);assert.equal(calls,0);
 const anon=loadLearningAction('app/app/trades/import/batch-actions.ts',{...deps,'@/lib/auth/session':{getSessionUser:async()=>null}});for(const name of ['applyImportDraftBatchAction','confirmImportDetailsBatchAction'])assert.deepEqual(await anon[name]!({}),{ok:false,code:'unauthenticated'});assert.equal(calls,0);
});
test('production port and actual controller use one draft request and one confirmation request for all answers',async t=>{
 const f=await fixture(),workflow=f.h.load('@/lib/server/import-workflow') as typeof import('../lib/server/import-workflow.ts'),inspection=f.h.load('@/lib/server/import-inspection') as typeof import('../lib/server/import-inspection.ts');let paid=0;const http:string[]=[];
 const actions=loadLearningAction('app/app/trades/import/batch-actions.ts',{'@/lib/auth/session':{getSessionUser:async()=>({uid:'owner'})},'@/lib/billing/access':{requirePaidAccess:async()=>{paid++;}},'@/lib/server/import-review-batch':f.facade});
 const exported:Record<string,unknown>={};const code=ts.transpileModule(readFileSync('components/app/import/import-client-port.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 runInThisContext(`(function(exports,require){${code}\n})`)(exported,(name:string)=>name==='@/app/app/trades/import/batch-actions'?{applyImportDraftBatchAction:async(input:unknown)=>{http.push('draft');return actions.applyImportDraftBatchAction!(input);},confirmImportDetailsBatchAction:async(input:unknown)=>{http.push('confirm');return actions.confirmImportDetailsBatchAction!(input);}}:{});
 const port=(exported.createProductionImportPort as ()=>ImportClientPort)();let singles=0;
 Object.assign(port,{list:async(accountId:string)=>{const result=await workflow.getImportSessionForUser('owner',{accountId,sessionId:f.reference.sessionId});return result.ok?{ok:true,value:[result.value]}:result;},get:(accountId:string,sessionId:string)=>workflow.getImportSessionForUser('owner',{accountId,sessionId}),review:(accountId:string,sessionId:string)=>workflow.getImportSessionReviewForUser('owner',{accountId,sessionId}),inspect:inspection.getImportSessionInspectionForUser.bind(null,'owner'),edit:async()=>{singles++;throw Error('single endpoint must not be called');}});
 const controller=controllerFor(port,f.reference.sessionId);await controller.initialize();assert.equal(controller.getSnapshot().error,null);await controller.editBatch(f.edits);assert.equal(controller.getSnapshot().error,null);const shown=pendingBatchReviewRequests(controller.getSnapshot().review!.report);await controller.confirmBatch(shown);assert.equal(controller.getSnapshot().error,null);assert.equal(controller.getSnapshot().review!.report.review.evaluation.readiness,'executable-mapping');assert.deepEqual(http,['draft','confirm']);assert.equal(paid,2);assert.equal(singles,0);assert.ok(f.edits.length>16&&shown.length>1);t.diagnostic(JSON.stringify({draftEdits:f.edits.length,shownConfirmations:shown.length,draftActionCalls:http.filter(k=>k==='draft').length,confirmationActionCalls:http.filter(k=>k==='confirm').length,singleActionCalls:singles}));
 const body=JSON.stringify(ok(await f.facade.applyImportSessionReviewBatchForUser('owner',{...f.request,expectedRevision:controller.getSnapshot().session!.draftRevision,edits:[f.edits[0]!] },'edits')));assert.ok(!body.includes('ownerUid'));assert.ok(!body.includes('contentBase64'));
});


test('an optimistic concurrent writer makes the whole stale batch fail without a partial retry',async()=>{
 const f=await fixture(),before=f.h.writes.length;let winner=false;
 f.h.beforeCommit(async()=>{ok(await f.repo.applyImportSessionReviewBatch('owner',{...f.request,edits:[{version:1,kind:'set-currency',value:{source:'file',value:'CAD',allowMixed:false}}]},'edits'));winner=true;});
 const result=await f.repo.applyImportSessionReviewBatch('owner',f.request,'edits');assert.equal(winner,true);assert.equal(result.ok,false);if(!result.ok)assert.equal(result.code,'stale-revision');assert.equal(f.h.writes.length-before,2);assert.deepEqual((f.h.store.get(f.path+'/state/draft')!.draft as {entries:unknown[]}).entries,[]);
});
test('local cancellation, account navigation or a lost batch response never builds a preview or retries automatically',async()=>{
 for(const reason of ['local','account','lost'] as const){
  const f=await fixture(),configured=ok(await f.facade.applyImportSessionReviewBatchForUser('owner',f.request,'edits')),inspection=f.h.load('@/lib/server/import-inspection') as typeof import('../lib/server/import-inspection.ts');let release!:()=>void,started!:()=>void;const wait=new Promise<void>(done=>{release=done;}),committed=new Promise<void>(done=>{started=done;});let requests=0,previews=0,current=true;
  const port={list:async()=>({ok:true,value:[configured.session]}),get:async()=>({ok:true,value:configured.session}),review:async()=>({ok:true,value:{version:1,session:configured.session,report:configured.report}}),inspect:inspection.getImportSessionInspectionForUser.bind(null,'owner'),confirmBatch:async(input:ImportReviewConfirmationBatch)=>{requests++;const reply=await f.facade.applyImportSessionReviewBatchForUser('owner',input,'confirmations');started();await wait;if(reason==='lost')throw Error('response lost after commit');return reply;},buildPreview:async()=>{previews++;assert.fail('stale consent cannot build preview');}} as unknown as ImportClientPort;
  const controller=controllerFor(port,f.reference.sessionId);await controller.initialize();assert.equal(controller.getSnapshot().error,null);const shown=captureReviewedDetails(controller.getSnapshot())!;const pending=confirmReviewedDetails(controller,shown,()=>current);await committed;
  if(reason==='local')current=false;else if(reason==='account')await controller.select({mode:'generic',accountId:'other',sessionId:''});release();await assert.rejects(pending,/details changed/);
  assert.equal(requests,1);assert.equal(previews,0);assert.equal((f.h.store.get(f.path+'/state/draft')!.confirmations as unknown[]).length,shown.requests.length,'atomic server commit is retained even when consent is cancelled during its response');
 }
});
