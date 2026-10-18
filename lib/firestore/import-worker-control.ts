import "server-only";
import {randomUUID} from "node:crypto";
import {getAdminDb} from "./admin";
import {readHandoffJobPlan} from "./import-job-handoff";
import {currentWorkerAccount,prepareQueuePublication,queueMatchesJob,workerQueueRef} from "./import-worker-queue";
import {decodeWorkerQueue,decodeWorkerLock,workerAccountId,nextWorkerCounter,workerFail,WorkerControlRefusal,safeWorkerCode,WORKER_LIMITS,type ImportWorkerQueue,type WorkerLock,type WorkerLease} from "@/lib/trading/import/worker-contract";
import {digest} from "@/lib/trading/import/event-identity";
import type {ImportJob} from "@/lib/trading/import/jobs";
import {ImportSafetyError} from "@/lib/trading/import/jobs";
import {readCoverage} from "./execution-claims";

export const workerSlotRef=(slot:number)=>getAdminDb().collection("_importWorkerSlots").doc(String(slot));
export const workerAccountRef=(uid:string,accountId:string)=>getAdminDb().collection("users").doc(uid).collection("importWorkerAccounts").doc(workerAccountId(accountId));
export interface HeldImportLease {uid:string;accountId:string;jobId:string;queueId:string;token:string;fence:number;slot:number;expiresAt:string;beforePrepared:number;beforeProcessed:number}
const same=(v:WorkerLock|null,l:HeldImportLease)=>!!v&&v.token===l.token&&v.fence===l.fence&&v.queueId===l.queueId&&v.ownerUid===l.uid&&v.accountId===l.accountId&&v.jobId===l.jobId;
const lockData=(doc:FirebaseFirestore.DocumentSnapshot)=>doc.exists?decodeWorkerLock(doc.data()):null;
export async function acquireImportLease(uid:string,accountId:string,id:string,kind:WorkerLease["kind"],now=new Date().toISOString(),expectedRevision?:number|null):Promise<HeldImportLease|{terminal:ImportJob}> {
 const result=await getAdminDb().runTransaction(async tx=>{
  let context:string|null=null,contextFailure=false;try{context=await currentWorkerAccount(tx,uid,accountId);}catch(e){if(e instanceof WorkerControlRefusal&&["account-inactive","account-not-found","worker-account-context-changed"].includes(e.code))contextFailure=true;else throw e;}
  const held=await readHandoffJobPlan(tx,uid,accountId,id);if(!held.job)workerFail("invalid-job");
  const qref=workerQueueRef(uid,id),qdoc=await tx.get(qref),aref=workerAccountRef(uid,accountId),adoc=await tx.get(aref);
  const srefs=Array.from({length:4},(_,i)=>workerSlotRef(i)),sdocs=await Promise.all(srefs.map(ref=>tx.get(ref)));
  let q=qdoc.exists?decodeWorkerQueue(qdoc.data(),qref.id):null;
  if(q)queueMatchesJob(q,uid,accountId,id,held.job);
  if(expectedRevision!==undefined&&expectedRevision!==(q?.revision??null))workerFail("worker-stale-control",q?.revision);
  if(held.job.state==="completed"||held.job.state==="failed"){
   if(q&&(!q.lease||q.lease.expiresAt<=now)){const a=lockData(adoc);const slots=sdocs.map(lockData);if(q.lease){const old={uid,accountId,jobId:id,queueId:qref.id,token:q.lease.token,fence:q.fence,slot:q.lease.slot,expiresAt:q.lease.expiresAt,beforePrepared:0,beforeProcessed:0};if(same(a,old))tx.delete(aref);if(same(slots[old.slot]!,old))tx.delete(srefs[old.slot]!);}tx.set(qref,{...q,state:held.job.state,runnable:false,dueAt:null,lease:null,revision:nextWorkerCounter(q.revision),updatedAt:now});}
   return {terminal:held.job};
  }
  if(!q){if(kind==="automatic")workerFail("worker-record-invalid");if(contextFailure||!context)workerFail("worker-account-context-changed");
   // An absent queue is enrolled only by this explicit manual request. Generic
   // linked jobs retain the original receipt context, never current prop hints.
   const {readLinkedJobWorkerContext}=await import("./import-sessions");
   const approved=await readLinkedJobWorkerContext(tx,uid,accountId,id);
   const publication=await prepareQueuePublication(tx,uid,accountId,id,held.job,approved??context,"legacy-resume",now);q=publication.queue;
  }
  if(contextFailure||q.accountContextDigest!==context){
   // Drift is a control refusal: do not mark the immutable engine job failed.
   if(!q.lease||q.lease.expiresAt<=now)tx.set(qref,{...q,state:"blocked",runnable:false,dueAt:null,lease:null,lastFailureCode:"worker-account-context-changed",revision:nextWorkerCounter(q.revision),fence:nextWorkerCounter(q.fence),updatedAt:now});
   return {refusal:"worker-account-context-changed" as const};
  }
  if(kind==="automatic"&&(!q.runnable||q.mode!=="automatic"||!q.dueAt||q.dueAt>now))return {refusal:"worker-busy" as const};
  if(kind==="manual"&&q.state==="blocked"&&q.lastFailureCode==="identity-coverage-required"){
   try{await readCoverage(tx,uid,accountId);}catch(e){if(e instanceof ImportSafetyError&&e.code==="identity-coverage-required")workerFail("identity-coverage-required");throw e;}
  }
  if(kind==="manual"&&q.state==="blocked"&&q.lastFailureCode!=="worker-retry-exhausted"&&q.lastFailureCode!=="worker-unavailable"&&q.lastFailureCode!=="storage-unavailable"&&q.lastFailureCode!=="worker-account-context-changed"&&q.lastFailureCode!=="identity-coverage-required"&&q.lastFailureCode!=="financial-writes-disabled")return {refusal:q.lastFailureCode??"worker-busy"};
  const a=lockData(adoc),slots=sdocs.map(lockData);
  const busy=q.lease&&q.lease.expiresAt>now||a&&a.expiresAt>now;
  const slot=slots.findIndex(s=>!s||s.expiresAt<=now);
  if(busy||slot<0){if(kind==="automatic"&&!q.lease)tx.set(qref,{...q,dueAt:new Date(Date.parse(now)+15_000).toISOString(),revision:nextWorkerCounter(q.revision),updatedAt:now});return {refusal:"worker-busy" as const};}
  const token=randomUUID(),fence=nextWorkerCounter(q.fence),expiresAt=new Date(Date.parse(now)+WORKER_LIMITS.leaseMs).toISOString();
  const lease:WorkerLease={token,kind,expiresAt,slot};
  const next:ImportWorkerQueue={...q,state:"running",lease,revision:nextWorkerCounter(q.revision),fence,runnable:q.mode==="automatic",dueAt:q.mode==="automatic"?expiresAt:null,updatedAt:now};decodeWorkerQueue(next,qref.id);
  const lock:WorkerLock={version:1,ownerUid:uid,accountId,jobId:id,queueId:qref.id,token,fence,expiresAt};
  tx.set(qref,next);tx.set(aref,lock);tx.set(srefs[slot]!,lock);
  return {uid,accountId,jobId:id,queueId:qref.id,token,fence,slot,expiresAt,beforePrepared:held.job.prepared,beforeProcessed:held.job.processed};
 });
 if("refusal" in result)workerFail(result.refusal??"worker-unavailable");return result;
}
/** Called inside EVERY engine mutation transaction before its first write. Reading
 * all three ownership documents makes stale writers conflict with a successor. */
