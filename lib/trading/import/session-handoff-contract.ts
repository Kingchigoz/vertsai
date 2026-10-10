import { digest } from "./event-identity.ts";
import { genericWorkflowContextDigest } from "./generic-provenance.ts";
import type { GenericImportHandoffCandidate } from "./preview-approval.ts";
import { decodeGenericImportPreviewReceipt, type GenericImportPreviewReceipt, type ImportSessionPreviewResult } from "./session-preview-contract.ts";
import { decodeImportSessionRequest, type ImportSessionFailure } from "./session-contract.ts";
import { decodeImportWorkflowContext, type ImportWorkflowAcknowledgment } from "./workflow-contract.ts";
import { inspectBoundedJson } from "./contract-runtime.ts";
import { exactObject,encodedBytes,isCanonicalIso,isDigest,validSavedReference,type SavedMappingReference } from "./saved-mapping-contract.ts";
import type { JobState } from "./jobs.ts";

export const HANDOFF_LIMITS={recordBytes:600_000,viewBytes:8_192,transactionBytes:8_000_000,transactionWrites:32,planShards:16} as const;
export function handoffPublicationWithinBudget(writes:readonly {path:string;data:unknown}[]):boolean {return !inspectBoundedJson(writes)&&writes.length<=HANDOFF_LIMITS.transactionWrites&&encodedBytes(writes)<=HANDOFF_LIMITS.transactionBytes;}
export function handoffPayloadWithinBudget(v:unknown,kind:"record"|"view"):boolean{return !inspectBoundedJson(v)&&encodedBytes(kind==="record"?{version:1,payload:v}:v)<=(kind==="record"?HANDOFF_LIMITS.recordBytes:HANDOFF_LIMITS.viewBytes);}
export type HandoffFailureCode="handoff-request-invalid"|"handoff-version-unsupported"|"handoff-record-invalid"|"handoff-incomplete"|"preview-approval-blocked"|"job-plan-conflict"|"financial-writes-disabled";
export type HandoffResult<T>={ok:true;value:T}|ImportSessionFailure|Exclude<ImportSessionPreviewResult<never>,{ok:true}>|{ok:false;code:HandoffFailureCode};
export const isJobId=(v:unknown):v is string=>typeof v==="string"&&/^job-[a-f0-9]{64}$/.test(v);
export interface ApproveImportSessionRequest{version:1;accountId:string;sessionId:string;expectedRevision:number;previewDigest:string;acknowledgeSourceCharacteristics:true;financialAcknowledgment?:FinancialAcknowledgmentRequest}
export interface FinancialAcknowledgmentRequest{version:1;financialSummaryDigest:string;confirmed:true}
export interface DurableFinancialAcknowledgment extends FinancialAcknowledgmentRequest{ownerUid:string;accountId:string;sessionId:string;draftRevision:number;previewDigest:string;confirmedAt:string}
export function validFinancialAcknowledgmentRequest(v:unknown):v is FinancialAcknowledgmentRequest{return exactObject(v,["version","financialSummaryDigest","confirmed"])&&v.version===1&&isDigest(v.financialSummaryDigest)&&v.confirmed===true;}
export interface ReadHandoffRequest{version:1;accountId:string;sessionId:string}
interface HandoffRecordBase{version:1|2;candidate:Omit<GenericImportHandoffCandidate,"work">;receipt:GenericImportPreviewReceipt;duplicateSnapshotDigest:string;jobId:string;phase1PlanDigest:string;workCount:number;planShardCount:number;acknowledgment:ImportWorkflowAcknowledgment;selectedTemplate:SavedMappingReference|null;approvedAt:string;handoffDigest:string}
export type ImportSessionHandoffRecord=HandoffRecordBase & ({version:1}|{version:2;financialAcknowledgment:DurableFinancialAcknowledgment;financialSummaryDigest:string});
interface HandoffViewBase{version:1|2;accountId:string;sessionId:string;state:"job-linked";draftRevision:number;previewDigest:string;jobId:string;jobState:JobState;expected:number;prepared:number;processed:number;committed:number;duplicates:number;approvedAt:string}
export type ImportSessionHandoffView=HandoffViewBase & ({version:1}|{version:2;receipt:Extract<GenericImportPreviewReceipt,{version:2}>;financialAcknowledgment:DurableFinancialAcknowledgment;financialSummaryDigest:string});
function request<T>(v:unknown,approve:boolean):HandoffResult<T>{try{
  const issue=inspectBoundedJson(v);if(issue)return {ok:false,code:issue.code==="resource-limit"?"session-resource-limit":"handoff-request-invalid"};
  const financial=approve&&typeof v==="object"&&v!==null&&Object.hasOwn(v,"financialAcknowledgment");
  if(!exactObject(v,approve?["version","accountId","sessionId","expectedRevision","previewDigest","acknowledgeSourceCharacteristics",...(financial?["financialAcknowledgment"]:[])]:["version","accountId","sessionId"])||financial&&!validFinancialAcknowledgmentRequest(v.financialAcknowledgment))return {ok:false,code:"handoff-request-invalid"};
  if(v.version!==1)return {ok:false,code:Number.isSafeInteger(v.version)?"handoff-version-unsupported":"handoff-request-invalid"};
  if(!decodeImportSessionRequest({accountId:v.accountId,sessionId:v.sessionId}).ok || approve&&(!Number.isSafeInteger(v.expectedRevision)||(v.expectedRevision as number)<1||!isDigest(v.previewDigest)||v.acknowledgeSourceCharacteristics!==true))return {ok:false,code:"handoff-request-invalid"};
  return {ok:true,value:structuredClone(v) as T};
}catch{return {ok:false,code:"handoff-request-invalid"};}}
export const decodeApproveImportSessionRequest=(v:unknown)=>request<ApproveImportSessionRequest>(v,true);
export const decodeReadImportSessionHandoffRequest=(v:unknown)=>request<ReadHandoffRequest>(v,false);
export function validWorkflowAcknowledgment(v:unknown):v is ImportWorkflowAcknowledgment{
  return exactObject(v,["version","kind","sessionId","ownerUid","accountId","draftRevision","artifactDigest","structuralSchemaFingerprint","mappingDigest","mappingRevision","accountContextDigest","context","confirmedAt"])&&v.version===1&&v.kind==="source-characteristics"&&decodeImportSessionRequest({accountId:v.accountId,sessionId:v.sessionId}).ok&&typeof v.ownerUid==="string"&&v.ownerUid.length<=128&&decodeImportSessionRequest({accountId:v.ownerUid,sessionId:v.sessionId}).ok&&Number.isSafeInteger(v.draftRevision)&&(v.draftRevision as number)>0&&Number.isSafeInteger(v.mappingRevision)&&(v.mappingRevision as number)>0&&[v.artifactDigest,v.structuralSchemaFingerprint,v.mappingDigest,v.accountContextDigest].every(isDigest)&&decodeImportWorkflowContext(v.context).ok&&isCanonicalIso(v.confirmedAt);
}
export function importSessionHandoffDigest(v:Omit<ImportSessionHandoffRecord,"handoffDigest">):string{return digest(["vertsai.import.session-handoff",v.version,v]);}
export function decodeImportSessionHandoffRecord(v:unknown):HandoffResult<ImportSessionHandoffRecord>{try{
  const issue=inspectBoundedJson(v);if(issue)return {ok:false,code:issue.code==="resource-limit"?"session-resource-limit":"handoff-record-invalid"};
  if(!handoffPayloadWithinBudget(v,"record"))return {ok:false,code:"session-resource-limit"};
  const financial=typeof v==="object"&&v!==null&&"version" in v&&v.version===2;
  if(!exactObject(v,["version","candidate","receipt","duplicateSnapshotDigest","jobId","phase1PlanDigest","workCount","planShardCount","acknowledgment","selectedTemplate","approvedAt","handoffDigest",...(financial?["financialAcknowledgment","financialSummaryDigest"]:[])])||![1,2].includes(v.version as number)||!isDigest(v.duplicateSnapshotDigest)||!isJobId(v.jobId)||!isDigest(v.phase1PlanDigest)||!isDigest(v.handoffDigest)||!Number.isSafeInteger(v.workCount)||(v.workCount as number)<1||(v.workCount as number)>2000||!Number.isSafeInteger(v.planShardCount)||(v.planShardCount as number)<1||(v.planShardCount as number)>16||!validWorkflowAcknowledgment(v.acknowledgment)||!validSavedReference(v.selectedTemplate)||!isCanonicalIso(v.approvedAt))return {ok:false,code:"handoff-record-invalid"};
  const candidateKeys=["version","ownerUid","accountId","sessionId","draftRevision","previewDigest","evidenceDigest","artifactDigest","retainedDigest","structuralSchemaFingerprint","mappingDigest","mappingRevision","confirmationDigest","workflowContextDigest","accountContextDigest","normalizedPlanDigest",...(financial?["financialSummaryDigest"]:[])];
  if(!exactObject(v.candidate,candidateKeys))return {ok:false,code:"handoff-record-invalid"};
  const c=v.candidate,ack=v.acknowledgment;
  const checked=decodeGenericImportPreviewReceipt(v.receipt);if(!checked.ok)return {ok:false,code:"handoff-record-invalid"};
  const receipt=checked.value,ownerUid=receipt.ownerUid;
  if(c.version!==v.version||receipt.version!==v.version||c.ownerUid!==ownerUid||!isDigest(c.previewDigest)||!isDigest(c.evidenceDigest)||receipt.importEligibility!=="confirmable"||v.phase1PlanDigest===c.normalizedPlanDigest)return {ok:false,code:"handoff-record-invalid"};
  for(const key of candidateKeys.filter(k=>!["previewDigest","evidenceDigest"].includes(k)))if(c[key]!== (receipt as unknown as Record<string,unknown>)[key])return {ok:false,code:"handoff-record-invalid"};
  for(const key of ["ownerUid","accountId","sessionId","draftRevision","artifactDigest","structuralSchemaFingerprint","mappingDigest","mappingRevision","accountContextDigest"] as const)if(ack[key]!==receipt[key])return {ok:false,code:"handoff-record-invalid"};
  if(genericWorkflowContextDigest(ack.context)!==receipt.workflowContextDigest||ack.confirmedAt!==v.approvedAt||v.approvedAt<receipt.builtAt||(v.workCount as number)>receipt.counts.reconstructedTrades)return {ok:false,code:"handoff-record-invalid"};
  if(financial){
    const fa=v.financialAcknowledgment;
    if(receipt.evaluatorVersion!==2||!exactObject(fa,["version","financialSummaryDigest","confirmed","ownerUid","accountId","sessionId","draftRevision","previewDigest","confirmedAt"])||!validFinancialAcknowledgmentRequest({version:fa.version,financialSummaryDigest:fa.financialSummaryDigest,confirmed:fa.confirmed})||fa.financialSummaryDigest!==receipt.financialSummaryDigest||v.financialSummaryDigest!==receipt.financialSummaryDigest||fa.ownerUid!==receipt.ownerUid||fa.accountId!==receipt.accountId||fa.sessionId!==receipt.sessionId||fa.draftRevision!==receipt.draftRevision||fa.previewDigest!==c.previewDigest||fa.confirmedAt!==v.approvedAt)return {ok:false,code:"handoff-record-invalid"};
  }
  const {handoffDigest,...binding}=v;if(importSessionHandoffDigest(binding as unknown as Omit<ImportSessionHandoffRecord,"handoffDigest">)!==handoffDigest)return {ok:false,code:"handoff-record-invalid"};
  return {ok:true,value:structuredClone(v) as unknown as ImportSessionHandoffRecord};
}catch{return {ok:false,code:"handoff-record-invalid"};}}
export function decodeImportSessionHandoffView(v:unknown):HandoffResult<ImportSessionHandoffView>{try{
  const issue=inspectBoundedJson(v);if(issue)return {ok:false,code:issue.code==="resource-limit"?"session-resource-limit":"handoff-record-invalid"};
  if(!handoffPayloadWithinBudget(v,"view"))return {ok:false,code:"session-resource-limit"};
  const financial=typeof v==="object"&&v!==null&&"version" in v&&v.version===2;
  if(!exactObject(v,["version","accountId","sessionId","state","draftRevision","previewDigest","jobId","jobState","expected","prepared","processed","committed","duplicates","approvedAt",...(financial?["receipt","financialAcknowledgment","financialSummaryDigest"]:[])])||![1,2].includes(v.version as number)||!decodeImportSessionRequest({accountId:v.accountId,sessionId:v.sessionId}).ok||v.state!=="job-linked"||!Number.isSafeInteger(v.draftRevision)||(v.draftRevision as number)<1||!isDigest(v.previewDigest)||!isJobId(v.jobId)||!["preparing","ready","applying","retryable-failure","failed","completed"].includes(v.jobState as string)||!isCanonicalIso(v.approvedAt)||!["expected","prepared","processed","committed","duplicates"].every(k=>Number.isSafeInteger(v[k])&&(v[k] as number)>=0)||(v.expected as number)<1||(v.expected as number)>2000||(v.processed as number)>(v.prepared as number)||(v.prepared as number)>(v.expected as number)||(v.committed as number)+(v.duplicates as number)!==v.processed||v.jobState==="preparing"&&v.processed!==0||["ready","applying","retryable-failure","completed"].includes(v.jobState as string)&&v.prepared!==v.expected||v.jobState==="completed"&&v.processed!==v.expected)return {ok:false,code:"handoff-record-invalid"};
  if(financial){const checked=decodeGenericImportPreviewReceipt(v.receipt),fa=v.financialAcknowledgment;if(!checked.ok||checked.value.version!==2||!exactObject(fa,["version","financialSummaryDigest","confirmed","ownerUid","accountId","sessionId","draftRevision","previewDigest","confirmedAt"])||!validFinancialAcknowledgmentRequest({version:fa.version,financialSummaryDigest:fa.financialSummaryDigest,confirmed:fa.confirmed})||v.financialSummaryDigest!==checked.value.financialSummaryDigest||fa.financialSummaryDigest!==v.financialSummaryDigest||fa.ownerUid!==checked.value.ownerUid||fa.accountId!==v.accountId||fa.sessionId!==v.sessionId||fa.draftRevision!==v.draftRevision||fa.previewDigest!==v.previewDigest||fa.confirmedAt!==v.approvedAt||checked.value.accountId!==v.accountId||checked.value.sessionId!==v.sessionId||checked.value.draftRevision!==v.draftRevision)return {ok:false,code:"handoff-record-invalid"};}
  return {ok:true,value:structuredClone(v) as unknown as ImportSessionHandoffView};
}catch{return {ok:false,code:"handoff-record-invalid"};}}
