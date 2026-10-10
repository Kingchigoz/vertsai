import "server-only";
import { getAdminDb } from "@/lib/firestore/admin";
import { jobIdentity } from "./import-jobs";
import { digest } from "@/lib/trading/import/event-identity";
import { inspectBoundedJson } from "@/lib/trading/import/contract-runtime";
import { validateWork,shardImportPlan,IMPORT_BUDGET,type ImportWorkItem,type ImportJob,type ImportPlanShard } from "@/lib/trading/import/jobs";
import { exactObject,encodedBytes,isCanonicalIso,isDigest } from "@/lib/trading/import/saved-mapping-contract";
import { isJobId,HANDOFF_LIMITS,type HandoffFailureCode } from "@/lib/trading/import/session-handoff-contract";

export class JobHandoffRefusal extends Error {constructor(readonly code:HandoffFailureCode|"session-resource-limit"){super(code);}}
function refuse(code:HandoffFailureCode|"session-resource-limit"):never{throw new JobHandoffRefusal(code);}
export function validateHandoffJob(value:unknown,accountId:string):ImportJob{
  const issue=inspectBoundedJson(value);if(issue)refuse(issue.code==="resource-limit"?"session-resource-limit":"handoff-record-invalid");
  if(!value||typeof value!=="object"||Array.isArray(value))refuse("handoff-record-invalid");
  const v=value as Record<string,unknown>;
  const ints=["expected","planShards","prepared","processed","committed","duplicates","attempts"] as const;
  if(v.version!==1||v.accountId!==accountId||!isDigest(v.planDigest)||!ints.every(k=>Number.isSafeInteger(v[k])&&(v[k] as number)>=0)||!(v.expected as number)|| (v.expected as number)>IMPORT_BUDGET.items||!(v.planShards as number)||(v.planShards as number)>16||!isCanonicalIso(v.startedAt)||!isCanonicalIso(v.updatedAt)||v.updatedAt<v.startedAt||!['preparing','ready','applying','retryable-failure','failed','completed'].includes(v.state as string)||v.failureCode!==null&&(typeof v.failureCode!=="string"||v.failureCode.length>512))refuse("handoff-record-invalid");
  const job=structuredClone(v) as unknown as ImportJob;
  if(job.processed>job.prepared||job.prepared>job.expected||job.committed+job.duplicates!==job.processed||job.state==="preparing"&&job.processed!==0||["ready","applying","retryable-failure","completed"].includes(job.state)&&job.prepared!==job.expected||job.state==="completed"&&(job.processed!==job.expected||!isCanonicalIso(job.completedAt))||job.state!=="completed"&&job.completedAt!==null||job.completedAt!==null&&(job.completedAt<job.startedAt||job.completedAt>job.updatedAt))refuse("handoff-record-invalid");
  return job;
}
export async function readHandoffJobPlan(tx:FirebaseFirestore.Transaction,uid:string,accountId:string,id:string){
  if(!isJobId(id))refuse("handoff-record-invalid");
  const ref=getAdminDb().collection("users").doc(uid).collection("imports").doc(id);
  const root=await tx.get(ref),plans=await tx.get(ref.collection("plan").limit(17));
  if(!root.exists){return {ref,job:null,work:[] as ImportWorkItem[],plans};}
  const job=validateHandoffJob(root.data(),accountId);
  if(plans.size!==job.planShards)refuse(plans.size<job.planShards?"handoff-incomplete":"job-plan-conflict");
  const work:ImportWorkItem[]=[];
  for(let i=0;i<plans.size;i++){
    const doc=plans.docs[i]!,v=doc.data();if(doc.id!==String(i).padStart(4,"0")||!exactObject(v,["version","start","items"])||v.version!==1||v.start!==work.length||!Array.isArray(v.items)||!v.items.length)refuse("job-plan-conflict");
    if(encodedBytes(v)>IMPORT_BUDGET.planShardBytes)refuse("session-resource-limit");work.push(...v.items as ImportWorkItem[]);
  }
  try{validateWork(work,accountId);}catch{refuse("job-plan-conflict");}
  if(work.length!==job.expected||digest(work)!==job.planDigest||jobIdentity(accountId,work)!==id)refuse("job-plan-conflict");
  return {ref,job,work,plans};
}
export async function prepareHandoffJobWrites(tx:FirebaseFirestore.Transaction,uid:string,accountId:string,work:readonly ImportWorkItem[],now:string){
  try{validateWork(work,accountId);}catch{refuse("session-resource-limit");}
  const id=jobIdentity(accountId,work),shards=shardImportPlan(work);
  let held:Awaited<ReturnType<typeof readHandoffJobPlan>>;
  try{held=await readHandoffJobPlan(tx,uid,accountId,id);}catch(e){if(e instanceof JobHandoffRefusal&&e.code==="handoff-incomplete")refuse("job-plan-conflict");throw e;}
  if(shards.length>HANDOFF_LIMITS.planShards)refuse("session-resource-limit");
  if(held.job){if(digest(held.work)!==digest(work)||held.job.planShards!==shards.length)refuse("job-plan-conflict");return {id,job:held.job,writes:[] as {ref:FirebaseFirestore.DocumentReference;data:ImportJob|ImportPlanShard}[]};}
  if(held.plans.size)refuse("job-plan-conflict");
  const job:ImportJob={version:1,accountId,planDigest:digest(work),planShards:shards.length,expected:work.length,prepared:0,processed:0,committed:0,duplicates:0,state:"preparing",attempts:0,failureCode:null,startedAt:now,updatedAt:now,completedAt:null};
  return {id,job,writes:[{ref:held.ref,data:job},...shards.map((data,i)=>({ref:held.ref.collection("plan").doc(String(i).padStart(4,"0")),data}))]};
}
