import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {importLearningHarness} from './helpers/import-learning-harness.ts';
import {sharedLayoutFixture} from './helpers/shared-layout-fixture.ts';
import {ok} from './helpers/import-phase-5.ts';
import {shardRetainedImportSource} from '../lib/trading/import/retained-source.ts';
import {projectSharedImportLayout,sharedImportCohortId,sharedImportVariantId,type SharedImportLayout} from '../lib/trading/import/shared-layout.ts';
import type {ImportSessionRecord} from '../lib/trading/import/workflow-contract.ts';

type Harness=ReturnType<typeof importLearningHarness>;
const learning=(h:Harness)=>h.load('@/lib/firestore/import-learning') as typeof import('../lib/firestore/import-learning.ts');
const fixture=()=>{const f=sharedLayoutFixture();const layout=projectSharedImportLayout('other',f.source,f.draft);assert.ok(layout);return {...f,layout};};
let nonce=1;
async function session(h:Harness,uid:string){
  h.seed(uid);
  const begun=ok(await h.sessions.beginImportSession(uid,{accountId:'account',requestId:`00000000-0000-4000-8000-${String(nonce++).padStart(12,'0')}`}));
  const request={accountId:'account',sessionId:begun.sessionId};
  ok(await h.platform.setImportPlatform(uid,{version:1,...request,platformId:'other',expectedRevision:0}));
  ok(await h.sessions.acceptImportSessionSource(uid,request,ok(shardRetainedImportSource(fixture().source))));
  const record=h.store.get(`users/${uid}/importSessions/${begun.sessionId}`) as unknown as ImportSessionRecord;
  return {request,record};
}
async function vote(h:Harness,uid:string,record:ImportSessionRecord,layout:SharedImportLayout){
  await h.readTransaction(async tx=>{for(const write of await learning(h).prepareApprovedLayoutLearningWrites(tx,uid,record,layout))tx.set(write.ref,write.data);});
}
const snapshot=(h:Harness)=>structuredClone([...h.store]);

test('actual shared writes contain only aggregate/layout fields, without trader identifiers or timestamp fields',async()=>{
  const h=importLearningHarness(),{layout}=fixture(),uid='privacy-trader-unique';
  const first=await session(h,uid);
  await vote(h,uid,first.record,layout);
  for(let i=0;i<2;i++)await vote(h,`independent-${i}`,first.record,layout);
  assert.ok(ok(await learning(h).offerSharedImportLayout(uid,{version:1,...first.request,platformRevision:1})));
  for(let i=2;i<9;i++)await vote(h,`independent-${i}`,first.record,layout);
  const shared=[...h.store].filter(([path])=>path.startsWith('importLearning'));
  assert.equal(shared.filter(([path])=>path.startsWith('importLearningCohorts/')).length,1);
  assert.ok(shared.filter(([path])=>path.startsWith('importLearningTransitions/')).length>=2);
  const totalsKeys=['version','saturated','cohortId','revision','epoch','status','variants','offeredVariantId','voters','offered','corrected','columnCorrections'];
  const transitionKeys=['version','from','to','voters','offered','corrected','maxColumnCorrections'];
  const uids=[uid,...Array.from({length:9},(_,i)=>`independent-${i}`)];
  const forbidden=uids.flatMap(value=>[value,...['hex','base64','base64url'].map(encoding=>createHash('sha256').update(value).digest(encoding as 'hex'|'base64'|'base64url'))]);
  function inspect(value:unknown){
    if(!value||typeof value!=='object')return;
    for(const [key,child] of Object.entries(value)){
      assert.doesNotMatch(key,/uid|marker|seed|timestamp|createdAt|updatedAt|lastVoteAt|lastExposureAt|orderedAt|sequence|sortKey/i);
      inspect(child);
    }
  }
  for(const [path,data] of shared){
    assert.equal(path.split('/').length,2,'no shared subcollections');
    assert.deepEqual(Object.keys(data).sort(),(path.startsWith('importLearningCohorts/')?totalsKeys:transitionKeys).sort());
    const serialized=JSON.stringify({path,data});
    for(const value of forbidden)assert.ok(!serialized.includes(value),`${path}: trader identifier`);
    inspect(data);
  }
  assert.ok(![...h.store.keys()].some(path=>path.endsWith('/seed')));
  const cohortId=sharedImportCohortId(layout);
  assert.deepEqual(h.store.get(`users/${uid}/importLearningPrivate/votes/cohorts/${cohortId}`),{version:1,variantId:sharedImportVariantId(layout)});
  assert.deepEqual(h.store.get(`users/${uid}/importLearningPrivate/exposures/cohorts/${cohortId}-1`),{version:1,corrected:false,columns:[]});
});

