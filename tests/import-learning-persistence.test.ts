import assert from 'node:assert/strict';
import {test} from 'node:test';
import {importLearningHarness,loadLearningAction} from './helpers/import-learning-harness.ts';
import {sharedLayoutFixture} from './helpers/shared-layout-fixture.ts';
import {evaluateImportMappingDraft} from '../lib/trading/import/mapping-workflow.ts';
import type {ImportMappingDraft} from '../lib/trading/import/mapping-draft.ts';
import {ok,P5_NOW,withFinancialWrites} from './helpers/import-phase-5.ts';
import {shardRetainedImportSource} from '../lib/trading/import/retained-source.ts';
type Harness=ReturnType<typeof importLearningHarness>;
function learning(h:Harness){return h.load('@/lib/firestore/import-learning') as typeof import('../lib/firestore/import-learning.ts');}
let nonce=100;
async function prepared(h:Harness,uid:string,{platform='other',learn=true,symbol='ZZPRIV',edit,beforePreview}:{platform?:'other'|'ibkr';learn?:boolean;symbol?:string;edit?:(draft:ImportMappingDraft)=>void;beforePreview?:(request:{accountId:string;sessionId:string})=>Promise<void>}={}) {
 h.seed(uid);const session=ok(await h.sessions.beginImportSession(uid,{accountId:'account',requestId:`00000000-0000-4000-8000-${String(nonce++).padStart(12,'0')}`}));const request={accountId:'account',sessionId:session.sessionId},path=`users/${uid}/importSessions/${session.sessionId}`;
 if(learn)ok(await h.platform.setImportPlatform(uid,{version:1,...request,platformId:platform,expectedRevision:0}));
 const f=sharedLayoutFixture(symbol);assert.equal(f.mapping.readiness,'executable-mapping',JSON.stringify(f.mapping));
 ok(await h.sessions.acceptImportSessionSource(uid,request,ok(shardRetainedImportSource(f.source))));await beforePreview?.(request);edit?.(f.draft);const pending=ok(evaluateImportMappingDraft({version:1,source:f.source,draft:f.draft,confirmations:[]}));const confirmations=pending.confirmationRequests.map(r=>({...r,confirmedAt:P5_NOW}));h.put(path+'/state/draft',{...h.store.get(path+'/state/draft')!,draft:f.draft,confirmations});
 const preview=ok(await h.sessions.buildImportSessionPreview(uid,{version:1,...request,expectedRevision:1}));assert.equal(preview.version,2);if(preview.receipt.version!==2)throw Error('v2');
 const approve={version:1,...request,expectedRevision:1,previewDigest:preview.previewDigest,acknowledgeSourceCharacteristics:true,financialAcknowledgment:{version:1,financialSummaryDigest:preview.receipt.financialSummaryDigest,confirmed:true}};
 return {uid,...f,request,path,preview,approve};
}
function tally(h:Harness){return [...h.store].find(([path])=>/^importLearningCohorts\/[^/]+$/.test(path))?.[1];}
test('only real approved preview creates vote; distinct users promote; same trader and retries do not add votes',async()=>withFinancialWrites(async()=>{
 const h=importLearningHarness(),first=await prepared(h,'owner');assert.equal(tally(h),undefined,'upload and preview are not votes');
 assert.equal((await h.sessions.approveImportSessionPreview('owner',{...first.approve,previewDigest:'a'.repeat(64)})).ok,false);assert.equal(tally(h),undefined);
 const imported=ok(await h.sessions.approveImportSessionPreview('owner',first.approve));assert.equal(imported.state,'job-linked');assert.equal(tally(h)?.voters,1);
 ok(await h.sessions.approveImportSessionPreview('owner',first.approve));assert.equal(tally(h)?.voters,1);
 const again=await prepared(h,'owner',{symbol:'ZZDIFF'});ok(await h.sessions.approveImportSessionPreview('owner',again.approve));assert.equal(tally(h)?.voters,1);
 for(let i=2;i<=3;i++){const f=await prepared(h,'trader'+i);ok(await h.sessions.approveImportSessionPreview(f.uid,f.approve));}
 assert.equal(tally(h)?.status,'suggested');assert.equal(tally(h)?.voters,3);
 const offered=await prepared(h,'offered');const offer=ok(await learning(h).offerSharedImportLayout(offered.uid,{version:1,...offered.request,platformRevision:1}));assert.equal(offer?.status,'suggested');assert.equal(offer?.columnSuggestionsOnly,true);assert.equal(tally(h)?.offered,1);
 ok(await learning(h).offerSharedImportLayout(offered.uid,{version:1,...offered.request,platformRevision:1}));assert.equal(tally(h)?.offered,1,'same trader offered twice');
 for(let i=4;i<=10;i++){const f=await prepared(h,'trader'+i);ok(await h.sessions.approveImportSessionPreview(f.uid,f.approve));}
 assert.equal(tally(h)?.status,'official');assert.equal(tally(h)?.voters,10);
 const cross=await prepared(h,'cross',{platform:'ibkr'});assert.equal(ok(await learning(h).offerSharedImportLayout(cross.uid,{version:1,...cross.request,platformRevision:1})),null);
 const response=JSON.stringify(offer);for(const bad of ['marker','seed','owner','account','ZZPRIV','PRIVATE_FILENAME','America/New_York'])assert.ok(!response.includes(bad),bad);
 const shared=[...h.store].filter(([path])=>path.startsWith('importLearning'));for(const [path,record] of shared){const value=JSON.stringify(record);for(const bad of ['owner','trader','offered','accountId','sessionId','ZZPRIV','PRIVATE_FILENAME','2026-10-01','America/New_York']){if(bad==='offered')continue;assert.ok(!value.includes(bad),`${path}: ${bad}`);}}
 const logs=shared.filter(([path])=>path.startsWith('importLearningTransitions/'));assert.ok(logs.length>=2);assert.ok(logs.every(([,record])=>Object.keys(record).every(key=>['version','from','to','voters','offered','corrected','maxColumnCorrections'].includes(key))));
}));
test('offer receipts enforce platform revision, ownership, active account and no client vote assertion',async()=>withFinancialWrites(async()=>{
 const h=importLearningHarness();for(let i=0;i<3;i++){const f=await prepared(h,'person'+i);ok(await h.sessions.approveImportSessionPreview(f.uid,f.approve));}
 const f=await prepared(h,'reader');let writes=h.writes.length;
 assert.equal((await learning(h).offerSharedImportLayout(f.uid,{version:1,...f.request,platformRevision:1,approved:true})).ok,false);assert.equal(h.writes.length,writes);
 assert.equal((await learning(h).offerSharedImportLayout('person0',{version:1,...f.request,platformRevision:1})).ok,false);assert.equal(h.writes.length,writes);
 ok(await h.platform.setImportPlatform(f.uid,{version:1,...f.request,expectedRevision:1,platformId:'ibkr'}));writes=h.writes.length;assert.equal((await learning(h).offerSharedImportLayout(f.uid,{version:1,...f.request,platformRevision:1})).ok,false);assert.equal(h.writes.length,writes);
}));
test('learning failure cannot roll back or fail an approved import, and retry does not invent a vote',async()=>withFinancialWrites(async()=>{
 const h=importLearningHarness(),f=await prepared(h,'owner');h.failure(paths=>{if(paths.some(path=>path.startsWith('importLearningCohorts/')))throw Error('simulated shared storage outage');});
 const original=console.info;const logs:unknown[][]=[];console.info=(...args:unknown[])=>{logs.push(args);};try{
  const sessions=h.load('@/lib/firestore/import-sessions') as typeof import('../lib/firestore/import-sessions.ts');const result=await sessions.approveImportSessionPreview('owner',f.approve);assert.equal(result.ok,true,JSON.stringify({result,state:h.store.get(f.path)!.state,logs}));const approved=ok(result);assert.equal(approved.state,'job-linked');assert.equal(h.store.get(f.path)!.state,'job-linked');assert.equal(tally(h),undefined);assert.deepEqual(logs,[['import-learning-skipped',{version:1,count:1}]]);
  h.failure(null);ok(await h.sessions.approveImportSessionPreview('owner',f.approve));assert.equal(tally(h),undefined,'retry without authoritative replay does not fabricate contribution');
  const next=await prepared(h,'next');h.failure(paths=>{if(paths.some(path=>path.startsWith('importLearningCohorts/')))throw Error('shared storage outage');});console.info=()=>{throw Error('logger unavailable');};assert.equal(ok(await sessions.approveImportSessionPreview('next',next.approve)).state,'job-linked');assert.equal(tally(h),undefined);
 }finally{console.info=original;}
}));
test('legacy sessions without platform remain fully importable without creating learning state',async()=>withFinancialWrites(async()=>{
 const h=importLearningHarness(),f=await prepared(h,'owner',{learn:false});ok(await h.sessions.approveImportSessionPreview('owner',f.approve));assert.equal(tally(h),undefined);
}));
test('new exposure action pays before writes and unauthenticated clients cannot reach repository',async()=>{
 let calls=0;const dependencies={'@/lib/auth/session':{getSessionUser:async()=>({uid:'owner'})},'@/lib/billing/access':{requirePaidAccess:async()=>{throw Error('unpaid');}},'@/lib/firestore/import-learning':{offerSharedImportLayout:async()=>{calls++;}}};
 const action=loadLearningAction('app/app/trades/import/learning-actions.ts',dependencies);await assert.rejects(action.offerSharedImportLayoutAction!({}),/unpaid/);assert.equal(calls,0);
 const anonymous=loadLearningAction('app/app/trades/import/learning-actions.ts',{...dependencies,'@/lib/auth/session':{getSessionUser:async()=>null}});assert.deepEqual(await anonymous.offerSharedImportLayoutAction!({}),{ok:false,code:'unauthenticated'});assert.equal(calls,0);
});

