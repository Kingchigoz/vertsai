import "server-only";
import {getAdminDb} from "./admin";
import {refs,owned,inventory,nextQuota,account,Refusal,PreviewRefusal} from "./import-session-internals";
import {linkedHandoffEvidence,HandoffRefusal} from "./import-sessions";
import {readHandoffJobPlan,JobHandoffRefusal} from "./import-job-handoff";
import {cleanupRef} from "./import-worker-queue";
import {readImportJobProgressInTransaction} from "./import-job-progress";
import {decodeArchiveSessionRequest,decodeArchivedSessionRequest,decodeSessionArchive,importSessionArchiveDigest,type ImportSessionArchive,type ImportSessionArchiveView} from "@/lib/trading/import/session-archive-contract";
import {decodeSourceCleanup,workerSafe,workerFail,WorkerControlRefusal,workerUid,workerBound,type ImportSourceCleanup} from "@/lib/trading/import/worker-contract";
import {digest} from "@/lib/trading/import/event-identity";
export const archiveRef=(uid:string,id:string)=>getAdminDb().collection("users").doc(uid).collection("importSessionArchives").doc(id);
export async function readArchivedHandoffEvidence(tx:FirebaseFirestore.Transaction,uid:string,accountId:string,id:string){
 const doc=await tx.get(archiveRef(uid,id));if(!doc.exists)workerFail("session-not-found");const archive=decodeSessionArchive(doc.data(),uid,accountId,id);
 const durable=await readHandoffJobPlan(tx,uid,accountId,archive.jobId),record=archive.handoff;
 if(!durable.job||durable.job.planDigest!==record.phase1PlanDigest||durable.job.planShards!==record.planShardCount||durable.work.length!==record.workCount||digest(["vertsai.import.normalized-plan",1,durable.work])!==record.candidate.normalizedPlanDigest)workerFail("source-archive-invalid");
 return {archive,job:durable.job};
}
async function archiveView(tx:FirebaseFirestore.Transaction,uid:string,archive:ImportSessionArchive,job:import("@/lib/trading/import/jobs").ImportJob):Promise<ImportSessionArchiveView>{
 const {retainedDigest,...source}=archive.source;void retainedDigest;
 const value:ImportSessionArchiveView={version:1,accountId:archive.accountId,sessionId:archive.sessionId,state:"source-archived",jobId:archive.jobId,draftRevision:archive.handoff.receipt.draftRevision,previewDigest:archive.handoff.candidate.previewDigest,approvedAt:archive.handoff.approvedAt,archivedAt:archive.archivedAt,reason:archive.reason,source,progress:await readImportJobProgressInTransaction(tx,uid,archive.accountId,archive.jobId,job)};workerBound(value,8192,"source-archive-invalid");return value;
}
async function safe<T>(work:()=>Promise<T>){return workerSafe(async()=>{try{return await work();}catch(e){if(e instanceof Refusal||e instanceof PreviewRefusal)workerFail(e.result.code==="session-not-found"?"session-not-found":"source-archive-invalid");if(e instanceof HandoffRefusal)workerFail("source-archive-invalid");if(e instanceof JobHandoffRefusal)workerFail("source-archive-invalid");throw e;}});}
export async function getArchivedImportSession(uid:string,input:unknown){return safe(async()=>{
 if(!workerUid(uid))workerFail("worker-request-invalid");const r=decodeArchivedSessionRequest(input);return getAdminDb().runTransaction(async tx=>{await account(tx,uid,r.accountId,false);const root=await tx.get(refs(uid).sessions.doc(r.sessionId));if(root.exists)workerFail("source-archive-conflict");const held=await readArchivedHandoffEvidence(tx,uid,r.accountId,r.sessionId);return archiveView(tx,uid,held.archive,held.job);});
 });}
