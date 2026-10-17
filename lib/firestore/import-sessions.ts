import {clearEnrichmentChildren} from "./import-session-internals";
import {prepareQueuePublication,prepareCleanupPublication,workerQueueRef as prepareQueueRef,cleanupRef as prepareCleanupRef,currentWorkerAccount} from "./import-worker-queue";
import {WorkerControlRefusal,type WorkerResult} from "@/lib/trading/import/worker-contract";
import "server-only";
import { financialV2WritesEnabled } from "@/lib/server/import-financial-policy";






import { decodeBuildImportSessionPreviewRequest, decodeReadImportSessionPreviewRequest, decodeReadImportSessionPreviewPageRequest, decodeReturnImportSessionToReviewRequest, type ImportSessionPreviewPage, type ImportSessionPreviewView, type ImportSessionPreviewResult } from "@/lib/trading/import/session-preview-contract";

import { getAdminDb } from "@/lib/firestore/admin";


import { digest } from "@/lib/trading/import/event-identity";
import { createEmptyImportMappingDraft } from "@/lib/trading/import/mapping-draft";
import { applyImportMappingReviewCommand, reviewImportMappingReviewState } from "@/lib/trading/import/mapping-review-state";
import { shardRetainedImportSource, verifyRetainedImportSource } from "@/lib/trading/import/retained-source";
import {
  decodeApplyImportSessionReviewRequest,
  type ImportSessionReviewMutation,
  type ImportSessionReviewResult,
  type ImportSessionReviewView,
} from "@/lib/trading/import/session-review-contract";
import { decodeBeginImportSessionRequest, decodeImportSessionRequest, decodeListImportSessionsRequest, decodeRemoveImportSessionRequest, type ImportSessionResult, type LoadedImportSession, type RemovedImportSession } from "@/lib/trading/import/session-contract";
import { PHASE_3_WORKFLOW_LIMITS as L, type ImportSessionRecord, type ImportDraftRecord } from "@/lib/trading/import/workflow-contract";
import { Refusal, fail, take, safe, uidCheck, refs, bounded, detached, envelope, supported, expired, account, owned, inventory, nextQuota, children, load, previewTake, previewFail, previewSafe, previewView, previewReplay, currentPreview } from './import-session-internals';
import { getAccount } from "@/lib/firestore/accounts";
import { checkGenericPreviewApproval } from "@/lib/trading/import/preview-approval";
import { evaluateImportMappingDraft } from "@/lib/trading/import/mapping-workflow";
import { genericConfirmationDigest,genericWorkflowContextDigest } from "@/lib/trading/import/generic-provenance";
import { decodeApproveImportSessionRequest,decodeReadImportSessionHandoffRequest,decodeImportSessionHandoffRecord,decodeImportSessionHandoffView,importSessionHandoffDigest,handoffPublicationWithinBudget,type HandoffResult,type HandoffFailureCode,type ImportSessionHandoffRecord,type ImportSessionHandoffView } from "@/lib/trading/import/session-handoff-contract";
import { JobHandoffRefusal,prepareHandoffJobWrites,readHandoffJobPlan } from "./import-job-handoff";
import {approvedImportLearningLayout,prepareApprovedLayoutLearningWrites} from "./import-learning";
import { exactObject,validSavedReference } from "@/lib/trading/import/saved-mapping-contract";
import { PreviewRefusal,storedPreview } from './import-session-internals';


export async function beginImportSession(uid: string, input: unknown): Promise<ImportSessionResult<ImportSessionRecord>> {
  return safe(async () => {
    uidCheck(uid); const request = take(decodeBeginImportSessionRequest(input));
    const sessionId = digest(["vertsai.import.session-reservation", 1, uid, request.accountId, request.requestId]);
    const now = new Date().toISOString(); const r = refs(uid);
    return getAdminDb().runTransaction(async (tx) => {
      await account(tx, uid, request.accountId, true);
      const { sessions, quota } = await inventory(tx, uid);
      const old = sessions.filter((session) => expired(session, now));
      for (const session of old) {
        const docs = await children(tx, r.sessions.doc(session.sessionId));
        if (docs.source.size || docs.state.size || docs.preview.size || docs.handoff.size) fail("session-record-invalid");
      }
      const remaining = sessions.filter((session) => !expired(session, now));
      const existing = remaining.find((session) => session.sessionId === sessionId);
      if (existing) {
        if (existing.accountId !== request.accountId) fail("session-record-invalid");
        await load(tx, r.sessions.doc(sessionId), existing);
        for (const session of old) tx.delete(r.sessions.doc(session.sessionId));
        if (old.length) tx.set(r.quota, nextQuota(remaining, quota.savedMappingCount));
        return existing;
      }
      if (remaining.length >= L.sessionsPerUid || remaining.filter((session) => session.accountId === request.accountId).length >= L.sessionsPerAccount) fail("session-quota-exceeded");
      const session: ImportSessionRecord = { version: 1, sessionId, ownerUid: uid, accountId: request.accountId,
        state: "awaiting-upload", mode: "generic", createdAt: now, updatedAt: now, source: null, draftRevision: 0,
        previewDigest: null, approvedJobId: null, safeFailureCode: null };
      bounded(session, L.sourceShardBytes);
      for (const item of old) if (item.sessionId !== sessionId) tx.delete(r.sessions.doc(item.sessionId));
      if (old.some((item) => item.sessionId === sessionId)) tx.set(r.sessions.doc(sessionId), session);
      else tx.create(r.sessions.doc(sessionId), session);
      tx.set(r.quota, nextQuota([...remaining, session], quota.savedMappingCount));
      return session;
    });
  });
}

