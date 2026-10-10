import "server-only";
import {FieldPath} from "firebase-admin/firestore";
import {getAdminDb} from "./admin";
import {validateHandoffJob,readHandoffJobPlan,JobHandoffRefusal} from "./import-job-handoff";
import {currentWorkerAccount,workerQueueRef,queueMatchesJob,prepareQueuePublication} from "./import-worker-queue";
import {workerAccountRef,workerSlotRef} from "./import-worker-control";
import {resumeImportJobWithLease} from "./import-jobs";
import {withImportLease} from "./import-worker-control";
import {decodeWorkerQueue,decodeWorkerLock,workerSafe,workerFail,nextWorkerCounter,safeWorkerCode,workerUid,type ImportWorkerQueue} from "@/lib/trading/import/worker-contract";
import {decodeJobProgressRequest,decodeJobPageRequest,decodeJobControlRequest,decodeJobPageCursor,encodeJobPageCursor,decodeJobProgress,JOB_ROOT_FIELDS,type ImportJobProgress,type ImportJobPage} from "@/lib/trading/import/job-progress-contract";
import {importWorkerEnabled} from "@/lib/server/import-worker";
import type {ImportJob} from "@/lib/trading/import/jobs";
import {ImportSafetyError} from "@/lib/trading/import/jobs";
import {readCoverage} from "./execution-claims";
const root=(uid:string,id:string)=>getAdminDb().collection("users").doc(uid).collection("imports").doc(id);
export function projectImportJobProgress(accountId:string,id:string,job:ImportJob,queue:ImportWorkerQueue|null,enabled=importWorkerEnabled()):ImportJobProgress{
 return decodeJobProgress({version:1,accountId,jobId:id,state:job.state,expected:job.expected,prepared:job.prepared,processed:job.processed,committed:job.committed,duplicates:job.duplicates,attempts:job.attempts,startedAt:job.startedAt,updatedAt:job.updatedAt,completedAt:job.completedAt,failureCode:safeWorkerCode(job.failureCode),background:{enabled,mode:queue?.mode??"unmanaged",state:queue?.state??"unmanaged",revision:queue?.revision??null,nextAttemptAt:queue?.dueAt??null,leaseExpiresAt:queue?.lease?.expiresAt??null,lastFailureCode:queue?.lastFailureCode??null}});
}
export async function readImportJobProgressInTransaction(tx:FirebaseFirestore.Transaction,uid:string,accountId:string,id:string,job?:ImportJob):Promise<ImportJobProgress>{
 const held=job??validateHandoffJob((await tx.get(root(uid,id))).data(),accountId),qref=workerQueueRef(uid,id),doc=await tx.get(qref),q=doc.exists?decodeWorkerQueue(doc.data(),qref.id):null;if(q)queueMatchesJob(q,uid,accountId,id,held);return projectImportJobProgress(accountId,id,held,q);
}
const safe=<T>(work:()=>Promise<T>)=>workerSafe(async()=>{try{return await work();}catch(e){if(e instanceof JobHandoffRefusal)workerFail(e.code==="session-resource-limit"?"worker-resource-limit":"worker-record-invalid");throw e;}});
export async function getImportJobProgress(uid:string,input:unknown){return safe(async()=>{if(!workerUid(uid))workerFail("worker-request-invalid");const r=decodeJobProgressRequest(input);return getAdminDb().runTransaction(async tx=>{await currentWorkerAccount(tx,uid,r.accountId,false);return readImportJobProgressInTransaction(tx,uid,r.accountId,r.jobId);});});}
export async function listImportJobPage(uid:string,input:unknown){return safe(async()=>{
 if(!workerUid(uid))workerFail("worker-request-invalid");const r=decodeJobPageRequest(input),cursor=r.cursor?decodeJobPageCursor(r.cursor,r.accountId,r.filter):null,asOf=cursor?.asOf??new Date().toISOString();
 return getAdminDb().runTransaction(async tx=>{
  await currentWorkerAccount(tx,uid,r.accountId,false);
  let query=getAdminDb().collection("users").doc(uid).collection("imports").where("accountId","==",r.accountId).where("startedAt","<=",asOf);
  if(r.filter!=="all")query=query.where("state","in",r.filter==="active"?["preparing","ready","applying","retryable-failure"]:["completed","failed"]);
  query=query.orderBy("startedAt","desc").orderBy(FieldPath.documentId(),"desc");if(cursor)query=query.startAfter(cursor.lastStartedAt,cursor.lastJobId);
  const docs=await tx.get(query.select(...JOB_ROOT_FIELDS).limit(21)),jobs:ImportJobProgress[]=[];
  for(const doc of docs.docs.slice(0,20)){const job=validateHandoffJob(doc.data(),r.accountId);jobs.push(await readImportJobProgressInTransaction(tx,uid,r.accountId,doc.id,job));}
  // Validate the lookahead too: corrupt history must not silently disappear.
  if(docs.size===21)validateHandoffJob(docs.docs[20]!.data(),r.accountId);
  const last=jobs.at(-1),nextCursor=docs.size===21&&last?encodeJobPageCursor({version:1,accountId:r.accountId,filter:r.filter,asOf,lastStartedAt:last.startedAt,lastJobId:last.jobId}):null;
  const page:ImportJobPage={version:1,accountId:r.accountId,filter:r.filter,jobs,nextCursor,asOf};if(new TextEncoder().encode(JSON.stringify(page)).length>128*1024)workerFail("worker-resource-limit");return page;
 });
 });}