export async function assertImportLease(tx:FirebaseFirestore.Transaction,l:HeldImportLease,now=new Date().toISOString()):Promise<void>{
 const context=await currentWorkerAccount(tx,l.uid,l.accountId);
 const qdoc=await tx.get(workerQueueRef(l.uid,l.jobId)),adoc=await tx.get(workerAccountRef(l.uid,l.accountId)),sdoc=await tx.get(workerSlotRef(l.slot));
 if(!qdoc.exists)workerFail("worker-lease-lost");const q=decodeWorkerQueue(qdoc.data(),l.queueId);
 if(q.ownerUid!==l.uid||q.accountId!==l.accountId||q.jobId!==l.jobId||q.state!=="running"||q.lease?.token!==l.token||q.fence!==l.fence||q.lease.slot!==l.slot||q.lease.expiresAt<=now||q.accountContextDigest!==context||!same(lockData(adoc),l)||!same(lockData(sdoc),l))workerFail(q.accountContextDigest!==context?"worker-account-context-changed":"worker-lease-lost");
}
export async function releaseImportLease(l:HeldImportLease,error?:unknown,now=new Date().toISOString()):Promise<void>{
 await getAdminDb().runTransaction(async tx=>{
  const qref=workerQueueRef(l.uid,l.jobId),aref=workerAccountRef(l.uid,l.accountId),sref=workerSlotRef(l.slot);
  const qdoc=await tx.get(qref),adoc=await tx.get(aref),sdoc=await tx.get(sref);
  const jobdoc=await tx.get(getAdminDb().collection("users").doc(l.uid).collection("imports").doc(l.jobId));
  if(!qdoc.exists)return;const q=decodeWorkerQueue(qdoc.data(),l.queueId);if(q.lease?.token!==l.token||q.fence!==l.fence)return;
  const {validateHandoffJob}=await import("./import-job-handoff");const job=validateHandoffJob(jobdoc.data(),l.accountId);
  const advanced=job.prepared>l.beforePrepared||job.processed>l.beforeProcessed;
  const terminal=job.state==="completed"||job.state==="failed";
  const refusal=error instanceof WorkerControlRefusal;
  const code=refusal?error.code:job.failureCode? safeWorkerCode(job.failureCode):error?"storage-unavailable":null;
  let failures=advanced&&!error?0:Math.min(8,q.consecutiveFailures+1);
  let state:ImportWorkerQueue["state"]=terminal?job.state as "completed"|"failed":q.mode==="manual"?"paused":"queued";
  let lastFailureCode=code;
  if(!terminal&&(code==="financial-writes-disabled"||code==="identity-coverage-required"||code==="worker-account-context-changed"||code==="account-inactive"||code==="account-not-found")){state="blocked";lastFailureCode=code==="identity-coverage-required"||code==="financial-writes-disabled"?code:"worker-account-context-changed";}
  if(!terminal&&failures>=8){state="blocked";lastFailureCode="worker-retry-exhausted";}
  if(terminal||advanced&&!error){failures=0;if(!terminal)lastFailureCode=null;}
  const runnable=state==="queued"&&q.mode==="automatic";
  const delay=failures?[30,60,120,240,480,960,1920,3600][failures-1]!*1000:1000;
  const next:ImportWorkerQueue={...q,state,lease:null,runnable,dueAt:runnable?new Date(Date.parse(now)+delay).toISOString():null,revision:nextWorkerCounter(q.revision),consecutiveFailures:failures,lastFailureCode,updatedAt:now};
  if(same(lockData(adoc),l))tx.delete(aref);if(same(lockData(sdoc),l))tx.delete(sref);tx.set(qref,next);
 });
}
export async function withImportLease<T>(uid:string,accountId:string,id:string,work:(l:HeldImportLease)=>Promise<T>,kind:WorkerLease["kind"]="manual",expectedRevision?:number|null):Promise<T|ImportJob>{
 const held=await acquireImportLease(uid,accountId,id,kind,new Date().toISOString(),expectedRevision);if("terminal" in held){if(held.terminal.state==="failed")workerFail("invalid-job-state");return held.terminal;}
 let error:unknown;try{return await work(held);}catch(e){error=e;throw e;}finally{await releaseImportLease(held,error);}
}

