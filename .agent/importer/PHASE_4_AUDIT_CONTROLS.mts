import assert from 'node:assert/strict';
import {phase4Fixture,phase4Work,ok} from '../../tests/helpers/import-phase-4.ts';
import {importHarness} from '../../tests/helpers/import-firestore.ts';
import {workerQueueId} from '../../lib/trading/import/worker-contract.ts';
const out:any={};
{
 const f=await phase4Fixture();f.h.put(f.queuePath,{...f.h.store.get(f.queuePath)!,planDigest:'0'.repeat(64)});
 out.corruptBinding=[];for(let i=0;i<3;i++)out.corruptBinding.push({result:await f.h.worker.drainImportWorker(),queue:f.h.store.get(f.queuePath)});
 assert.equal(out.corruptBinding[2].queue.runnable,true);assert.equal(out.corruptBinding[2].result.errors,1);
}
{
 const h=importHarness();h.seed();const first=await h.jobs.prepareImportJob('owner','account',await phase4Work(1),{});await h.jobs.resumeImportJob('owner','account',first);
 const id=await h.jobs.prepareImportJob('owner','account',await phase4Work(2),{}),path=`_importWorkerQueue/${workerQueueId('owner',id)}`;
 h.put('users/owner/accounts/account',{...h.store.get('users/owner/accounts/account')!,tradeMutationToken:'changed-by-nonimport'});
 out.coverage={};try{await h.jobs.resumeImportJob('owner','account',id);}catch(e){out.coverage.initial=(e as any).code;}
 out.coverage.blocked=h.store.get(path);
 out.coverage.repaired=await h.coverage.backfillImportCoveragePage('owner','account',true);
 out.coverage.continue=await h.progress.controlImportJob('owner',{version:1,accountId:'account',jobId:id,expectedControlRevision:h.store.get(path)!.revision as number,operation:'continue-once'});
 out.coverage.enable=await h.progress.controlImportJob('owner',{version:1,accountId:'account',jobId:id,expectedControlRevision:h.store.get(path)!.revision as number,operation:'enable-background'});
 assert.equal(out.coverage.repaired.state,'complete');assert.equal(out.coverage.continue.code,'identity-coverage-required');
 ok(await h.progress.controlImportJob('owner',{version:1,accountId:'account',jobId:id,expectedControlRevision:h.store.get(path)!.revision as number,operation:'pause'}));out.coverage.workaround=await h.progress.controlImportJob('owner',{version:1,accountId:'account',jobId:id,expectedControlRevision:h.store.get(path)!.revision as number,operation:'continue-once'});assert.equal(out.coverage.workaround.value.state,'completed');
}
console.log(JSON.stringify(out,null,2));
{
 const f=await phase4Fixture(),base=f.h.store.get(f.queuePath)!;
 for(let i=0;i<20;i++){const uid=`poison-${i}`;for(const [p,v]of [...f.h.store])if(p.startsWith('users/owner/accounts/')||p===f.jobPath||p.startsWith(f.jobPath+'/plan/'))f.h.put(p.replace('users/owner/',`users/${uid}/`),v);f.h.put(`_importWorkerQueue/${workerQueueId(uid,f.jobId)}`,{...base,ownerUid:uid,planDigest:'0'.repeat(64),dueAt:'2000-01-01T00:00:00.000Z'});}
 const result=[];for(let i=0;i<3;i++)result.push(await f.h.worker.drainImportWorker());assert.equal(result[2]!.claimed,0);assert.equal(result[2]!.errors,20);assert.equal(f.h.store.get(f.jobPath)!.processed,0);console.log('TWENTY_CORRUPT_BINDINGS',JSON.stringify(result));
}
{
 const {realPort,controllerFor,loadUi}=await import('../../tests/helpers/import-phase-3-slice-12.ts');const {createElement}=await import('react');const {renderToStaticMarkup}=await import('react-dom/server');const f=await phase4Fixture(),original=structuredClone(f.h.store.get('users/owner/accounts/account')!);
 f.h.put('users/owner/accounts/account',{...original,currency:'CAD'});try{await f.h.jobs.resumeImportJob('owner','account',f.jobId);}catch{}
 f.h.put('users/owner/accounts/account',original);const p=realPort(f.h);p.port.progress=input=>f.h.progress.getImportJobProgress(f.uid,input);const c=controllerFor(p.port,f.request.sessionId);await c.initialize();const html=renderToStaticMarkup(createElement(loadUi().components.GenericTradeImport,{controller:c}));
 const buttons=html.match(/<button[^>]*>[^<]*(?:Continue once|Enable background work)[^<]*<\/button>/g);assert.equal(buttons?.length,2);assert.ok(buttons!.every(b=>b.includes('disabled=""')));console.log('RESTORED_CONTEXT_UI',JSON.stringify({state:c.getSnapshot().progress?.background,buttons}));
}
