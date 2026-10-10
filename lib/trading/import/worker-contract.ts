import { inspectBoundedJson } from "./contract-runtime.ts";
import { digest } from "./event-identity.ts";
import { decodeListImportSessionsRequest } from "./session-contract.ts";
import { isJobId } from "./session-handoff-contract.ts";
import { encodedBytes, exactObject, isCanonicalIso, isDigest } from "./saved-mapping-contract.ts";

export const WORKER_LIMITS={requestBytes:8192,queueBytes:8192,lockBytes:2048,cleanupBytes:4096,leaseMs:90_000,slots:4,candidates:20,deadlineMs:45_000} as const;
export const WORKER_CODES=["financial-writes-disabled","financial-group-invalidated","worker-request-invalid","worker-resource-limit","worker-record-invalid","worker-busy","worker-lease-lost","worker-stale-control","worker-account-context-changed","worker-unavailable","worker-retry-exhausted","source-archive-invalid","source-archive-conflict","identity-coverage-required","account-inactive","account-not-found","invalid-plan","invalid-job","invalid-job-state","identity-collision","financial-conflict","invalid-index","resource-limit","storage-unavailable","session-not-found","stale-revision","handoff-incomplete","job-plan-conflict","unauthenticated"] as const;
export type WorkerCode=typeof WORKER_CODES[number];
export type WorkerResult<T>={ok:true;value:T}|{ok:false;code:WorkerCode;currentRevision?:number};
export class WorkerControlRefusal extends Error {readonly code:WorkerCode;readonly currentRevision?:number;constructor(code:WorkerCode,currentRevision?:number){super(code==="account-not-found"?"The destination account is unavailable.":code);this.code=code;this.currentRevision=currentRevision;}}
export function workerFail(code:WorkerCode,currentRevision?:number):never{throw new WorkerControlRefusal(code,currentRevision);}
export async function workerSafe<T>(work:()=>Promise<T>):Promise<WorkerResult<T>> {try{return {ok:true,value:await work()};}catch(e){return e instanceof WorkerControlRefusal?{ok:false,code:e.code,...(e.currentRevision!==undefined?{currentRevision:e.currentRevision}:{})}:{ok:false,code:"worker-unavailable"};}}
export const workerId=(v:unknown):v is string=>typeof v==="string"&&v.length<=256&&decodeListImportSessionsRequest({accountId:v}).ok;
export const workerUid=(v:unknown):v is string=>workerId(v)&&v.length<=128;
export const workerInteger=(v:unknown,min=0,max=Number.MAX_SAFE_INTEGER):v is number=>Number.isSafeInteger(v)&&(v as number)>=min&&(v as number)<=max;
export const workerCode=(v:unknown):v is WorkerCode=>typeof v==="string"&&(WORKER_CODES as readonly string[]).includes(v);
export const safeWorkerCode=(v:unknown):WorkerCode|null=>v===null?null:workerCode(v)?v:"worker-unavailable";
export function nextWorkerCounter(v:number):number{if(!workerInteger(v)||v===Number.MAX_SAFE_INTEGER)workerFail("worker-resource-limit");return v+1;}
export function workerBound(v:unknown,max:number,code:WorkerCode="worker-record-invalid"){const issue=inspectBoundedJson(v);if(issue)workerFail(issue.code==="resource-limit"?"worker-resource-limit":code);if(encodedBytes(v)>max)workerFail("worker-resource-limit");}
export type QueueState="queued"|"running"|"paused"|"blocked"|"completed"|"failed";
export interface WorkerLease {token:string;kind:"automatic"|"manual";expiresAt:string;slot:number}
export interface ImportWorkerQueue {version:1;ownerUid:string;accountId:string;jobId:string;planDigest:string;expected:number;accountContextDigest:string;origin:"generic-approved"|"legacy-approved"|"legacy-resume";mode:"automatic"|"manual";state:QueueState;runnable:boolean;dueAt:string|null;revision:number;fence:number;lease:WorkerLease|null;consecutiveFailures:number;lastFailureCode:WorkerCode|null;createdAt:string;updatedAt:string}
export interface WorkerLock {version:1;ownerUid:string;accountId:string;jobId:string;queueId:string;token:string;fence:number;expiresAt:string}
export interface ImportSourceCleanup {version:1;ownerUid:string;accountId:string;sessionId:string;jobId:string;dueAt:string;attempts:number;state:"pending"|"blocked";createdAt:string;updatedAt:string;lastFailureCode:WorkerCode|null}
export const workerQueueId=(uid:string,jobId:string)=>digest(["vertsai.import.worker",1,uid,jobId]);
export const workerAccountId=(accountId:string)=>digest(["vertsai.import.worker-account",1,accountId]);
export const sourceCleanupId=(uid:string,sessionId:string)=>digest(["vertsai.import.source-cleanup",1,uid,sessionId]);
export const isWorkerToken=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
export function decodeWorkerQueue(v:unknown,id?:string):ImportWorkerQueue {
 workerBound(v,WORKER_LIMITS.queueBytes);
 if(!exactObject(v,["version","ownerUid","accountId","jobId","planDigest","expected","accountContextDigest","origin","mode","state","runnable","dueAt","revision","fence","lease","consecutiveFailures","lastFailureCode","createdAt","updatedAt"])||v.version!==1||!workerUid(v.ownerUid)||!workerId(v.accountId)||!isJobId(v.jobId)||![v.planDigest,v.accountContextDigest].every(isDigest)||!workerInteger(v.expected,1,2000)||!["generic-approved","legacy-approved","legacy-resume"].includes(v.origin as string)||!["automatic","manual"].includes(v.mode as string)||!["queued","running","paused","blocked","completed","failed"].includes(v.state as string)||!workerInteger(v.revision,1)||!workerInteger(v.fence)||!workerInteger(v.consecutiveFailures,0,8)||v.lastFailureCode!==null&&!workerCode(v.lastFailureCode)||!isCanonicalIso(v.createdAt)||!isCanonicalIso(v.updatedAt)||v.updatedAt<v.createdAt||id!==undefined&&workerQueueId(v.ownerUid,v.jobId)!==id)workerFail("worker-record-invalid");
 if(v.lease!==null&&(!exactObject(v.lease,["token","kind","expiresAt","slot"])||!isWorkerToken(v.lease.token)||!["automatic","manual"].includes(v.lease.kind as string)||!isCanonicalIso(v.lease.expiresAt)||!workerInteger(v.lease.slot,0,3)))workerFail("worker-record-invalid");
 if(v.lease!==null&&!workerInteger(v.fence,1))workerFail("worker-record-invalid");
 const running=v.state==="running",runnable=v.mode==="automatic"&&(v.state==="queued"||running);
 if((v.lease!==null)!==running||v.runnable!==runnable||(runnable?!isCanonicalIso(v.dueAt):v.dueAt!==null))workerFail("worker-record-invalid");
 if(running&&v.mode==="automatic"&&v.dueAt!==(v.lease as unknown as WorkerLease).expiresAt)workerFail("worker-record-invalid");
 return structuredClone(v) as unknown as ImportWorkerQueue;
}
export function decodeWorkerLock(v:unknown):WorkerLock {
 workerBound(v,WORKER_LIMITS.lockBytes);
 if(!exactObject(v,["version","ownerUid","accountId","jobId","queueId","token","fence","expiresAt"])||v.version!==1||!workerUid(v.ownerUid)||!workerId(v.accountId)||!isJobId(v.jobId)||!isDigest(v.queueId)||v.queueId!==workerQueueId(v.ownerUid,v.jobId)||!isWorkerToken(v.token)||!workerInteger(v.fence,1)||!isCanonicalIso(v.expiresAt))workerFail("worker-record-invalid");
 return structuredClone(v) as unknown as WorkerLock;
}
export function decodeSourceCleanup(v:unknown,id?:string):ImportSourceCleanup {
 workerBound(v,WORKER_LIMITS.cleanupBytes);
 if(!exactObject(v,["version","ownerUid","accountId","sessionId","jobId","dueAt","attempts","state","createdAt","updatedAt","lastFailureCode"])||v.version!==1||!workerUid(v.ownerUid)||!workerId(v.accountId)||!isDigest(v.sessionId)||!isJobId(v.jobId)||!isCanonicalIso(v.dueAt)||!workerInteger(v.attempts,0,8)||!["pending","blocked"].includes(v.state as string)||!isCanonicalIso(v.createdAt)||!isCanonicalIso(v.updatedAt)||v.updatedAt<v.createdAt||v.lastFailureCode!==null&&!workerCode(v.lastFailureCode)||id!==undefined&&sourceCleanupId(v.ownerUid,v.sessionId)!==id)workerFail("worker-record-invalid");
 return structuredClone(v) as unknown as ImportSourceCleanup;
}
export function decodeWorkerRequest<T>(v:unknown,keys:readonly string[]):T {
 workerBound(v,WORKER_LIMITS.requestBytes,"worker-request-invalid");
 if(!exactObject(v,keys)||v.version!==1||keys.includes("accountId")&&!workerId(v.accountId)||keys.includes("jobId")&&!isJobId(v.jobId))workerFail("worker-request-invalid");
 return structuredClone(v) as T;
}
