import {hasOnlyKeys,inspectBoundedJson,isPlainRecord,PHASE_2_RUNTIME_LIMITS} from './contract-runtime.ts';
import {decodeImportMappingDraft,type ImportMappingDraft} from './mapping-draft.ts';
import {applyImportMappingReviewCommand,reviewImportMappingReviewState,type ImportMappingReviewState,type ImportMappingReviewStateReport,type ImportMappingReviewTransition} from './mapping-review-state.ts';
import {decodeImportMappingDraftEdit,type ImportMappingDraftEdit,type ImportMappingConfirmationRequest} from './mapping-workflow.ts';
import {decodeImportSessionRequest} from './session-contract.ts';
import type {ImportSessionReviewResult} from './session-review-contract.ts';
import type {MappingConfirmation} from './provenance.ts';
import type {RetainedImportSource} from './retained-source.ts';
import {PHASE_3_WORKFLOW_LIMITS as L} from './workflow-contract.ts';

export const IMPORT_REVIEW_BATCH_LIMITS={edits:64,confirmations:256} as const;
interface ReviewBatchBinding {version:1;accountId:string;sessionId:string;expectedRevision:number;artifactDigest:string;structuralSchemaFingerprint:string}
export type ImportReviewEditBatch=ReviewBatchBinding&{kind:'edits';edits:readonly ImportMappingDraftEdit[]};
export type ImportReviewConfirmationBatch=ReviewBatchBinding&{kind:'confirmations';draft:ImportMappingDraft;requests:readonly ImportMappingConfirmationRequest[]};
export type ImportReviewBatchRequest=ImportReviewEditBatch|ImportReviewConfirmationBatch;
const DIGEST=/^[a-f0-9]{64}$/;
const KINDS=new Set(['mapping','timezone','currency','action-semantics','fee-semantics','date-format','external-identifier','financial-allocation']);
const invalid=()=>({ok:false as const,code:'session-request-invalid' as const});
const stale=(currentRevision:number)=>({ok:false as const,code:'stale-revision' as const,currentRevision});
const bytes=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value)).byteLength;
function exact(value:unknown,keys:readonly string[]):value is Record<string,unknown>{return isPlainRecord(value)&&hasOnlyKeys(value,keys)&&keys.every(key=>Object.hasOwn(value,key));}
/** Object-key order is not semantic; ordered mapping/transform arrays remain ordered. */
export function canonicalReviewBatchValue(value:unknown):string{const normalized=(item:unknown):unknown=>Array.isArray(item)?item.map(normalized):item&&typeof item==='object'?Object.fromEntries(Object.keys(item).sort().map(key=>[key,normalized((item as Record<string,unknown>)[key])])):item;return JSON.stringify(normalized(value));}
const requestMeaning=(r:ImportMappingConfirmationRequest|MappingConfirmation)=>({version:r.version,confirmationRef:r.confirmationRef,kind:r.kind,target:r.target,context:r.context,schemaFingerprint:r.schemaFingerprint,mappingDigest:r.mappingDigest,mappingRevision:r.mappingRevision,acceptedValue:r.acceptedValue});
export function sameBatchReviewRequest(a:ImportMappingConfirmationRequest|MappingConfirmation,b:ImportMappingConfirmationRequest|MappingConfirmation):boolean{return canonicalReviewBatchValue(requestMeaning(a))===canonicalReviewBatchValue(requestMeaning(b));}
function requestsEqual(a:readonly ImportMappingConfirmationRequest[],b:readonly ImportMappingConfirmationRequest[]):boolean{return a.length===b.length&&a.every(request=>b.some(other=>sameBatchReviewRequest(request,other)));}
export function pendingBatchReviewRequests(report:ImportMappingReviewStateReport):readonly ImportMappingConfirmationRequest[]{return report.review.evaluation.confirmationRequests.filter(request=>!report.review.confirmations.some(confirmation=>sameBatchReviewRequest(request,confirmation)));}
function semantic(report:ImportMappingReviewStateReport):string{return canonicalReviewBatchValue([report.state.draft,report.review.evaluation.mappingDigest,report.review.evaluation.mappingRevision,report.review.evaluation.confirmationRequests]);}
export function decodeImportReviewBatchRequest(input:unknown,expectedKind:'edits'|'confirmations'):ImportSessionReviewResult<ImportReviewBatchRequest>{
 try{
  if(expectedKind!=='edits'&&expectedKind!=='confirmations')return invalid();
  const issue=inspectBoundedJson(input);if(issue)return {ok:false,code:issue.code==='resource-limit'?'session-resource-limit':'session-request-invalid'};
  const keys=['version','accountId','sessionId','expectedRevision','artifactDigest','structuralSchemaFingerprint','kind',...(expectedKind==='edits'?['edits']:['draft','requests'])];
  if(!exact(input,keys)||input.version!==1||input.kind!==expectedKind||!Number.isSafeInteger(input.expectedRevision)||(input.expectedRevision as number)<1||typeof input.artifactDigest!=='string'||!DIGEST.test(input.artifactDigest)||typeof input.structuralSchemaFingerprint!=='string'||!DIGEST.test(input.structuralSchemaFingerprint))return invalid();
  const reference=decodeImportSessionRequest({accountId:input.accountId,sessionId:input.sessionId});if(!reference.ok)return reference;
  if(bytes(input)>L.draftDocumentBytes)return {ok:false,code:'session-resource-limit'};
  const binding={version:1 as const,...reference.value,expectedRevision:input.expectedRevision as number,artifactDigest:input.artifactDigest,structuralSchemaFingerprint:input.structuralSchemaFingerprint};
  if(expectedKind==='edits'){
   if(!Array.isArray(input.edits)||input.edits.length===0)return invalid();if(input.edits.length>IMPORT_REVIEW_BATCH_LIMITS.edits)return {ok:false,code:'session-resource-limit'};
   const edits:ImportMappingDraftEdit[]=[];for(const value of input.edits){const decoded=decodeImportMappingDraftEdit(value);if(!decoded.ok)return decoded;edits.push(decoded.value);}return {ok:true,value:{...binding,kind:'edits',edits}};
  }
  const draft=decodeImportMappingDraft(input.draft);if(!draft.ok)return draft;
  if(!Array.isArray(input.requests)||input.requests.length===0)return invalid();if(input.requests.length>IMPORT_REVIEW_BATCH_LIMITS.confirmations)return {ok:false,code:'session-resource-limit'};
  const requests:ImportMappingConfirmationRequest[]=[],refs=new Set<string>();
  for(const request of input.requests){if(!exact(request,['version','confirmationRef','kind','target','context','schemaFingerprint','mappingDigest','mappingRevision','acceptedValue'])||request.version!==1||request.context!==null||typeof request.confirmationRef!=='string'||!/^[A-Za-z0-9:_-]{1,160}$/.test(request.confirmationRef)||refs.has(request.confirmationRef)||typeof request.kind!=='string'||!KINDS.has(request.kind)||typeof request.target!=='string'||request.target.length<1||request.target.length>160||typeof request.acceptedValue!=='string'||request.acceptedValue.length>PHASE_2_RUNTIME_LIMITS.scalarLength||typeof request.schemaFingerprint!=='string'||!DIGEST.test(request.schemaFingerprint)||typeof request.mappingDigest!=='string'||!DIGEST.test(request.mappingDigest)||!Number.isSafeInteger(request.mappingRevision)||(request.mappingRevision as number)<1)return invalid();refs.add(request.confirmationRef);requests.push(request as unknown as ImportMappingConfirmationRequest);}
  return {ok:true,value:JSON.parse(JSON.stringify({...binding,kind:'confirmations',draft:draft.value,requests})) as ImportReviewConfirmationBatch};
 }catch{return invalid();}
}
/** All commands are evaluated in memory; callers persist only this final successful transition. */
export function applyImportReviewBatch(source:RetainedImportSource,state:ImportMappingReviewState,request:ImportReviewBatchRequest,confirmedAt:string):ImportSessionReviewResult<ImportMappingReviewTransition>{
 const reviewed=reviewImportMappingReviewState({version:1,source,state});if(!reviewed.ok)return reviewed;let report=reviewed.value;
 if(request.expectedRevision!==report.state.draftRevision||request.artifactDigest!==source.artifactDigest||request.structuralSchemaFingerprint!==report.state.structuralSchemaFingerprint)return stale(report.state.draftRevision);
 const initialSemantics=semantic(report),invalidated=new Set<string>();let changed=false;
 if(request.kind==='confirmations'&&(canonicalReviewBatchValue(request.draft)!==canonicalReviewBatchValue(report.state.draft)||!requestsEqual(request.requests,pendingBatchReviewRequests(report))))return stale(report.state.draftRevision);
 const remaining=request.kind==='confirmations'?[...request.requests]:[];
 const operations=request.kind==='edits'?request.edits:request.requests;
 for(const operation of operations){
  if(request.kind==='confirmations'&&(semantic(report)!==initialSemantics||!requestsEqual(remaining,pendingBatchReviewRequests(report))))return stale(report.state.draftRevision);
  const command=request.kind==='edits'?{version:1 as const,kind:'edit' as const,expectedRevision:report.state.draftRevision,edit:operation as ImportMappingDraftEdit}:{version:1 as const,kind:'confirmation' as const,expectedRevision:report.state.draftRevision,command:{version:1 as const,kind:'accept' as const,confirmationRef:(operation as ImportMappingConfirmationRequest).confirmationRef,schemaFingerprint:(operation as ImportMappingConfirmationRequest).schemaFingerprint,mappingDigest:(operation as ImportMappingConfirmationRequest).mappingDigest,mappingRevision:(operation as ImportMappingConfirmationRequest).mappingRevision}};
  const transition=applyImportMappingReviewCommand({version:1,source,state:report.state},command,request.kind==='confirmations'?confirmedAt:null);if(!transition.ok)return transition;
  if(request.kind==='confirmations'&&!transition.value.changed)return stale(report.state.draftRevision);
  report=transition.value.report;changed||=transition.value.changed;transition.value.invalidatedConfirmationRefs.forEach(ref=>invalidated.add(ref));
  if(request.kind==='confirmations'){remaining.splice(remaining.findIndex(value=>sameBatchReviewRequest(value,operation as ImportMappingConfirmationRequest)),1);if(semantic(report)!==initialSemantics||!requestsEqual(remaining,pendingBatchReviewRequests(report)))return stale(report.state.draftRevision);}
 }
 const value={version:1 as const,changed,invalidatedConfirmationRefs:[...invalidated],report};return bytes(value)>L.jobReviewBytes?{ok:false,code:'session-resource-limit'}:{ok:true,value};
}
