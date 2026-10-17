import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {test} from 'node:test';
import {importLearningHarness} from './helpers/import-learning-harness.ts';

const learning=(h:ReturnType<typeof importLearningHarness>)=>h.load('@/lib/firestore/import-learning') as typeof import('../lib/firestore/import-learning.ts');
const privatePath=(uid:string,kind:'votes'|'exposures',id:string)=>`users/${uid}/importLearningPrivate/${kind}/cohorts/${id}`;
const emptyCounts={votes:0,exposures:0,seed:0,legacyVoters:0,legacyExposures:0};
const seedPath=(uid:string)=>`users/${uid}/importLearningPrivate/seed`;
const legacyMarker=(seed:string,cohortId:string)=>createHmac('sha256',Buffer.from(seed,'hex')).update(JSON.stringify(['vertsai.import-learning.voter',1,cohortId])).digest('hex');
const vote={version:1,variantId:'a'.repeat(64)};
const exposure={version:1,corrected:false,columns:[]};
function putLegacy(h:ReturnType<typeof importLearningHarness>,uid:string,seed:string,cohortId:string,epochs:number[]){
  h.put(seedPath(uid),{version:1,seed});
  const root=`importLearningCohorts/${cohortId}`,marker=legacyMarker(seed,cohortId);
  h.put(root,{epoch:2,voters:10,offered:20,corrected:3});
  const paths=[`${root}/voters/${marker}`,...epochs.map(epoch=>`${root}/exposures/${epoch}-${marker}`)];
  paths.forEach((path,i)=>h.put(path,i===0?vote:exposure));
  return paths;
}

test('deletion dry run counts all private vote and exposure pages without writes',async()=>{
  const h=importLearningHarness();
  for(let i=0;i<503;i++)h.put(privatePath('owner','votes',String(i).padStart(4,'0')),{version:1,variantId:'a'.repeat(64)});
  for(let i=0;i<251;i++)h.put(privatePath('owner','exposures',String(i).padStart(4,'0')),{version:1,corrected:false,columns:[]});
  h.put(privatePath('other','votes','cohort'),{version:1,variantId:'a'.repeat(64)});
  const before=structuredClone([...h.store]);
  assert.deepEqual(await learning(h).deleteImportLearningUserData('owner',{dryRun:true}),{...emptyCounts,votes:503,exposures:251});
  assert.deepEqual([...h.store],before);
  assert.equal(h.writes.length,0);
  assert.ok(h.transactions.every(tx=>tx.writes===0));
  assert.ok(h.reads.every(path=>path.startsWith('users/owner/importLearningPrivate/')));
});

test('explicit delete mode removes only the target private votes and exposures across pages and is repeatable',async()=>{
  const h=importLearningHarness();
  for(let i=0;i<503;i++)h.put(privatePath('owner','votes',String(i).padStart(4,'0')),{version:1,variantId:'a'.repeat(64)});
  for(let i=0;i<251;i++)h.put(privatePath('owner','exposures',String(i).padStart(4,'0')),{version:1,corrected:true,columns:[0]});
  const retained=[
    privatePath('other','votes','cohort'),privatePath('other','exposures','cohort-1'),
    'users/owner/importSessions/session/learningOffers/current',
    'users/owner/accounts/account','users/owner/importLearningPrivate/votes',
    'importLearningCohorts/cohort','importLearningTransitions/transition',
  ];
  for(const path of retained)h.put(path,{untouched:true});
  const keep=structuredClone(retained.map(path=>[path,h.store.get(path)]));
  assert.deepEqual(await learning(h).deleteImportLearningUserData('owner',{dryRun:false}),{...emptyCounts,votes:503,exposures:251});
  assert.equal(h.store.size,retained.length);
  assert.deepEqual(retained.map(path=>[path,h.store.get(path)]),keep);
  assert.equal(h.writes.length,754);
  assert.ok(h.transactions.every(tx=>tx.writes<=250));
  assert.deepEqual(await learning(h).deleteImportLearningUserData('owner',{dryRun:true}),emptyCounts);
  assert.deepEqual(await learning(h).deleteImportLearningUserData('owner'),emptyCounts);
  assert.equal(h.writes.length,754);
});