test('injected vote commit failure leaves aggregate, private vote and transition entirely unchanged',async()=>{
  const h=importLearningHarness(),{layout}=fixture(),f=await session(h,'atomic-voter');
  for(let i=0;i<2;i++)await vote(h,`previous-${i}`,f.record,layout);
  const before=snapshot(h),writes=h.writes.length;
  let attempts=0;
  h.failure(paths=>{
    attempts++;
    assert.ok(paths.includes(`importLearningCohorts/${sharedImportCohortId(layout)}`));
    assert.ok(paths.some(path=>path.startsWith('users/atomic-voter/importLearningPrivate/')));
    assert.ok(paths.some(path=>path.startsWith('importLearningTransitions/')));
    throw Error('injected vote commit failure');
  });
  await assert.rejects(vote(h,'atomic-voter',f.record,layout),/injected vote commit failure/);
  assert.equal(attempts,1);
  assert.deepEqual(snapshot(h),before);
  assert.equal(h.writes.length,writes);
  h.failure(null);
  await vote(h,'atomic-voter',f.record,layout);
  const count=h.writes.length;
  await vote(h,'atomic-voter',f.record,layout);
  assert.equal(h.writes.length,count,'retry keeps distinct-trader counts');
});

test('injected exposure commit failure leaves aggregate, private exposure and offer receipt unchanged',async()=>{
  const h=importLearningHarness(),{layout}=fixture(),f=await session(h,'atomic-reader');
  for(let i=0;i<3;i++)await vote(h,`voter-${i}`,f.record,layout);
  const before=snapshot(h),writes=h.writes.length;
  let attempts=0;
  h.failure(paths=>{
    attempts++;
    assert.ok(paths.some(path=>path.startsWith('importLearningCohorts/')));
    assert.ok(paths.some(path=>path.startsWith('users/atomic-reader/importLearningPrivate/')));
    assert.ok(paths.some(path=>path.endsWith('/learningOffers/current')));
    throw Error('injected exposure commit failure');
  });
  const result=await learning(h).offerSharedImportLayout('atomic-reader',{version:1,...f.request,platformRevision:1});
  assert.equal(result.ok,false);
  assert.equal(attempts,1);
  assert.deepEqual(snapshot(h),before);
  assert.equal(h.writes.length,writes);
});

test('injected correction failure preserves aggregate, previous vote and exposure column union',async()=>{
  const h=importLearningHarness(),{layout}=fixture(),uid='atomic-corrector',f=await session(h,uid);
  for(let i=0;i<2;i++)await vote(h,`voter-${i}`,f.record,layout);
  await vote(h,uid,f.record,layout);
  assert.ok(ok(await learning(h).offerSharedImportLayout(uid,{version:1,...f.request,platformRevision:1})));
  const before=snapshot(h),writes=h.writes.length;
  const changed={...layout,datePattern:'dd/MM/yyyy HH:mm:ss'};
  let attempts=0;
  h.failure(paths=>{
    attempts++;
    assert.ok(paths.some(path=>path.startsWith('importLearningCohorts/')));
    assert.equal(paths.filter(path=>path.startsWith(`users/${uid}/importLearningPrivate/`)).length,2);
    throw Error('injected correction commit failure');
  });
  await assert.rejects(vote(h,uid,f.record,changed),/injected correction commit failure/);
  assert.equal(attempts,1);
  assert.deepEqual(snapshot(h),before);
  assert.equal(h.writes.length,writes);
  h.failure(null);
  await vote(h,uid,f.record,changed);
  const cohort=h.store.get(`importLearningCohorts/${sharedImportCohortId(layout)}`)!;
  assert.equal(cohort.voters,3);
  assert.equal(cohort.corrected,1);
  assert.equal((cohort.columnCorrections as number[])[0],1);
  assert.ok([...h.store].some(([path,data])=>path.startsWith(`users/${uid}/importLearningPrivate/`)&&data.variantId===sharedImportVariantId(changed)));
});