export async function acceptImportSessionSource(uid: string, input: unknown, bundle: unknown): Promise<ImportSessionResult<ImportSessionRecord>> {
  return safe(async () => {
    uidCheck(uid); const request = take(decodeImportSessionRequest(input));
    const verified = take(verifyRetainedImportSource(bundle));
    const publication = take(shardRetainedImportSource(verified));
    const now = new Date().toISOString(); const ref = refs(uid).sessions.doc(request.sessionId);
    return getAdminDb().runTransaction(async (tx) => {
      await account(tx, uid, request.accountId, true);
      const session = await owned(tx, ref, uid, request.accountId);
      if (!session) fail("session-not-found"); supported(session);
      if (expired(session, now)) fail("session-expired");
      if (session.state === "reviewing") {
        await load(tx, ref, session);
        if (digest(session.source) !== digest(publication.manifest)) fail("session-source-conflict");
        return session;
      }
      if (session.state !== "awaiting-upload") fail("session-state-conflict");
      if (now < session.updatedAt) fail("session-record-invalid");
      const docs = await children(tx, ref);
      if (docs.source.size || docs.state.size || docs.handoff.size) fail("session-record-invalid");
      const published: ImportSessionRecord = { ...session, state: "reviewing", source: publication.manifest, draftRevision: 1, updatedAt: now };
      const draft: ImportDraftRecord = { version: 1, ownerUid: uid, accountId: request.accountId, sessionId: request.sessionId,
        draftRevision: 1, structuralSchemaFingerprint: publication.manifest.fingerprint.structural,
        draft: createEmptyImportMappingDraft(), assembledSpecification: null, confirmations: [], workflowAcknowledgment: null, selectedTemplate: null, updatedAt: now };
      const draftRef = ref.collection("state").doc("draft");
      const source = publication.shards.map((shard) => ({ path: ref.collection("source").doc(String(shard.ordinal).padStart(2, "0")).path, data: shard }));
      bounded(published, L.sourceShardBytes); bounded(draft, L.draftDocumentBytes);
      bounded({ session: { path: ref.path, data: published }, draft: { path: draftRef.path, data: draft }, source }, L.sourceAcceptanceTransactionBytes);
      for (const shard of publication.shards) tx.create(ref.collection("source").doc(String(shard.ordinal).padStart(2, "0")), shard);
      tx.create(draftRef, draft); tx.set(ref, published);
      return published;
    });
  });
}

export async function readImportSession(uid: string, input: unknown): Promise<ImportSessionResult<LoadedImportSession>> {
  return safe(async () => {
    uidCheck(uid); const request = take(decodeImportSessionRequest(input));
    const now = new Date().toISOString(); const ref = refs(uid).sessions.doc(request.sessionId);
    return getAdminDb().runTransaction(async (tx) => {
      await account(tx, uid, request.accountId, false);
      const session = await owned(tx, ref, uid, request.accountId);
      if (!session) fail("session-not-found");
      if (expired(session, now)) fail("session-expired");
      if(session.state==="job-linked")await verifyLinkedSession(tx,uid,ref,session);
      return load(tx, ref, session, true);
    });
  });
}

