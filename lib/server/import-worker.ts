import "server-only";
import {FieldPath} from "firebase-admin/firestore";
import {timingSafeEqual} from "node:crypto";
import {JobHandoffRefusal} from "@/lib/firestore/import-job-handoff";
import {getAdminDb} from "@/lib/firestore/admin";
import {acquireImportLease,releaseImportLease,blockImportWorkerCandidate} from "@/lib/firestore/import-worker-control";
import {QueueJobBindingRefusal} from "@/lib/firestore/import-worker-queue";
import {resumeImportJobWithLease} from "@/lib/firestore/import-jobs";
import {processImportSourceCleanup} from "@/lib/firestore/import-source-retention";
import {decodeWorkerQueue,decodeSourceCleanup,WorkerControlRefusal,WORKER_LIMITS,type WorkerResult} from "@/lib/trading/import/worker-contract";
import {digest} from "@/lib/trading/import/event-identity";
import {exactObject} from "@/lib/trading/import/saved-mapping-contract";
export interface WorkerConfiguration {[key:string]:string|undefined;IMPORT_WORKER_ENABLED?:string;IMPORT_WORKER_DEPLOYMENT_READY?:string;IMPORT_WORKER_SECRET?:string}
export function importWorkerEnabled(config:WorkerConfiguration=process.env):boolean{return config.IMPORT_WORKER_ENABLED==="true"&&config.IMPORT_WORKER_DEPLOYMENT_READY==="true"&&typeof config.IMPORT_WORKER_SECRET==="string"&&/^[a-fA-F0-9]{64,}$/.test(config.IMPORT_WORKER_SECRET)&&config.IMPORT_WORKER_SECRET.length<=4096&&config.IMPORT_WORKER_SECRET.length%2===0;}
export interface ImportWorkerDrainResult {version:1;claimed:0|1;advanced:0|1;completed:0|1;blocked:number;skipped:number;archived:number;errors:number}
/** Quarantine only the originally read key and exact bytes. Never dereference a
 * corrupt record's owner/account/job. The original fields remain available to operators. */
async function quarantine(ref:FirebaseFirestore.DocumentReference,raw:unknown,now:string,kind:"queue"|"cleanup",code:"worker-record-invalid"|"worker-job-missing"="worker-record-invalid"){
 if(new TextEncoder().encode(ref.id).length>1500)return;
 const recordDigest=digest(raw),qref=getAdminDb().collection("_importWorkerQuarantine").doc(ref.id);
 await getAdminDb().runTransaction(async tx=>{const doc=await tx.get(ref);if(!doc.exists||digest(doc.data())!==recordDigest)return;
  const value={version:1,queueId:ref.id,recordDigest,code,quarantinedAt:now};
  tx.set(qref,value);
  tx.update(ref,kind==="queue"?{runnable:false}:{state:"blocked"});
 });
}
export async function drainImportWorker(clock:()=>number=Date.now):Promise<ImportWorkerDrainResult>{
 const started=clock(),deadline=started+WORKER_LIMITS.deadlineMs,now=new Date(started).toISOString();
 const value:ImportWorkerDrainResult={version:1,claimed:0,advanced:0,completed:0,blocked:0,skipped:0,archived:0,errors:0};
 const candidates=await getAdminDb().collection("_importWorkerQueue").where("runnable","==",true).where("dueAt","<=",now).orderBy("dueAt","asc").orderBy(FieldPath.documentId(),"asc").limit(20).get();
 for(const doc of candidates.docs){if(clock()>=deadline)break;
  let q;try{q=decodeWorkerQueue(doc.data(),doc.id);}catch{value.errors++;value.skipped++;await quarantine(doc.ref,doc.data(),now,"queue");continue;}
  let held;try{held=await acquireImportLease(q.ownerUid,q.accountId,q.jobId,"automatic",new Date(clock()).toISOString());}catch(e){if(e instanceof QueueJobBindingRefusal){value.blocked++;value.errors++;await quarantine(doc.ref,doc.data(),new Date(clock()).toISOString(),"queue");continue;}if(e instanceof JobHandoffRefusal){value.blocked++;value.errors++;await blockImportWorkerCandidate(q,"worker-record-invalid",new Date(clock()).toISOString(),"worker-binding-mismatch");continue;}if(e instanceof WorkerControlRefusal){if(e.code==="worker-busy")value.skipped++;else{value.blocked++;value.errors++;if(e.code==="invalid-job")await quarantine(doc.ref,doc.data(),new Date(clock()).toISOString(),"queue","worker-job-missing");}continue;}throw e;}
  if("terminal" in held){value.skipped++;continue;}
  value.claimed=1;let error:unknown;
  try{const job=await resumeImportJobWithLease(held);value.advanced=Number(job.prepared>held.beforePrepared||job.processed>held.beforeProcessed) as 0|1;value.completed=Number(job.state==="completed") as 0|1;}
  catch(e){error=e;value.errors++;if(e instanceof WorkerControlRefusal&&e.code!=="worker-busy")value.blocked++;}
  finally{await releaseImportLease(held,error,new Date(clock()).toISOString());}
  break;
 }
 if(clock()<deadline){const cleanups=await getAdminDb().collection("_importSourceCleanup").where("state","==","pending").where("dueAt","<=",new Date(clock()).toISOString()).orderBy("dueAt","asc").orderBy(FieldPath.documentId(),"asc").limit(2).get();
  for(const doc of cleanups.docs){if(clock()>=deadline)break;try{const c=decodeSourceCleanup(doc.data(),doc.id);value.archived+=Number(await processImportSourceCleanup(c,new Date(clock()).toISOString()));}catch{value.errors++;await quarantine(doc.ref,doc.data(),new Date(clock()).toISOString(),"cleanup");}}
 }
 return value;
}
const response=(value:unknown,status:number)=>Response.json(value,{status,headers:{"Cache-Control":"no-store"}});
/** Injectable route boundary: authentication/config/body checks precede the first
 * drain call, including the first database read. */
export async function handleImportWorkerPost(request:Request,drain:()=>Promise<ImportWorkerDrainResult>=drainImportWorker,config:WorkerConfiguration=process.env):Promise<Response>{
 if(!importWorkerEnabled(config))return response({ok:false,code:"worker-unavailable"},503);
 const supplied=request.headers.get("authorization"),expected=`Bearer ${config.IMPORT_WORKER_SECRET!}`;
 if(typeof supplied!=="string"||supplied.length!==expected.length||!/^Bearer [a-fA-F0-9]+$/.test(supplied)||!timingSafeEqual(Buffer.from(supplied,"utf8"),Buffer.from(expected,"utf8")))return response({ok:false,code:"unauthenticated"},401);
 if(request.method!=="POST"||new URL(request.url).search)return response({ok:false,code:"worker-request-invalid"},400);
 const declared=request.headers.get("content-length");if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>1024))return response({ok:false,code:"worker-request-invalid"},400);
 try{const reader=request.body?.getReader();let bytes=0;const chunks:Uint8Array[]=[];if(reader){while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.length;if(bytes>1024){await reader.cancel();return response({ok:false,code:"worker-request-invalid"},400);}chunks.push(part.value);}}
  const body=new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks));if(body.trim()!==""&&!exactObject(JSON.parse(body),[]))return response({ok:false,code:"worker-request-invalid"},400);
 }catch{return response({ok:false,code:"worker-request-invalid"},400);}
 try{return response(await drain(),200);}catch{return response({ok:false,code:"worker-unavailable"},503);}
}
export type {WorkerResult};