test('deletion rejects invalid uid and dryRun values before any database access',async()=>{
  const h=importLearningHarness(),api=learning(h);
  for(const uid of ['', 'owner/other','a'.repeat(129)])await assert.rejects(api.deleteImportLearningUserData(uid,{dryRun:true}));
  await assert.rejects(api.deleteImportLearningUserData('owner',{dryRun:'false' as unknown as boolean}),/dryRun must be a boolean/);
  assert.equal(h.reads.length,0);
  assert.equal(h.writes.length,0);
});

test('a failed delete page propagates the error and leaves the page intact',async()=>{
  const h=importLearningHarness(),path=privatePath('owner','votes','cohort');
  h.put(path,{version:1,variantId:'a'.repeat(64)});
  h.failure(paths=>{assert.deepEqual(paths,[path]);throw Error('injected deletion failure');});
  await assert.rejects(learning(h).deleteImportLearningUserData('owner',{dryRun:false}),/injected deletion failure/);
  assert.ok(h.store.has(path));
  assert.equal(h.writes.length,0);
});

for(const records of ['legacy','new','both','none'] as const)test(`${records} records: dry run, deletion and retry preserve other traders and aggregates`,async()=>{
  const h=importLearningHarness(),api=learning(h),hasLegacy=records==='legacy'||records==='both',hasNew=records==='new'||records==='both';
  const otherLegacy=['cohort-a','cohort-b'].flatMap(cohort=>putLegacy(h,'other','cd'.repeat(32),cohort,[1,2,5]));
  h.put(privatePath('other','votes','cohort-a'),vote);
  h.put(privatePath('other','exposures','cohort-a-1'),exposure);
  if(hasLegacy)for(const cohort of ['cohort-a','cohort-b'])putLegacy(h,'owner','01'.repeat(32),cohort,[1,2,5]);
  if(hasNew){
    h.put(privatePath('owner','votes','cohort-a'),vote);
    h.put(privatePath('owner','exposures','cohort-a-1'),exposure);
  }
  // Near matches must survive: the full marker suffix and cohort-specific HMAC matter.
  const marker=legacyMarker('01'.repeat(32),'cohort-a');
  const nearMatches=[`importLearningCohorts/cohort-a/exposures/1-${marker}-extra`,`importLearningCohorts/cohort-b/exposures/1-${marker}`];
  for(const path of nearMatches)h.put(path,exposure);
  const retained=[...otherLegacy,...nearMatches,seedPath('other'),privatePath('other','votes','cohort-a'),privatePath('other','exposures','cohort-a-1'),'importLearningCohorts/cohort-a','importLearningCohorts/cohort-b'];
  const keep=structuredClone(retained.map(path=>[path,h.store.get(path)])),before=structuredClone([...h.store]);
  const counts={votes:hasNew?1:0,exposures:hasNew?1:0,seed:hasLegacy?1:0,legacyVoters:hasLegacy?2:0,legacyExposures:hasLegacy?6:0};
  assert.deepEqual(await api.deleteImportLearningUserData('owner',{dryRun:true}),counts);
  assert.deepEqual([...h.store],before);
  assert.equal(h.writes.length,0);
  assert.deepEqual(await api.deleteImportLearningUserData('owner'),counts);
  assert.deepEqual(retained.map(path=>[path,h.store.get(path)]),keep);
  assert.equal(h.store.size,retained.length);
  if(hasLegacy)assert.equal(h.writes.at(-1),seedPath('owner'));
  const writes=h.writes.length;
  assert.deepEqual(await api.deleteImportLearningUserData('owner'),emptyCounts);
  assert.equal(h.writes.length,writes);
});