export async function readImportSessionReview(
  uid: string,
  input: unknown,
): Promise<ImportSessionReviewResult<ImportSessionReviewView>> {
  return safe(async () => {
    uidCheck(uid);
    const request = take(decodeImportSessionRequest(input));
    const ref = refs(uid).sessions.doc(request.sessionId);
    return getAdminDb().runTransaction(async (tx) => {
      await account(tx, uid, request.accountId, false);
      const session = await owned(tx, ref, uid, request.accountId);
      if (!session) fail("session-not-found");
      supported(session);
      if (session.state !== "reviewing") fail("session-state-conflict");
      const loaded = await load(tx, ref, session);
      if (!loaded.source || !loaded.draft) fail("session-record-invalid");
      const reviewed = reviewImportMappingReviewState({
        version: 1,
        source: loaded.source,
        state: {
          version: 1,
          draftRevision: loaded.draft.draftRevision,
          structuralSchemaFingerprint: loaded.draft.structuralSchemaFingerprint,
          draft: loaded.draft.draft,
          confirmations: loaded.draft.confirmations,
        },
      });
      if (!reviewed.ok) fail(reviewed.code === "workflow-resource-limit" ? "session-resource-limit" : "session-record-invalid");
      const value: ImportSessionReviewView = { version: 1, session, report: reviewed.value };
      bounded(value, L.jobReviewBytes);
      return detached(value);
    });
  });
}

export async function applyImportSessionReview(
  uid: string,
  input: unknown,
): Promise<ImportSessionReviewResult<ImportSessionReviewMutation>> {
  const outcome = await safe<ImportSessionReviewResult<ImportSessionReviewMutation>>(
    async () => {
    uidCheck(uid);
    const requestResult = decodeApplyImportSessionReviewRequest(input);
    if (!requestResult.ok) return requestResult;
    const request = requestResult.value;
    const now = new Date().toISOString();
    const ref = refs(uid).sessions.doc(request.sessionId);
    return getAdminDb().runTransaction(async (tx) => {
      await account(tx, uid, request.accountId, true);
      const session = await owned(tx, ref, uid, request.accountId);
      if (!session) fail("session-not-found");
      supported(session);
      if (session.state !== "reviewing") fail("session-state-conflict");
      const loaded = await load(tx, ref, session);
      if (!loaded.source || !loaded.draft) fail("session-record-invalid");
      const transition = applyImportMappingReviewCommand({
        version: 1,
        source: loaded.source,
        state: {
          version: 1,
          draftRevision: loaded.draft.draftRevision,
          structuralSchemaFingerprint: loaded.draft.structuralSchemaFingerprint,
          draft: loaded.draft.draft,
          confirmations: loaded.draft.confirmations,
        },
      }, request.command, request.command.kind === "confirmation"
        && request.command.command.kind === "accept" ? now : null);
      if (!transition.ok) return transition;

      if (!transition.value.changed) {
        const value: ImportSessionReviewMutation = {
          version: 1,
          changed: false,
          invalidatedConfirmationRefs: transition.value.invalidatedConfirmationRefs,
          session,
          report: transition.value.report,
        };
        bounded(value, L.jobReviewBytes);
        return { ok: true, value: detached(value) };
      }
      if (now < session.updatedAt) fail("session-record-invalid");

      const nextSession: ImportSessionRecord = {
        ...session,
        draftRevision: transition.value.report.state.draftRevision,
        updatedAt: now,
      };
      const nextDraft: ImportDraftRecord = {
        ...loaded.draft,
        draftRevision: transition.value.report.state.draftRevision,
        draft: transition.value.report.state.draft,
        confirmations: transition.value.report.state.confirmations,
        selectedTemplate: request.command.kind === "edit" ? null : loaded.draft.selectedTemplate,
        updatedAt: now,
      };
      const draftRef = ref.collection("state").doc("draft");
      const value: ImportSessionReviewMutation = {
        version: 1,
        changed: true,
        invalidatedConfirmationRefs: transition.value.invalidatedConfirmationRefs,
        session: nextSession,
        report: transition.value.report,
      };
      bounded(nextSession, L.sourceShardBytes);
      bounded(nextDraft, L.draftDocumentBytes);
      bounded({
        session: { path: ref.path, data: nextSession },
        draft: { path: draftRef.path, data: nextDraft },
      }, L.sourceAcceptanceTransactionBytes);
      bounded(value, L.jobReviewBytes);
      const enrichmentDocs=await children(tx,ref);clearEnrichmentChildren(tx,enrichmentDocs);
      tx.set(ref, nextSession);
      tx.set(draftRef, nextDraft);
      return { ok: true, value: detached(value) };
    });
    },
  );
  return outcome.ok ? outcome.value : outcome;
}