test('real offered receipts count approved corrections once per person and union additional columns',async()=>withFinancialWrites(async()=>{
 const h=importLearningHarness();for(let i=0;i<3;i++){const f=await prepared(h,'initial'+i);ok(await h.sessions.approveImportSessionPreview(f.uid,f.approve));}
 for(let i=0;i<9;i++){const f=await prepared(h,'exposed'+i);ok(await learning(h).offerSharedImportLayout(f.uid,{version:1,...f.request,platformRevision:1}));}
 const serve=async(request:{accountId:string;sessionId:string})=>{assert.ok(ok(await learning(h).offerSharedImportLayout('corrector',{version:1,...request,platformRevision:1})));};
 const first=await prepared(h,'corrector',{beforePreview:serve,edit:d=>{d.entries=d.entries.map(e=>e.target==='price'?{...e,input:{kind:'column',ordinal:7,header:'Execution price'}}:e);d.ignoredColumns=[4,8];}});
 const second=await prepared(h,'corrector',{beforePreview:serve,edit:d=>{d.entries=d.entries.map(e=>e.target==='quantity'?{...e,input:{kind:'column',ordinal:8,header:'Size'}}:e);d.ignoredColumns=[3,7];}});
 assert.equal(tally(h)?.offered,10);
 ok(await h.sessions.approveImportSessionPreview('corrector',first.approve));assert.equal(tally(h)?.corrected,1);assert.equal((tally(h)?.columnCorrections as number[])[4],1);assert.equal((tally(h)?.columnCorrections as number[])[7],1);
 ok(await h.sessions.approveImportSessionPreview('corrector',second.approve));assert.equal(tally(h)?.corrected,1,'person numerator counted once');for(const column of [3,4,7,8])assert.equal((tally(h)?.columnCorrections as number[])[column],1,'all later changed columns counted once');assert.equal(tally(h)?.voters,4,'corrected layout replaces earlier vote');
 ok(await h.sessions.approveImportSessionPreview('corrector',second.approve));assert.equal(tally(h)?.corrected,1);
}));
test('actual duplicate-only imports create no learning vote and remain protected by preview approval',async()=>withFinancialWrites(async()=>{
 const h=importLearningHarness(),first=await prepared(h,'owner',{learn:false});const linked=ok(await h.sessions.approveImportSessionPreview('owner',first.approve));assert.equal((await h.jobs.resumeImportJob('owner','account',linked.jobId)).state,'completed');assert.equal((await h.trades.listTrades('owner',{accountId:'account'})).length,1);
 const source=sharedLayoutFixture('ZZPRIV'),begun=ok(await h.sessions.beginImportSession('owner',{accountId:'account',requestId:'00000000-0000-4000-8000-000000999999'})),request={accountId:'account',sessionId:begun.sessionId},path=`users/owner/importSessions/${begun.sessionId}`;ok(await h.platform.setImportPlatform('owner',{version:1,...request,platformId:'other',expectedRevision:0}));ok(await h.sessions.acceptImportSessionSource('owner',request,ok(shardRetainedImportSource(source.source))));h.put(path+'/state/draft',{...h.store.get(path+'/state/draft')!,draft:source.draft,confirmations:source.confirmations});const duplicate=await h.sessions.buildImportSessionPreview('owner',{version:1,...request,expectedRevision:1});const built=ok(duplicate);assert.equal(built.receipt.importEligibility,'no-work');assert.equal(built.receipt.duplicateCheckStatus,'checked');assert.equal((await h.sessions.approveImportSessionPreview('owner',{...first.approve,...request,previewDigest:built.previewDigest,...(built.receipt.version===2?{financialAcknowledgment:{version:1,financialSummaryDigest:built.receipt.financialSummaryDigest,confirmed:true}}:{})})).ok,false,'duplicate-only approval cannot create work');assert.equal(tally(h),undefined);assert.equal((await h.trades.listTrades('owner',{accountId:'account'})).length,1);
}));
test('post-approval proof drift skips optional learning while preserving committed import',async()=>withFinancialWrites(async()=>{
 const h=importLearningHarness(),f=await prepared(h,'owner');h.afterCommit(paths=>{assert.ok(paths.some(path=>path===f.path+'/handoff/record'));h.put(f.path,{...h.store.get(f.path)!,platformRevision:99});});
 const linked=ok(await h.sessions.approveImportSessionPreview('owner',f.approve));assert.equal(linked.state,'job-linked');assert.equal(tally(h),undefined);
}));
test('unknown execution costs stay unknown and importable without learning financial assumptions',async()=>withFinancialWrites(async()=>{
 const h=importLearningHarness(),f=await prepared(h,'owner',{edit:d=>{d.entries=d.entries.filter(e=>e.target!=='financial.totalExecutionCost');d.financialSemantics=[];d.ignoredColumns=[6,7,8];}});
 assert.equal(f.preview.receipt.financialCompleteness,'incomplete');const linked=ok(await h.sessions.approveImportSessionPreview('owner',f.approve));assert.equal(linked.state,'job-linked');assert.equal(tally(h),undefined);
}));
