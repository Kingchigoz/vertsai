import "server-only";
import {getAdminDb} from "./admin";
import {getAccount,MalformedAccountError} from "./accounts";
import {importAccountContextDigest} from "@/lib/trading/import/workflow-contract";
import type {ImportJob} from "@/lib/trading/import/jobs";
import {decodeWorkerQueue,decodeSourceCleanup,workerQueueId,sourceCleanupId,workerFail,workerId,workerUid,WorkerControlRefusal,type ImportWorkerQueue,type ImportSourceCleanup} from "@/lib/trading/import/worker-contract";
export const workerQueueRef=(uid:string,id:string)=>getAdminDb().collection("_importWorkerQueue").doc(workerQueueId(uid,id));
export const cleanupRef=(uid:string,id:string)=>getAdminDb().collection("_importSourceCleanup").doc(sourceCleanupId(uid,id));
export async function currentWorkerAccount(tx:FirebaseFirestore.Transaction,uid:string,accountId:string,active=true):Promise<string>{
 if(!workerUid(uid)||!workerId(accountId))workerFail("worker-request-invalid");
 try{const a=await getAccount(uid,accountId,tx);if(!a)workerFail("account-not-found");if(active&&a.status!=="active")workerFail("account-inactive");const d=importAccountContextDigest({version:1,accountId:a.id,status:a.status,currency:a.currency,markets:a.markets,category:a.category,capitalKind:a.capitalKind,timezone:a.timezone,dayBoundaryMinutes:a.dayBoundaryMinutes});if(!d.ok)workerFail("worker-account-context-changed");return d.value;}catch(e){if(e instanceof MalformedAccountError)workerFail("worker-account-context-changed");throw e;}
}
/** Candidate-local immutable binding corruption, distinct from shared lock or storage failures. */
export class QueueJobBindingRefusal extends WorkerControlRefusal {constructor(){super("worker-record-invalid");}}
export function queueMatchesJob(q:ImportWorkerQueue,uid:string,accountId:string,id:string,job:ImportJob){if(q.ownerUid!==uid||q.accountId!==accountId||q.jobId!==id||q.planDigest!==job.planDigest||q.expected!==job.expected||q.state==="completed"&&job.state!=="completed"||q.state==="failed"&&job.state!=="failed")throw new QueueJobBindingRefusal();}
export async function prepareQueuePublication(tx:FirebaseFirestore.Transaction,uid:string,accountId:string,id:string,job:ImportJob,contextDigest:string,origin:ImportWorkerQueue["origin"],now:string){
 const ref=workerQueueRef(uid,id),doc=await tx.get(ref);if(doc.exists){const q=decodeWorkerQueue(doc.data(),ref.id);queueMatchesJob(q,uid,accountId,id,job);if(q.accountContextDigest!==contextDigest)workerFail("worker-record-invalid");return {ref,queue:q,create:false};}
 const terminal=job.state==="completed"||job.state==="failed";
 const queue:ImportWorkerQueue={version:1,ownerUid:uid,accountId,jobId:id,planDigest:job.planDigest,expected:job.expected,accountContextDigest:contextDigest,origin,mode:"automatic",state:terminal?job.state as "completed"|"failed":"queued",runnable:!terminal,dueAt:terminal?null:now,revision:1,fence:0,lease:null,consecutiveFailures:0,lastFailureCode:null,createdAt:now,updatedAt:now};decodeWorkerQueue(queue,ref.id);return {ref,queue,create:true};
}
export async function prepareCleanupPublication(tx:FirebaseFirestore.Transaction,uid:string,accountId:string,sessionId:string,jobId:string,approvedAt:string){
 const ref=cleanupRef(uid,sessionId),doc=await tx.get(ref);if(doc.exists){const c=decodeSourceCleanup(doc.data(),ref.id);if(c.ownerUid!==uid||c.accountId!==accountId||c.sessionId!==sessionId||c.jobId!==jobId||c.createdAt!==approvedAt)workerFail("worker-record-invalid");return {ref,cleanup:c,create:false};}
 const cleanup:ImportSourceCleanup={version:1,ownerUid:uid,accountId,sessionId,jobId,dueAt:new Date(Date.parse(approvedAt)+30*86400_000).toISOString(),attempts:0,state:"pending",createdAt:approvedAt,updatedAt:approvedAt,lastFailureCode:null};decodeSourceCleanup(cleanup,ref.id);return {ref,cleanup,create:true};
}
