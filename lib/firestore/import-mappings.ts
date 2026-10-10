import {children} from "./import-session-internals";
import {clearEnrichmentChildren} from "./import-session-internals";
import "server-only";
import { getAdminDb } from "@/lib/firestore/admin";
import { digest } from "@/lib/trading/import/event-identity";
import { evaluateImportMappingDraft } from "@/lib/trading/import/mapping-workflow";
import { reviewImportMappingReviewState } from "@/lib/trading/import/mapping-review-state";
import { PHASE_3_WORKFLOW_LIMITS as L } from "@/lib/trading/import/workflow-contract";
import { decodeSaveImportMappingRequest,decodeReadImportMappingRequest,decodeListImportMappingsRequest,decodeRemoveImportMappingRequest,decodeApplyImportMappingRequest,decodeSavedMappingRecord,decodeSavedMappingSummary,savedMappingIdentity,savedMappingListWithinBudget,SAVED_MAPPING_LIMITS, type MappingResult,type MappingFailureCode,type SavedMappingRecord,type SavedMappingSummary,type SavedMappingView,type SavedMappingReference } from "@/lib/trading/import/saved-mapping-contract";
import type { ImportSessionReviewView } from "@/lib/trading/import/session-review-contract";
import { uidCheck,refs,account,owned,load,inventory,bounded,detached,Refusal,PreviewRefusal,fail } from "./import-session-internals";