export async function controlImportJob(uid:string,input:unknown){return safe(async()=>{
 if(!workerUid(uid))workerFail("worker-request-invalid");const r=decodeJobControlRequest(input);
 const result=await getAdminDb().runTransaction(async tx=>{
  const context=await currentWorkerAccount(tx,uid,r.accountId,r.operation!=="pause"),held=await readHandoffJobPlan(tx,uid,r.accountId,r.jobId);if(!held.job)workerFail("invalid-job");
  const qref=workerQueueRef(uid,r.jobId),doc=await tx.get(qref);let q=doc.exists?decodeWorkerQueue(doc.data(),qref.id):null;if(q)queueMatchesJob(q,uid,r.accountId,r.jobId,held.job);
  if(r.expectedControlRevision!==(q?.revision??null))workerFail("worker-stale-control",q?.revision);
  if(held.job.state==="completed")return {run:false};if(held.job.state==="failed"){if(r.operation!=="pause")workerFail("invalid-job-state");return {run:false};}
  if(r.operation==="continue-once")return {run:true};
  if(!q&&r.operation==="pause")return {run:false};
  const now=new Date().toISOString();
  if(!q){const {readLinkedJobWorkerContext}=await import("./import-sessions");const original=await readLinkedJobWorkerContext(tx,uid,r.accountId,r.jobId);const pub=await prepareQueuePublication(tx,uid,r.accountId,r.jobId,held.job,original??context,"legacy-resume",now);q=pub.queue;}
  if(r.operation==="enable-background"&&q.accountContextDigest!==context)workerFail("worker-account-context-changed");
  if(r.operation==="enable-background"&&q.lease&&q.lease.expiresAt>now)workerFail("worker-busy");
  if(r.operation==="enable-background"&&q.state==="blocked"&&q.lastFailureCode==="identity-coverage-required"){
   try{await readCoverage(tx,uid,r.accountId);}catch(e){if(e instanceof ImportSafetyError&&e.code==="identity-coverage-required")workerFail("identity-coverage-required");throw e;}
  }
  if(r.operation==="enable-background"&&q.state==="blocked"&&!["worker-retry-exhausted","worker-unavailable","storage-unavailable","worker-account-context-changed","identity-coverage-required"].includes(q.lastFailureCode??""))workerFail(q.lastFailureCode??"worker-busy");
  const aref=workerAccountRef(uid,r.accountId),adoc=await tx.get(aref),sref=q.lease?workerSlotRef(q.lease.slot):null,sdoc=sref?await tx.get(sref):null;
  const matches=(data:unknown)=>{const lock=decodeWorkerLock(data);return lock.token===q!.lease?.token&&lock.fence===q!.fence&&lock.queueId===qref.id;};
  const next:ImportWorkerQueue={...q,mode:r.operation==="pause"?"manual":"automatic",state:r.operation==="pause"?"paused":"queued",lease:null,runnable:r.operation!=="pause",dueAt:r.operation==="pause"?null:now,revision:nextWorkerCounter(q.revision),fence:nextWorkerCounter(q.fence),consecutiveFailures:r.operation==="pause"?q.consecutiveFailures:0,lastFailureCode:r.operation==="pause"?q.lastFailureCode:null,updatedAt:now};decodeWorkerQueue(next,qref.id);
  if(q.lease&&adoc.exists&&matches(adoc.data()))tx.delete(aref);if(q.lease&&sref&&sdoc?.exists&&matches(sdoc.data()))tx.delete(sref);tx.set(qref,next);return {run:false};
 });
 if(result.run){await withImportLease(uid,r.accountId,r.jobId,lease=>resumeImportJobWithLease(lease),"manual",r.expectedControlRevision);}
 const current=await getImportJobProgress(uid,{version:1,accountId:r.accountId,jobId:r.jobId});if(!current.ok)workerFail(current.code,current.currentRevision);return current.value;
 });}