export async function listImportSessions(uid: string, input: unknown): Promise<ImportSessionResult<readonly ImportSessionRecord[]>> {
  return safe(async () => {
    uidCheck(uid); const request = take(decodeListImportSessionsRequest(input)); const r = refs(uid);
    return getAdminDb().runTransaction(async (tx) => {
      await account(tx, uid, request.accountId, false);
      const docs = await tx.get(r.sessions.where("accountId", "==", request.accountId).orderBy("createdAt", "desc").limit(L.sessionsPerAccount + 1));
      if (docs.size > L.sessionsPerAccount) fail("session-record-invalid");
      const records: ImportSessionRecord[] = [];
      for (const doc of docs.docs) {
        const session = envelope(doc.data(), uid, doc.id);
        if (session.accountId !== request.accountId) fail("session-record-invalid");
        if(session.state==="job-linked")await verifyLinkedSession(tx,uid,doc.ref,session);
        await load(tx, doc.ref, session, true); records.push(session);
      }
      return records;
    });
  });
}

export async function removeImportSession(uid: string, input: unknown): Promise<ImportSessionResult<RemovedImportSession>> {
  return safe(async () => {
    uidCheck(uid); const request = take(decodeRemoveImportSessionRequest(input)); const r = refs(uid); const ref = r.sessions.doc(request.sessionId);
    return getAdminDb().runTransaction(async (tx) => {
      await account(tx, uid, request.accountId, false);
      const session = await owned(tx, ref, uid, request.accountId);
      if (!session) return { sessionId: request.sessionId, removed: false };
      supported(session);
      if (session.draftRevision !== request.expectedRevision) throw new Refusal({ ok: false, code: "stale-revision", currentRevision: session.draftRevision });
      const { sessions, quota } = await inventory(tx, uid);
      const docs = await children(tx, ref);
      if(docs.handoff.size)fail("session-record-invalid");
      const next = nextQuota(sessions.filter((item) => item.sessionId !== request.sessionId), quota.savedMappingCount);
      for (const doc of [...docs.source.docs, ...docs.state.docs, ...docs.preview.docs]) tx.delete(doc.ref);
      tx.delete(ref); tx.set(r.quota, next);
      return { sessionId: request.sessionId, removed: true };
    });
  });
}
export async function buildImportSessionPreview(uid: string, input: unknown): Promise<ImportSessionPreviewResult<ImportSessionPreviewView>> {
  return previewSafe(async () => {
    uidCheck(uid); const request = previewTake(decodeBuildImportSessionPreviewRequest(input)); const ref = refs(uid).sessions.doc(request.sessionId);
    const now = new Date().toISOString();
    return getAdminDb().runTransaction(async (tx) => {
      const session = await owned(tx,ref,uid,request.accountId); if (!session) fail("session-not-found"); supported(session);
      if (session.draftRevision !== request.expectedRevision) throw new Refusal({ ok: false, code: "stale-revision", currentRevision: session.draftRevision });
      if (session.state === "preview-ready") return previewView((await currentPreview(tx,uid,ref,session,session.previewDigest!)).record);
      if (session.state !== "reviewing") fail("session-state-conflict");
      const built = await previewReplay(tx,uid,ref,session,now);
      const enrichmentDocs=await children(tx,ref);
      const published: ImportSessionRecord = { ...session, state: "preview-ready", previewDigest: built.record.previewDigest, updatedAt: now };
      const recordRef = ref.collection("preview").doc("record"); const recordDocument = { version: 1, payload: built.record };
      const pageDocuments = built.pages.map((page,index) => ({ ref: ref.collection("preview").doc(`page-${String(index).padStart(4,"0")}`), data: { version: 1, payload: page } }));
      bounded({ root: { path: ref.path, data: published }, record: { path: recordRef.path, data: recordDocument }, pages: pageDocuments.map((item) => ({ path: item.ref.path, data: item.data })) },L.sourceAcceptanceTransactionBytes);
      tx.create(recordRef,recordDocument); for (const item of pageDocuments) tx.create(item.ref,item.data); clearEnrichmentChildren(tx,enrichmentDocs);tx.set(ref,published);
      return previewView(built.record);
    });
  });
}
export async function readImportSessionPreview(uid: string, input: unknown): Promise<ImportSessionPreviewResult<ImportSessionPreviewView>> {
  return previewSafe(async () => {
    uidCheck(uid); const request = previewTake(decodeReadImportSessionPreviewRequest(input)); const ref = refs(uid).sessions.doc(request.sessionId);
    return getAdminDb().runTransaction(async (tx) => { const session = await owned(tx,ref,uid,request.accountId); if (!session) fail("session-not-found"); return previewView((await currentPreview(tx,uid,ref,session,request.previewDigest)).record); });
  });
}
export async function readImportSessionPreviewPage(uid: string, input: unknown): Promise<ImportSessionPreviewResult<ImportSessionPreviewPage>> {
  return previewSafe(async () => {
    uidCheck(uid); const request = previewTake(decodeReadImportSessionPreviewPageRequest(input)); const ref = refs(uid).sessions.doc(request.sessionId);
    return getAdminDb().runTransaction(async (tx) => { const session = await owned(tx,ref,uid,request.accountId); if (!session) fail("session-not-found"); const held = await currentPreview(tx,uid,ref,session,request.previewDigest); if (request.pageIndex >= held.pages.length) previewFail("preview-not-found"); return held.pages[request.pageIndex]!; });
  });
}
export async function returnImportSessionToReview(uid: string, input: unknown): Promise<ImportSessionPreviewResult<ImportSessionRecord>> {
  return previewSafe(async () => {
    uidCheck(uid); const request = previewTake(decodeReturnImportSessionToReviewRequest(input)); const ref = refs(uid).sessions.doc(request.sessionId); const now = new Date().toISOString();
    return getAdminDb().runTransaction(async (tx) => {
      await account(tx,uid,request.accountId,false); const session = await owned(tx,ref,uid,request.accountId); if (!session) fail("session-not-found"); supported(session);
      if (session.draftRevision !== request.expectedRevision) throw new Refusal({ ok: false, code: "stale-revision", currentRevision: session.draftRevision });
      if (session.state !== "preview-ready" || session.previewDigest !== request.previewDigest) previewFail("stale-preview");
      const loaded = await load(tx,ref,session); if (!loaded.draft) fail("session-record-invalid"); const docs = await children(tx,ref);
      const revision = session.draftRevision + 1; if (!Number.isSafeInteger(revision)) fail("session-resource-limit");
      const next = { ...session, state: "reviewing" as const, previewDigest: null, draftRevision: revision, updatedAt: now };
      const draft = { ...loaded.draft, draftRevision: revision, updatedAt: now };
      bounded({ session: next, draft },L.sourceAcceptanceTransactionBytes);
      for (const doc of docs.preview.docs) tx.delete(doc.ref); tx.set(ref,next); tx.set(ref.collection("state").doc("draft"),draft);
      return next;
    });
  });
}