export async function blockImportWorkerCandidate(candidate:ImportWorkerQueue,code:import("@/lib/trading/import/worker-contract").WorkerCode,now:string,quarantineCode?:"worker-binding-mismatch"){
 await getAdminDb().runTransaction(async tx=>{const qref=workerQueueRef(candidate.ownerUid,candidate.jobId),doc=await tx.get(qref);if(!doc.exists||digest(doc.data())!==digest(candidate))return;const q=decodeWorkerQueue(doc.data(),qref.id),aref=workerAccountRef(q.ownerUid,q.accountId),adoc=await tx.get(aref),sref=q.lease?workerSlotRef(q.lease.slot):null,sdoc=sref?await tx.get(sref):null;
 const matching=(raw:unknown)=>{const lock=decodeWorkerLock(raw);return lock.queueId===qref.id&&lock.token===q.lease?.token&&lock.fence===q.fence;};
 if(q.lease&&q.lease.expiresAt>now)return;
 if(q.lease&&adoc.exists&&matching(adoc.data()))tx.delete(aref);if(q.lease&&sref&&sdoc?.exists&&matching(sdoc.data()))tx.delete(sref);
 tx.set(qref,{...q,state:"blocked",runnable:false,dueAt:null,lease:null,revision:nextWorkerCounter(q.revision),fence:nextWorkerCounter(q.fence),lastFailureCode:code,updatedAt:now});
 if(quarantineCode)tx.set(getAdminDb().collection("_importWorkerQuarantine").doc(qref.id),{version:1,queueId:qref.id,recordDigest:digest(doc.data()),code:quarantineCode,quarantinedAt:now});
 });
}
