import 'server-only';
import {applyImportSessionReviewBatch} from '@/lib/firestore/import-review-batch';
import type {ImportSessionReviewActionMutation,ImportSessionReviewActionResult} from '@/lib/trading/import/session-review-action-contract';
import type {ImportSessionView} from '@/lib/trading/import/session-contract';
import {PHASE_3_WORKFLOW_LIMITS as L,type ImportSessionRecord} from '@/lib/trading/import/workflow-contract';
/** Same bounded display projection as existing workflow actions; retained source/owner never leave server. */
function view(session:ImportSessionRecord):ImportSessionView{return {version:1,sessionId:session.sessionId,accountId:session.accountId,state:session.state as ImportSessionView['state'],mode:'generic',createdAt:session.createdAt,updatedAt:session.updatedAt,draftRevision:session.draftRevision,reservationExpiresAt:session.state==='awaiting-upload'?new Date(Date.parse(session.createdAt)+L.unacceptedReservationLifetimeMs).toISOString():null,filename:session.source?.filename??null,originalBytes:session.source?.originalBytes??null,rowCount:session.source?session.source.metrics.records-1:null,columnCount:session.source?.schema.columns.length??null,artifactDigest:session.source?.artifactDigest??null,structuralSchemaFingerprint:session.source?.fingerprint.structural??null};}
export async function applyImportSessionReviewBatchForUser(uid:string,input:unknown,kind:'edits'|'confirmations'):Promise<ImportSessionReviewActionResult<ImportSessionReviewActionMutation>>{
 const result=await applyImportSessionReviewBatch(uid,input,kind);if(!result.ok)return result;const value:ImportSessionReviewActionMutation={...result.value,session:view(result.value.session)};return new TextEncoder().encode(JSON.stringify({ok:true,value})).byteLength>L.jobReviewBytes?{ok:false,code:'session-resource-limit'}:{ok:true,value};
}