export class HandoffRefusal extends Error {constructor(readonly result:Exclude<HandoffResult<never>,{ok:true}>){super(result.code);}}
function handoffTake<T>(v:HandoffResult<T>):T{if(!v.ok)throw new HandoffRefusal(v);return v.value;}
function handoffFail(code:HandoffFailureCode):never{throw new HandoffRefusal({ok:false,code});}
async function handoffSafe<T>(work:()=>Promise<T>):Promise<HandoffResult<T>|WorkerResult<T>>{try{return {ok:true,value:detached(await work())};}catch(e){if(e instanceof WorkerControlRefusal)return {ok:false,code:e.code};if(e instanceof Refusal&&e.result.code==="session-record-invalid")return {ok:false,code:"handoff-record-invalid"};if(e instanceof HandoffRefusal||e instanceof Refusal||e instanceof PreviewRefusal)return e.result;if(e instanceof JobHandoffRefusal)return {ok:false,code:e.code};return {ok:false,code:"session-storage-unavailable"};}}
function handoffView(record:ImportSessionHandoffRecord,job:import("@/lib/trading/import/jobs").ImportJob):ImportSessionHandoffView{
  const value={version:record.version,...(record.version===2?{receipt:record.receipt,financialAcknowledgment:record.financialAcknowledgment,financialSummaryDigest:record.financialSummaryDigest}:{}),accountId:record.receipt.accountId,sessionId:record.receipt.sessionId,state:"job-linked",draftRevision:record.receipt.draftRevision,previewDigest:record.candidate.previewDigest,jobId:record.jobId,jobState:job.state,expected:job.expected,prepared:job.prepared,processed:job.processed,committed:job.committed,duplicates:job.duplicates,approvedAt:record.approvedAt};return handoffTake(decodeImportSessionHandoffView(value));
}
export async function linkedHandoffEvidence(tx:FirebaseFirestore.Transaction,uid:string,ref:FirebaseFirestore.DocumentReference,session:ImportSessionRecord){
  if(session.state!=="job-linked")fail("session-state-conflict");
  const docs=await children(tx,ref);if(!docs.handoff.size)handoffFail("handoff-incomplete");
  const held=docs.handoff.docs[0]!.data();if(!exactObject(held,["version","payload"])||held.version!==1)handoffFail("handoff-record-invalid");
  const record=handoffTake(decodeImportSessionHandoffRecord(held.payload));
  const loaded=await load(tx,ref,session,true);if(!loaded.draft||!loaded.source||!session.source)handoffFail("handoff-record-invalid");
  const preview=storedPreview(docs.preview.docs,session),receipt=record.receipt;
  if(digest(receipt)!==digest(preview.record.receipt)||record.candidate.previewDigest!==session.previewDigest||record.candidate.evidenceDigest!==preview.record.evidenceDigest||record.duplicateSnapshotDigest!==preview.record.duplicateSnapshotDigest||record.jobId!==session.approvedJobId||record.approvedAt!==session.updatedAt||record.approvedAt!==loaded.draft.updatedAt||digest(record.acknowledgment)!==digest(loaded.draft.workflowAcknowledgment)||digest(record.selectedTemplate)!==digest(loaded.draft.selectedTemplate))handoffFail("handoff-record-invalid");
  if(receipt.ownerUid!==uid||receipt.accountId!==session.accountId||receipt.sessionId!==session.sessionId||receipt.draftRevision!==session.draftRevision||receipt.artifactDigest!==session.source.artifactDigest||receipt.retainedDigest!==session.source.retainedDigest||receipt.structuralSchemaFingerprint!==session.source.fingerprint.structural)handoffFail("handoff-record-invalid");
  const mapping=evaluateImportMappingDraft({version:1,source:loaded.source,draft:loaded.draft.draft,confirmations:loaded.draft.confirmations});
  if(!mapping.ok||mapping.value.readiness!=="executable-mapping"||mapping.value.mappingDigest!==receipt.mappingDigest||mapping.value.mappingRevision!==receipt.mappingRevision||genericConfirmationDigest(loaded.draft.confirmations)!==receipt.confirmationDigest||!loaded.draft.draft.workflowContext||genericWorkflowContextDigest(loaded.draft.draft.workflowContext)!==receipt.workflowContextDigest)handoffFail("handoff-record-invalid");
  if(digest(["vertsai.import.source-snapshot",1,{manifest:session.source,shards:docs.source.docs.map(doc=>doc.data())}])!==preview.record.sourceSnapshotDigest)handoffFail("handoff-record-invalid");
  const durable=await readHandoffJobPlan(tx,uid,session.accountId,record.jobId);if(!durable.job)handoffFail("handoff-incomplete");
  if(durable.job.planDigest!==record.phase1PlanDigest||durable.job.planShards!==record.planShardCount||durable.work.length!==record.workCount||digest(["vertsai.import.normalized-plan",1,durable.work])!==record.candidate.normalizedPlanDigest)handoffFail("job-plan-conflict");
  return {record,job:durable.job,view:handoffView(record,durable.job),docs};
}
async function linkedHandoff(tx:FirebaseFirestore.Transaction,uid:string,ref:FirebaseFirestore.DocumentReference,session:ImportSessionRecord){return (await linkedHandoffEvidence(tx,uid,ref,session)).view;}
export async function readLinkedJobWorkerContext(tx:FirebaseFirestore.Transaction,uid:string,accountId:string,jobId:string):Promise<string|null>{
 const linked=await tx.get(refs(uid).sessions.where("approvedJobId","==",jobId).limit(2));
 if(linked.size>1)throw new WorkerControlRefusal("worker-record-invalid");
 if(linked.size){const doc=linked.docs[0]!,session=await owned(tx,doc.ref,uid,accountId);if(!session)throw new WorkerControlRefusal("worker-record-invalid");return (await linkedHandoffEvidence(tx,uid,doc.ref,session)).record.receipt.accountContextDigest;}
 const archived=await tx.get(getAdminDb().collection("users").doc(uid).collection("importSessionArchives").where("jobId","==",jobId).limit(2));
 if(archived.size>1)throw new WorkerControlRefusal("worker-record-invalid");
 if(archived.size){const {readArchivedHandoffEvidence}=await import("./import-source-retention");return (await readArchivedHandoffEvidence(tx,uid,accountId,archived.docs[0]!.id)).archive.handoff.receipt.accountContextDigest;}
 return null;
}
async function verifyLinkedSession(tx:FirebaseFirestore.Transaction,uid:string,ref:FirebaseFirestore.DocumentReference,session:ImportSessionRecord){
  try{await linkedHandoff(tx,uid,ref,session);}catch(e){if(e instanceof HandoffRefusal||e instanceof JobHandoffRefusal)fail(e instanceof JobHandoffRefusal&&e.code==="session-resource-limit"?"session-resource-limit":"session-record-invalid");throw e;}
}
export async function readImportSessionHandoff(uid:string,input:unknown):Promise<HandoffResult<ImportSessionHandoffView>|WorkerResult<ImportSessionHandoffView>>{return handoffSafe(async()=>{
  uidCheck(uid);const request=handoffTake(decodeReadImportSessionHandoffRequest(input)),ref=refs(uid).sessions.doc(request.sessionId);
  return getAdminDb().runTransaction(async tx=>{await account(tx,uid,request.accountId,false);const session=await owned(tx,ref,uid,request.accountId);if(!session){const {readArchivedHandoffEvidence}=await import("./import-source-retention");const held=await readArchivedHandoffEvidence(tx,uid,request.accountId,request.sessionId);return handoffView(held.archive.handoff,held.job);}return linkedHandoff(tx,uid,ref,session);});
});}
export async function approveImportSessionPreview(uid:string,input:unknown):Promise<HandoffResult<ImportSessionHandoffView>|WorkerResult<ImportSessionHandoffView>>{return handoffSafe(async()=>{
  uidCheck(uid);const request=handoffTake(decodeApproveImportSessionRequest(input)),ref=refs(uid).sessions.doc(request.sessionId),now=new Date().toISOString();
  const committed=await getAdminDb().runTransaction(async tx=>{
    const current=await getAccount(uid,request.accountId,tx);if(!current)fail("account-not-found");
    const session=await owned(tx,ref,uid,request.accountId);if(!session){const {readArchivedHandoffEvidence}=await import("./import-source-retention");const held=await readArchivedHandoffEvidence(tx,uid,request.accountId,request.sessionId);if(held.archive.handoff.receipt.draftRevision!==request.expectedRevision||held.archive.handoff.candidate.previewDigest!==request.previewDigest)handoffFail("handoff-record-invalid");return {view:handoffView(held.archive.handoff,held.job),learning:null};}
    if(session.draftRevision!==request.expectedRevision)throw new Refusal({ok:false,code:"stale-revision",currentRevision:session.draftRevision});
    if(session.previewDigest!==request.previewDigest)previewFail("stale-preview");
    if(session.state==="job-linked"){
      const evidence=await linkedHandoffEvidence(tx,uid,ref,session),qdoc=await tx.get(prepareQueueRef(uid,evidence.record.jobId)),cdoc=await tx.get(prepareCleanupRef(uid,session.sessionId));
      const queue=qdoc.exists||current.status==="active"?await prepareQueuePublication(tx,uid,session.accountId,evidence.record.jobId,evidence.job,evidence.record.receipt.accountContextDigest,"generic-approved",now):null;
      if(cdoc.exists)await prepareCleanupPublication(tx,uid,session.accountId,session.sessionId,evidence.record.jobId,evidence.record.approvedAt);
      if(queue?.create){if(await currentWorkerAccount(tx,uid,session.accountId)!==evidence.record.receipt.accountContextDigest)throw new WorkerControlRefusal("worker-account-context-changed");tx.create(queue.ref,queue.queue);}
      return {view:evidence.view,learning:null};
    }
    if(current.status!=="active")fail("account-inactive");supported(session);if(session.state!=="preview-ready")fail("session-state-conflict");
    const docs=await children(tx,ref),stored=storedPreview(docs.preview.docs,session);
    if(stored.record.receipt.version===2&&!financialV2WritesEnabled())handoffFail("financial-writes-disabled");
    if(stored.record.receipt.version===2?(!request.financialAcknowledgment||request.financialAcknowledgment.financialSummaryDigest!==stored.record.receipt.financialSummaryDigest):request.financialAcknowledgment!==undefined)handoffFail("handoff-request-invalid");
    const replayed=await previewReplay(tx,uid,ref,session,stored.record.receipt.builtAt,stored.record.receipt.evaluatorVersion);
    if(replayed.record.receipt.accountContextDigest!==stored.record.receipt.accountContextDigest)previewFail("account-context-changed");
    if(replayed.record.previewDigest!==stored.record.previewDigest)previewFail("stale-preview");
    const receipt=replayed.record.receipt;
    const bindings={ownerUid:uid,accountId:session.accountId,sessionId:session.sessionId,draftRevision:session.draftRevision,previewDigest:replayed.record.previewDigest,artifactDigest:receipt.artifactDigest,retainedDigest:receipt.retainedDigest,structuralSchemaFingerprint:receipt.structuralSchemaFingerprint,mappingDigest:receipt.mappingDigest,mappingRevision:receipt.mappingRevision,confirmationDigest:receipt.confirmationDigest,workflowContextDigest:receipt.workflowContextDigest,accountContextDigest:receipt.accountContextDigest,evidenceDigest:replayed.record.evidenceDigest,duplicateSnapshotDigest:replayed.record.duplicateSnapshotDigest};
    const candidate=handoffTake(checkGenericPreviewApproval({record:stored.record,evaluation:replayed.evaluation,current:bindings}));
    const loaded=await load(tx,ref,session);if(!loaded.draft||!loaded.draft.draft.workflowContext||!validSavedReference(loaded.draft.selectedTemplate))handoffFail("handoff-record-invalid");
    const learningLayout=approvedImportLearningLayout(session,loaded,replayed.evaluation,candidate.work.length);
    const prepared=await prepareHandoffJobWrites(tx,uid,session.accountId,candidate.work,now);
    const queue=await prepareQueuePublication(tx,uid,session.accountId,prepared.id,prepared.job,receipt.accountContextDigest,"generic-approved",now);
    const cleanup=await prepareCleanupPublication(tx,uid,session.accountId,session.sessionId,prepared.id,now);
    const acknowledgment={version:1 as const,kind:"source-characteristics" as const,sessionId:session.sessionId,ownerUid:uid,accountId:session.accountId,draftRevision:session.draftRevision,artifactDigest:receipt.artifactDigest,structuralSchemaFingerprint:receipt.structuralSchemaFingerprint,mappingDigest:receipt.mappingDigest,mappingRevision:receipt.mappingRevision,accountContextDigest:receipt.accountContextDigest,context:loaded.draft.draft.workflowContext,confirmedAt:now};
    const {work,...privateCandidate}=candidate;void work;
    const binding={version:receipt.version,...(receipt.version===2?{financialSummaryDigest:receipt.financialSummaryDigest,financialAcknowledgment:{version:1 as const,financialSummaryDigest:receipt.financialSummaryDigest,confirmed:true as const,ownerUid:uid,accountId:session.accountId,sessionId:session.sessionId,draftRevision:session.draftRevision,previewDigest:stored.record.previewDigest,confirmedAt:now}}:{}),candidate:privateCandidate,receipt:stored.record.receipt,duplicateSnapshotDigest:stored.record.duplicateSnapshotDigest,jobId:prepared.id,phase1PlanDigest:prepared.job.planDigest,workCount:candidate.work.length,planShardCount:prepared.job.planShards,acknowledgment,selectedTemplate:loaded.draft.selectedTemplate,approvedAt:now};
    const record=handoffTake(decodeImportSessionHandoffRecord({...binding,handoffDigest:importSessionHandoffDigest(binding)}));
    const root={...session,state:"job-linked" as const,approvedJobId:prepared.id,safeFailureCode:null,updatedAt:now};
    const draft={...loaded.draft,workflowAcknowledgment:acknowledgment,updatedAt:now};
    const writes=[...prepared.writes,...(queue.create?[{ref:queue.ref,data:queue.queue}]:[]),...(cleanup.create?[{ref:cleanup.ref,data:cleanup.cleanup}]:[]),{ref:ref.collection("handoff").doc("record"),data:{version:1,payload:record}},{ref,data:root},{ref:ref.collection("state").doc("draft"),data:draft}];
    if(!handoffPublicationWithinBudget(writes.map(item=>({path:item.ref.path,data:item.data}))))fail("session-resource-limit");bounded(draft,L.draftDocumentBytes);
    if(queue.create)tx.create(queue.ref,queue.queue);if(cleanup.create)tx.create(cleanup.ref,cleanup.cleanup);for(const item of prepared.writes)tx.create(item.ref,item.data);tx.create(ref.collection("handoff").doc("record"),{version:1,payload:record});tx.set(ref,root);tx.set(ref.collection("state").doc("draft"),draft);
    return {view:handoffView(record,prepared.job),learning:learningLayout?{layout:learningLayout,platformRevision:session.platformRevision!,receiptDigest:digest(record.receipt),jobId:record.jobId}:null};
  });
  if(committed.learning){
    const snapshot=committed.learning;
    try{await getAdminDb().runTransaction(async tx=>{
      await account(tx,uid,request.accountId,true);const linked=await owned(tx,ref,uid,request.accountId);
      if(!linked||linked.state!=="job-linked"||linked.approvedJobId!==snapshot.jobId||linked.platformRevision!==snapshot.platformRevision)fail("session-record-invalid");
      const evidence=await linkedHandoffEvidence(tx,uid,ref,linked);
      if(digest(evidence.record.receipt)!==snapshot.receiptDigest||evidence.record.jobId!==snapshot.jobId)fail("session-record-invalid");
      const writes=await prepareApprovedLayoutLearningWrites(tx,uid,linked,snapshot.layout);
      for(const item of writes)tx.set(item.ref,item.data);
    });}catch{try{console.info("import-learning-skipped",{version:1,count:1});}catch{/* Optional logging must not change an approved import result. */}}
  }
  return committed.view;
});}