async function archiveInTransaction(tx:FirebaseFirestore.Transaction,uid:string,accountId:string,sessionId:string,revision:number,reason:"user"|"retention",now:string,cleanup?:ImportSourceCleanup){
 await account(tx,uid,accountId,false);const r=refs(uid),ref=r.sessions.doc(sessionId),session=await owned(tx,ref,uid,accountId),aref=archiveRef(uid,sessionId),archived=await tx.get(aref);
 if(!session){if(!archived.exists)workerFail("session-not-found");const held=await readArchivedHandoffEvidence(tx,uid,accountId,sessionId);if(held.archive.handoff.receipt.draftRevision!==revision)workerFail("source-archive-conflict");return {value:await archiveView(tx,uid,held.archive,held.job),archived:false};}
 if(archived.exists)workerFail("source-archive-conflict");if(session.draftRevision!==revision)workerFail("worker-stale-control",session.draftRevision);
 const evidence=await linkedHandoffEvidence(tx,uid,ref,session),inv=await inventory(tx,uid),cref=cleanupRef(uid,sessionId),cdoc=await tx.get(cref);
 if(cdoc.exists){const c=decodeSourceCleanup(cdoc.data(),cref.id);if(c.accountId!==accountId||c.jobId!==evidence.record.jobId||c.createdAt!==evidence.record.approvedAt)workerFail("source-archive-invalid");if(cleanup&&digest(c)!==digest(cleanup))workerFail("source-archive-conflict");}
 if(reason==="retention"){
  const job=evidence.job;
  if(!["completed","failed"].includes(job.state)){if(!cleanup)workerFail("source-archive-invalid");tx.set(cref,{...cleanup,dueAt:new Date(Date.parse(now)+86400_000).toISOString(),updatedAt:now});return {value:null,archived:false};}
  const eligible=new Date(Date.parse(job.state==="completed"?job.completedAt!:job.updatedAt)+30*86400_000).toISOString();
  if(eligible>now){if(!cleanup)workerFail("source-archive-invalid");tx.set(cref,{...cleanup,dueAt:eligible,updatedAt:now});return {value:null,archived:false};}
 }
 if(!session.source)workerFail("source-archive-invalid");const s=session.source;
 const binding={version:1 as const,ownerUid:uid,accountId,sessionId,jobId:evidence.record.jobId,source:{filename:s.filename,originalBytes:s.originalBytes,rowCount:s.metrics.records-1,columnCount:s.schema.columns.length,artifactDigest:s.artifactDigest,retainedDigest:s.retainedDigest,structuralSchemaFingerprint:s.fingerprint.structural},handoff:evidence.record,archivedAt:now,reason};
 const archive=decodeSessionArchive({...binding,archiveDigest:importSessionArchiveDigest(binding)},uid,accountId,sessionId),quota=nextQuota(inv.sessions.filter(v=>v.sessionId!==sessionId),inv.quota.savedMappingCount);
 const value=await archiveView(tx,uid,archive,evidence.job);
 const deletes=[...evidence.docs.source.docs,...evidence.docs.state.docs,...evidence.docs.preview.docs,...evidence.docs.handoff.docs];
 if(deletes.length+4+(cdoc.exists?1:0)>50)workerFail("worker-resource-limit");workerBound({archive,quota},8_000_000);
 tx.create(aref,archive);for(const doc of deletes)tx.delete(doc.ref);tx.delete(ref);tx.set(r.quota,quota);if(cdoc.exists)tx.delete(cref);
 return {value,archived:true};
}
export async function archiveImportSessionSource(uid:string,input:unknown){return safe(async()=>{
 if(!workerUid(uid))workerFail("worker-request-invalid");const r=decodeArchiveSessionRequest(input);const result=await getAdminDb().runTransaction(tx=>archiveInTransaction(tx,uid,r.accountId,r.sessionId,r.expectedRevision,"user",new Date().toISOString()));if(!result.value)workerFail("source-archive-invalid");return result.value;
 });}
export async function processImportSourceCleanup(cleanup:ImportSourceCleanup,now:string):Promise<boolean>{
 try{return (await getAdminDb().runTransaction(async tx=>{
  const doc=await tx.get(cleanupRef(cleanup.ownerUid,cleanup.sessionId));if(!doc.exists)return {archived:false};const current=decodeSourceCleanup(doc.data(),doc.id);if(digest(current)!==digest(cleanup)||current.state!=="pending"||current.dueAt>now)return {archived:false};
  const session=await owned(tx,refs(cleanup.ownerUid).sessions.doc(cleanup.sessionId),cleanup.ownerUid,cleanup.accountId);
  if(!session)workerFail("source-archive-invalid");return archiveInTransaction(tx,cleanup.ownerUid,cleanup.accountId,cleanup.sessionId,session.draftRevision,"retention",now,current);
 })).archived;}catch(e){
  await getAdminDb().runTransaction(async tx=>{const ref=cleanupRef(cleanup.ownerUid,cleanup.sessionId),doc=await tx.get(ref);if(!doc.exists)return;const current=decodeSourceCleanup(doc.data(),ref.id);if(digest(current)!==digest(cleanup))return;
   const permanent=e instanceof WorkerControlRefusal&&e.code!=="worker-unavailable"||e instanceof Refusal||e instanceof PreviewRefusal||e instanceof JobHandoffRefusal||e instanceof HandoffRefusal;
   const attempts=Math.min(8,current.attempts+1),delay=[1,2,4,8,16,24,24,24][attempts-1]!*3600_000;
   tx.set(ref,{...current,attempts,state:permanent||attempts===8?"blocked":"pending",dueAt:new Date(Date.parse(now)+delay).toISOString(),lastFailureCode:permanent?"source-archive-invalid":"worker-unavailable",updatedAt:now});
  });return false;
 }
}
