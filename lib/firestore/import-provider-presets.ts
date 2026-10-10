import {clearEnrichmentChildren} from "./import-session-internals";
import "server-only";
import {getAdminDb} from "@/lib/firestore/admin";
import {decodeImportSessionRequest} from "@/lib/trading/import/session-contract";
import {buildImportProviderPresetDraft,decodeApplyImportProviderPresetRequest,listImportProviderPresets,type ImportProviderPresetSuggestion} from "@/lib/trading/import/provider-presets";
import {reviewImportMappingReviewState} from "@/lib/trading/import/mapping-review-state";
import type {ImportSessionReviewView} from "@/lib/trading/import/session-review-contract";
import {PHASE_3_WORKFLOW_LIMITS as L} from "@/lib/trading/import/workflow-contract";
import {uidCheck,refs,account,owned,load,children,bounded,detached,Refusal,fail} from "./import-session-internals";
import type {ImportSessionResult} from "@/lib/trading/import/session-contract";
async function safe<T>(work:()=>Promise<T>):Promise<ImportSessionResult<T>> {try{return {ok:true,value:detached(await work())};}catch(error){return error instanceof Refusal ? error.result : {ok:false,code:"session-storage-unavailable"};}}
export async function listImportSessionProviderPresets(uid:string,input:unknown):Promise<ImportSessionResult<readonly ImportProviderPresetSuggestion[]>> {return safe(async()=>{
 uidCheck(uid);const decoded=decodeImportSessionRequest(input);if(!decoded.ok)throw new Refusal(decoded);const request=decoded.value;
 return getAdminDb().runTransaction(async tx=>{await account(tx,uid,request.accountId,false);const ref=refs(uid).sessions.doc(request.sessionId),session=await owned(tx,ref,uid,request.accountId);if(!session)fail("session-not-found");if(session.state!=="reviewing")fail("session-state-conflict");const held=await load(tx,ref,session);if(!held.source)fail("session-record-invalid");return listImportProviderPresets(held.source);});
});}
export async function applyImportSessionProviderPreset(uid:string,input:unknown):Promise<ImportSessionResult<ImportSessionReviewView>> {return safe(async()=>{
 uidCheck(uid);const request=decodeApplyImportProviderPresetRequest(input);if(!request)fail("session-request-invalid");const now=new Date().toISOString();
 return getAdminDb().runTransaction(async tx=>{
  await account(tx,uid,request.accountId,true);const ref=refs(uid).sessions.doc(request.sessionId),session=await owned(tx,ref,uid,request.accountId);if(!session)fail("session-not-found");if(session.state!=="reviewing")fail("session-state-conflict");if(session.draftRevision!==request.expectedRevision)throw new Refusal({ok:false,code:"stale-revision",currentRevision:session.draftRevision});
  const held=await load(tx,ref,session);if(!held.source || !held.draft)fail("session-record-invalid");
  const draft=buildImportProviderPresetDraft(held.source,request.presetId,request.presetVersion);if(!draft)fail("session-record-invalid");const revision=session.draftRevision+1;if(!Number.isSafeInteger(revision))fail("session-resource-limit");
  const report=reviewImportMappingReviewState({version:1,source:held.source,state:{version:1,draftRevision:revision,structuralSchemaFingerprint:held.draft.structuralSchemaFingerprint,draft,confirmations:[]}});if(!report.ok)fail("session-record-invalid");
  const nextSession={...session,draftRevision:revision,updatedAt:now},nextDraft={...held.draft,draftRevision:revision,draft:report.value.state.draft,confirmations:[],assembledSpecification:null,workflowAcknowledgment:null,selectedTemplate:null,updatedAt:now};
  bounded(nextDraft,L.draftDocumentBytes);const value={version:1 as const,session:nextSession,report:report.value};bounded(value,L.jobReviewBytes);bounded({root:nextSession,draft:nextDraft},L.sourceAcceptanceTransactionBytes);
  const docs=await children(tx,ref);clearEnrichmentChildren(tx,docs);tx.set(ref,nextSession);tx.set(ref.collection("state").doc("draft"),nextDraft);return value;
 });
});}