class MappingRefusal extends Error { constructor(readonly result:Exclude<MappingResult<never>,{ok:true}>){super(result.code);} }
function take<T>(v:MappingResult<T>):T {if(!v.ok)throw new MappingRefusal(v);return v.value;}
function refuse(code:MappingFailureCode):never {throw new MappingRefusal({ok:false,code});}
async function safe<T>(work:()=>Promise<T>):Promise<MappingResult<T>>{try{return {ok:true,value:detached(await work())};}catch(e){return e instanceof MappingRefusal||e instanceof Refusal||e instanceof PreviewRefusal?e.result:{ok:false,code:"session-storage-unavailable"};}}
function mappingRefs(uid:string){return getAdminDb().collection("users").doc(uid).collection("importMappings");}
function summary(record:SavedMappingRecord):SavedMappingSummary {const {version,mappingId,revision,label,structuralSchemaFingerprint,createdAt}=record;return {version,mappingId,revision,label,structuralSchemaFingerprint,createdAt};}
async function mappingInventory(tx:FirebaseFirestore.Transaction,uid:string){
  const docs=await tx.get(mappingRefs(uid).select("version","ownerUid","mappingId","revision","label","structuralSchemaFingerprint","createdAt").limit(L.savedMappingsPerUid+1));
  if(docs.size>L.savedMappingsPerUid)refuse("mapping-quota-exceeded");
  const values=docs.docs.map(doc=>take(decodeSavedMappingSummary(doc.data(),uid,doc.id)));
  return values.sort((a,b)=>a.label.localeCompare(b.label)||a.mappingId.localeCompare(b.mappingId));
}
async function current(tx:FirebaseFirestore.Transaction,uid:string,request:{accountId:string;sessionId:string;expectedRevision:number},reviewingOnly=false){
  await account(tx,uid,request.accountId,true);const ref=refs(uid).sessions.doc(request.sessionId);
  const session=await owned(tx,ref,uid,request.accountId);if(!session)fail("session-not-found");
  if(session.draftRevision!==request.expectedRevision)throw new Refusal({ok:false,code:"stale-revision",currentRevision:session.draftRevision});
  if(!["reviewing",...(reviewingOnly?[]:["preview-ready"])].includes(session.state))fail("session-state-conflict");
  const loaded=await load(tx,ref,session);if(!loaded.source||!loaded.draft)fail("session-record-invalid");
  return {ref,session,source:loaded.source,draft:loaded.draft};
}
export async function saveImportMapping(uid:string,input:unknown):Promise<MappingResult<SavedMappingSummary>>{return safe(async()=>{
  uidCheck(uid);const request=take(decodeSaveImportMappingRequest(input));const now=new Date().toISOString();
  return getAdminDb().runTransaction(async tx=>{
    const held=await current(tx,uid,request);const evaluated=evaluateImportMappingDraft({version:1,source:held.source,draft:held.draft.draft,confirmations:held.draft.confirmations});
    if(!evaluated.ok||evaluated.value.readiness!=="executable-mapping")refuse("mapping-not-executable");
    const content={ownerUid:uid,label:request.label,schema:held.session.source!.schema,structuralSchemaFingerprint:held.draft.structuralSchemaFingerprint,draft:held.draft.draft};
    const record=take(decodeSavedMappingRecord({version:1,...content,mappingId:savedMappingIdentity(content),revision:1,createdAt:now},uid));
    const ref=mappingRefs(uid).doc(record.mappingId);const existing=await tx.get(ref);
    if(existing.exists){const old=take(decodeSavedMappingRecord(existing.data(),uid,ref.id));if(digest({...old,createdAt:null})!==digest({...record,createdAt:null}))refuse("mapping-record-invalid");return summary(old);}
    const {quota}=await inventory(tx,uid);const mappings=await mappingInventory(tx,uid);
    if(quota.savedMappingCount!==mappings.length)fail("session-record-invalid");if(mappings.length>=L.savedMappingsPerUid)refuse("mapping-quota-exceeded");
    tx.create(ref,record);tx.set(refs(uid).quota,{...quota,savedMappingCount:quota.savedMappingCount+1});return summary(record);
  });
});}
export async function readImportMapping(uid:string,input:unknown):Promise<MappingResult<SavedMappingView>>{return safe(async()=>{
  uidCheck(uid);const request=take(decodeReadImportMappingRequest(input));const held=await mappingRefs(uid).doc(request.mappingId).get();if(!held.exists)refuse("mapping-not-found");
  const {ownerUid,...view}=take(decodeSavedMappingRecord(held.data(),uid,held.id));void ownerUid;bounded(view,SAVED_MAPPING_LIMITS.recordBytes);return view;
});}
export async function listImportMappings(uid:string,input:unknown):Promise<MappingResult<readonly SavedMappingSummary[]>>{return safe(async()=>{
  uidCheck(uid);take(decodeListImportMappingsRequest(input));return getAdminDb().runTransaction(async tx=>{const list=(await mappingInventory(tx,uid)).map(({ownerUid,...value})=>{void ownerUid;return value;});if(!savedMappingListWithinBudget(list))fail("session-resource-limit");return list;});
});}
export async function removeImportMapping(uid:string,input:unknown):Promise<MappingResult<{version:1;mappingId:string;removed:boolean}>>{return safe(async()=>{
  uidCheck(uid);const request=take(decodeRemoveImportMappingRequest(input));return getAdminDb().runTransaction(async tx=>{
    const ref=mappingRefs(uid).doc(request.mappingId),held=await tx.get(ref);if(!held.exists)return {version:1,mappingId:request.mappingId,removed:false};
    take(decodeSavedMappingRecord(held.data(),uid,ref.id));const {quota}=await inventory(tx,uid),mappings=await mappingInventory(tx,uid);
    if(quota.savedMappingCount!==mappings.length||!mappings.some(v=>v.mappingId===ref.id))fail("session-record-invalid");
    tx.delete(ref);tx.set(refs(uid).quota,{...quota,savedMappingCount:quota.savedMappingCount-1});return {version:1,mappingId:request.mappingId,removed:true};
  });
});}
export interface AppliedImportMapping extends ImportSessionReviewView {selectedTemplate:SavedMappingReference}
export async function applyImportMapping(uid:string,input:unknown):Promise<MappingResult<AppliedImportMapping>>{return safe(async()=>{
  uidCheck(uid);const request=take(decodeApplyImportMappingRequest(input));const now=new Date().toISOString();return getAdminDb().runTransaction(async tx=>{
    const held=await current(tx,uid,request,true),mappingRef=mappingRefs(uid).doc(request.mappingId),document=await tx.get(mappingRef);if(!document.exists)refuse("mapping-not-found");
    const mapping=take(decodeSavedMappingRecord(document.data(),uid,mappingRef.id));if(mapping.structuralSchemaFingerprint!==held.draft.structuralSchemaFingerprint)refuse("mapping-schema-mismatch");
    const draft=structuredClone(mapping.draft);
    delete draft.providerPreset;
    if(draft.moneyDenominations)draft.moneyDenominations=draft.moneyDenominations.map(binding=>({...binding,column:{...binding.column,header:held.source!.headers[binding.column.ordinal]!}}));
    for(const entry of draft.entries){if(entry.input.kind==="column")entry.input.header=held.source.headers[entry.input.ordinal]!;if(entry.input.kind==="compose")entry.input.inputs=entry.input.inputs.map(v=>({...v,header:held.source.headers[v.ordinal]!}));}
    const revision=held.session.draftRevision+1;if(!Number.isSafeInteger(revision))fail("session-resource-limit");
    const reviewed=reviewImportMappingReviewState({version:1,source:held.source,state:{version:1,draftRevision:revision,structuralSchemaFingerprint:held.draft.structuralSchemaFingerprint,draft,confirmations:[]}});
    if(!reviewed.ok)fail(reviewed.code==="workflow-resource-limit"?"session-resource-limit":"session-record-invalid");
    if(reviewed.value.review.evaluation.diagnostics.some(issue=>issue.code!=="mapping-confirmation-required"))refuse("mapping-record-invalid");
    const selectedTemplate:SavedMappingReference={kind:"saved-mapping",mappingId:mapping.mappingId,mappingRevision:1};
    const session={...held.session,draftRevision:revision,updatedAt:now};
    const nextDraft={...held.draft,draftRevision:revision,draft:reviewed.value.state.draft,confirmations:[],assembledSpecification:null,workflowAcknowledgment:null,selectedTemplate,updatedAt:now};
    const value:AppliedImportMapping={version:1,session,report:reviewed.value,selectedTemplate};
    bounded(nextDraft,L.draftDocumentBytes);bounded(value,L.jobReviewBytes);bounded({root:{path:held.ref.path,data:session},draft:{path:`${held.ref.path}/state/draft`,data:nextDraft}},L.sourceAcceptanceTransactionBytes);
    const enrichmentDocs=await children(tx,held.ref);clearEnrichmentChildren(tx,enrichmentDocs);tx.set(held.ref,session);tx.set(held.ref.collection("state").doc("draft"),nextDraft);return value;
  });
});}
