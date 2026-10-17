import assert from 'node:assert/strict';
import {test} from 'node:test';
import {IMPORT_PLATFORMS,isImportPlatformId} from '../lib/trading/import/platforms.ts';
import {decodeSetImportPlatformRequest} from '../lib/trading/import/platform-context.ts';
import {importLearningHarness,loadLearningAction} from './helpers/import-learning-harness.ts';
import {ok,phase5Fixture} from './helpers/import-phase-5.ts';
import {shardRetainedImportSource} from '../lib/trading/import/retained-source.ts';

async function session() {
  const h=importLearningHarness();h.seed();
  const begun=ok(await h.sessions.beginImportSession('owner',{accountId:'account',requestId:'00000000-0000-4000-8000-000000000041'}));
  return {h,ref:{accountId:'account',sessionId:begun.sessionId},path:`users/owner/importSessions/${begun.sessionId}`};
}
test('closed platform catalog distinguishes known formats and unsupported exports without selecting adapters',()=>{
  assert.equal(new Set(IMPORT_PLATFORMS.map(value=>value.id)).size,30);
  assert.deepEqual(IMPORT_PLATFORMS.filter(value=>value.formatStatus==='existing-preset').map(value=>value.id),['ibkr','trade-the-pool']);
  assert.match(IMPORT_PLATFORMS.find(value=>value.id==='tradelocker')!.note!,/Ask your broker or firm/);
  for(const bad of ['unknown','tradovate ',['ibkr'],null])assert.equal(isImportPlatformId(bad),false);
});
test('platform persists before upload independently of draft revision; legacy unset reads revision zero',async()=>{
  const {h,ref,path}=await session();
  assert.deepEqual(ok(await h.platform.readImportPlatform('owner',ref)),{version:1,...ref,platformId:null,platformRevision:0});
  const before=structuredClone(h.store.get(path)!);
  assert.deepEqual(ok(await h.platform.setImportPlatform('owner',{version:1,...ref,platformId:'tradovate',expectedRevision:0})),{version:1,...ref,platformId:'tradovate',platformRevision:1});
  const after=h.store.get(path)!;assert.equal(after.draftRevision,0);assert.equal(after.state,before.state);assert.equal(after.source,null);
  const writes=h.writes.length;await h.platform.setImportPlatform('owner',{version:1,...ref,platformId:'tradovate',expectedRevision:1});assert.equal(h.writes.length,writes);
  assert.equal((await h.sessions.readImportSession('owner',ref)).ok,true,'existing strict reader accepts paired optional context');
  const f=phase5Fixture();ok(await h.sessions.acceptImportSessionSource('owner',ref,ok(shardRetainedImportSource(f.source))));
  const draft=structuredClone(h.store.get(path+'/state/draft'));
  ok(await h.platform.setImportPlatform('owner',{version:1,...ref,platformId:'other',expectedRevision:1}));
  assert.deepEqual(h.store.get(path+'/state/draft'),draft);assert.equal(h.store.get(path)!.draftRevision,1);assert.equal(h.store.get(path)!.platformRevision,2);
});
test('platform writes reject stale, cross-owner, archived and malformed context without mutating stored data',async()=>{
  const {h,ref,path}=await session();const request={version:1,...ref,platformId:'ibkr',expectedRevision:0};
  ok(await h.platform.setImportPlatform('owner',request));
  const writes=h.writes.length;assert.equal((await h.platform.setImportPlatform('owner',request)).ok,false);assert.equal(h.writes.length,writes);
  h.seed('other');assert.equal((await h.platform.setImportPlatform('other',{...request,expectedRevision:1})).ok,false);assert.equal(h.writes.length,writes);
  const account=h.store.get('users/owner/accounts/account')!;h.put('users/owner/accounts/account',{...account,status:'archived'});
  const archived=await h.platform.setImportPlatform('owner',{...request,expectedRevision:1});assert.equal(archived.ok,false);if(!archived.ok)assert.equal(archived.code,'account-inactive');assert.equal(h.writes.length,writes);
  h.put('users/owner/accounts/account',account);
  const root=h.store.get(path)!;h.put(path,{...root,platformRevision:undefined});assert.equal((await h.platform.readImportPlatform('owner',ref)).ok,false);
  const {platformId:removed,...reversePair}=root;void removed;h.put(path,reversePair);assert.equal((await h.platform.readImportPlatform('owner',ref)).ok,false);
  h.put(path,root);const f=phase5Fixture();ok(await h.sessions.acceptImportSessionSource('owner',ref,ok(shardRetainedImportSource(f.source))));h.put(path,{...h.store.get(path)!,state:'job-linked',previewDigest:'a'.repeat(64),approvedJobId:'job-'+ 'b'.repeat(64)});
  const afterLink=h.writes.length,linked=await h.platform.setImportPlatform('owner',{...request,expectedRevision:1,platformId:'other'});assert.equal(linked.ok,false);if(!linked.ok)assert.equal(linked.code,'session-state-conflict');assert.equal(h.writes.length,afterLink);
  assert.equal(decodeSetImportPlatformRequest({...request,approved:true}).ok,false);assert.equal(decodeSetImportPlatformRequest({...request,platformId:'unknown'}).ok,false);
});
test('concurrent platform changes use their own revision and refuse a stale writer',async()=>{
  const {h,ref}=await session();
  h.beforeCommit(async()=>{ok(await h.platform.setImportPlatform('owner',{version:1,...ref,platformId:'rithmic',expectedRevision:0}));});
  const result=await h.platform.setImportPlatform('owner',{version:1,...ref,platformId:'tradovate',expectedRevision:0});
  assert.equal(result.ok,false);if(!result.ok)assert.equal(result.code,'stale-revision');
  assert.equal(ok(await h.platform.readImportPlatform('owner',ref)).platformId,'rithmic');
});
test('new write action requires paid access before persistence and reads never create records',async()=>{
  let writes=0,reads=0,paid=0;
  const dependencies={
    '@/lib/auth/session':{getSessionUser:async()=>({uid:'owner'})},
    '@/lib/billing/access':{requirePaidAccess:async()=>{paid++;throw new Error('unpaid');}},
    '@/lib/firestore/import-platform':{setImportPlatform:async()=>{writes++;return {ok:true};},readImportPlatform:async()=>{reads++;return {ok:true};}},
  };
  const actions=loadLearningAction('app/app/trades/import/platform-actions.ts',dependencies);
  await assert.rejects(actions.setImportPlatformAction!({}),/unpaid/);assert.equal(paid,1);assert.equal(writes,0);
  await actions.readImportPlatformAction!({});assert.equal(reads,1);assert.equal(paid,1);
});
