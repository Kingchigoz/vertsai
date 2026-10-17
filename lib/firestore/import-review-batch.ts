import 'server-only';
import {getAdminDb} from './admin';
import {account,bounded,children,clearEnrichmentChildren,detached,fail,load,owned,refs,safe,supported,uidCheck} from './import-session-internals';
import {applyImportReviewBatch,decodeImportReviewBatchRequest} from '@/lib/trading/import/review-batch';
import type {ImportSessionReviewMutation,ImportSessionReviewResult} from '@/lib/trading/import/session-review-contract';
import {PHASE_3_WORKFLOW_LIMITS as L,type ImportDraftRecord,type ImportSessionRecord} from '@/lib/trading/import/workflow-contract';

export async function applyImportSessionReviewBatch(uid:string,input:unknown,kind:'edits'|'confirmations'):Promise<ImportSessionReviewResult<ImportSessionReviewMutation>>{
 const outcome=await safe<ImportSessionReviewResult<ImportSessionReviewMutation>>(async()=>{
  uidCheck(uid);const decoded=decodeImportReviewBatchRequest(input,kind);if(!decoded.ok)return decoded;const request=decoded.value,now=new Date().toISOString(),ref=refs(uid).sessions.doc(request.sessionId);
  return getAdminDb().runTransaction(async tx=>{
   await account(tx,uid,request.accountId,true);const session=await owned(tx,ref,uid,request.accountId);if(!session)fail('session-not-found');supported(session);if(session.state!=='reviewing')fail('session-state-conflict');
   const loaded=await load(tx,ref,session);if(!loaded.source||!loaded.draft)fail('session-record-invalid');
   const transition=applyImportReviewBatch(loaded.source,{version:1,draftRevision:loaded.draft.draftRevision,structuralSchemaFingerprint:loaded.draft.structuralSchemaFingerprint,draft:loaded.draft.draft,confirmations:loaded.draft.confirmations},request,now);if(!transition.ok)return transition;
   const changed=transition.value.changed;if(changed&&now<session.updatedAt)fail('session-record-invalid');
   const nextSession:ImportSessionRecord=changed?{...session,draftRevision:transition.value.report.state.draftRevision,updatedAt:now}:session;
   const nextDraft:ImportDraftRecord={...loaded.draft,draftRevision:transition.value.report.state.draftRevision,draft:transition.value.report.state.draft,confirmations:transition.value.report.state.confirmations,selectedTemplate:changed&&kind==='edits'?null:loaded.draft.selectedTemplate,updatedAt:changed?now:loaded.draft.updatedAt};
   const value:ImportSessionReviewMutation={version:1,changed,invalidatedConfirmationRefs:transition.value.invalidatedConfirmationRefs,session:nextSession,report:transition.value.report};bounded(value,L.jobReviewBytes);
   if(changed){const draftRef=ref.collection('state').doc('draft');bounded(nextSession,L.sourceShardBytes);bounded(nextDraft,L.draftDocumentBytes);bounded({session:{path:ref.path,data:nextSession},draft:{path:draftRef.path,data:nextDraft}},L.sourceAcceptanceTransactionBytes);const docs=await children(tx,ref);clearEnrichmentChildren(tx,docs);tx.set(ref,nextSession);tx.set(draftRef,nextDraft);}
   return {ok:true as const,value:detached(value)};
  });
 });return outcome.ok?outcome.value:outcome;
}