test('legacy cleanup traverses cohort and exposure pages including epochs beyond the current tally',async()=>{
  const h=importLearningHarness();
  for(let i=0;i<251;i++)putLegacy(h,'owner','ab'.repeat(32),`cohort-${String(i).padStart(3,'0')}`,i===0?Array.from({length:503},(_,n)=>n+1):[]);
  const before=structuredClone([...h.store]),counts={...emptyCounts,seed:1,legacyVoters:251,legacyExposures:503};
  assert.deepEqual(await learning(h).deleteImportLearningUserData('owner',{dryRun:true}),counts);
  assert.deepEqual([...h.store],before);
  assert.equal(h.writes.length,0);
  assert.deepEqual(await learning(h).deleteImportLearningUserData('owner'),counts);
  assert.equal(h.store.size,251);
  assert.ok([...h.store.keys()].every(path=>/^importLearningCohorts\/[^/]+$/.test(path)));
  assert.ok(h.transactions.every(tx=>tx.writes<=250));
  assert.equal(h.writes.at(-1),seedPath('owner'));
});

test('a failure after partial legacy deletion retains the seed and a re-run completes',async()=>{
  const h=importLearningHarness(),api=learning(h);
  const paths=putLegacy(h,'owner','ab'.repeat(32),'cohort-a',Array.from({length:503},(_,n)=>n+1));
  const later=putLegacy(h,'owner','ab'.repeat(32),'cohort-b',[1,2]);
  const other=putLegacy(h,'other','cd'.repeat(32),'cohort-a',[1,2]);
  h.put(privatePath('owner','votes','cohort-a'),vote);
  h.put(privatePath('owner','exposures','cohort-a-1'),exposure);
  const retained=structuredClone([...other,seedPath('other'),'importLearningCohorts/cohort-a','importLearningCohorts/cohort-b'].map(path=>[path,h.store.get(path)]));
  let exposurePages=0;
  h.failure(deletes=>{
    if(deletes.some(path=>paths.includes(path)&&path.includes('/exposures/'))&&++exposurePages===2)throw Error('injected mid-run legacy failure');
  });
  await assert.rejects(api.deleteImportLearningUserData('owner'),/injected mid-run legacy failure/);
  assert.equal(h.store.has(paths[0]!),false,'first legacy voter already deleted');
  assert.equal(paths.slice(1).filter(path=>!h.store.has(path)).length,248,'first page committed, preserving two other-trader exposures');
  assert.ok(h.store.has(seedPath('owner')));
  assert.ok(later.every(path=>h.store.has(path)));
  h.failure(null);
  const counts={...emptyCounts,seed:1,legacyVoters:1,legacyExposures:257},before=structuredClone([...h.store]);
  assert.deepEqual(await api.deleteImportLearningUserData('owner',{dryRun:true}),counts);
  assert.deepEqual([...h.store],before);
  assert.deepEqual(await api.deleteImportLearningUserData('owner'),counts);
  assert.ok([...paths,...later,seedPath('owner')].every(path=>!h.store.has(path)));
  assert.deepEqual(retained.map(([path])=>[path,h.store.get(path as string)]),retained);
  assert.equal(h.writes.at(-1),seedPath('owner'));
  assert.deepEqual(await api.deleteImportLearningUserData('owner'),emptyCounts);
});

test('a failed final seed delete can be retried after all legacy records were removed',async()=>{
  const h=importLearningHarness(),api=learning(h),paths=putLegacy(h,'owner','ab'.repeat(32),'cohort',[1]);
  h.failure(deletes=>{if(deletes.includes(seedPath('owner')))throw Error('injected seed deletion failure');});
  await assert.rejects(api.deleteImportLearningUserData('owner'),/injected seed deletion failure/);
  assert.ok(paths.every(path=>!h.store.has(path)));
  assert.ok(h.store.has(seedPath('owner')));
  h.failure(null);
  assert.deepEqual(await api.deleteImportLearningUserData('owner'),{...emptyCounts,seed:1});
  assert.ok(!h.store.has(seedPath('owner')));
});

test('invalid legacy seeds fail before any deletion',async()=>{
  for(const seed of [{version:1,seed:'invalid'},{version:2,seed:'ab'.repeat(32)},{}]){
    const h=importLearningHarness();
    h.put(seedPath('owner'),seed);
    h.put(privatePath('owner','votes','cohort'),vote);
    const before=structuredClone([...h.store]);
    await assert.rejects(learning(h).deleteImportLearningUserData('owner'));
    assert.deepEqual([...h.store],before);
    assert.equal(h.writes.length,0);
  }
});
