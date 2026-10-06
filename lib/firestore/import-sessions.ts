import "server-only";
import { evaluateGenericImport, genericPreviewResultDigest } from "@/lib/trading/import/generic-evaluation";
import { evaluateImportMappingDraft } from "@/lib/trading/import/mapping-workflow";
import { genericConfirmationDigest, genericWorkflowContextDigest } from "@/lib/trading/import/generic-provenance";
import { importAccountContextDigest, type GenericImportPreviewReceipt } from "@/lib/trading/import/workflow-contract";
import { IMPORT_BUDGET, ImportSafetyError } from "@/lib/trading/import/jobs";
import { readCoverage, readClaimDocuments, resolveClaimOwner, coverageRef, type ClaimDocument } from "./execution-claims";
import { decodeBuildImportSessionPreviewRequest, decodeReadImportSessionPreviewRequest, decodeReadImportSessionPreviewPageRequest, decodeReturnImportSessionToReviewRequest, decodeImportSessionPreviewRecord, decodeImportSessionPreviewPage, decodeImportSessionPreviewView, importSessionPreviewDigest, importPreviewPageDigest, type ImportSessionPreviewRecord, type ImportSessionPreviewPage, type ImportSessionPreviewView, type ImportSessionPreviewResult } from "@/lib/trading/import/session-preview-contract";

import { getAdminDb } from "@/lib/firestore/admin";
import { getAccount } from "@/lib/firestore/accounts";
import { hasOnlyKeys, inspectBoundedJson, isPlainRecord } from "@/lib/trading/import/contract-runtime";
import { digest } from "@/lib/trading/import/event-identity";
import { createEmptyImportMappingDraft, decodeImportMappingDraft } from "@/lib/trading/import/mapping-draft";
import { applyImportMappingReviewCommand, reviewImportMappingReviewState } from "@/lib/trading/import/mapping-review-state";
import { shardRetainedImportSource, verifyRetainedImportSource } from "@/lib/trading/import/retained-source";
import {
  decodeApplyImportSessionReviewRequest,
  type ImportSessionReviewMutation,
  type ImportSessionReviewResult,
  type ImportSessionReviewView,
} from "@/lib/trading/import/session-review-contract";
import {
  decodeBeginImportSessionRequest, decodeImportSessionRequest, decodeListImportSessionsRequest,
  decodeRemoveImportSessionRequest, decodeImportSessionQuota,
  type ImportSessionFailure, type ImportSessionResult, type ImportSessionQuota,
  type LoadedImportSession, type RemovedImportSession,
} from "@/lib/trading/import/session-contract";
import { PHASE_3_WORKFLOW_LIMITS as L, type ImportSessionRecord, type ImportDraftRecord } from "@/lib/trading/import/workflow-contract";

type Tx = FirebaseFirestore.Transaction;
type Ref = FirebaseFirestore.DocumentReference;
const encoder = new TextEncoder();
const rootKeys = ["version", "sessionId", "ownerUid", "accountId", "state", "mode", "createdAt", "updatedAt", "source", "draftRevision", "previewDigest", "approvedJobId", "safeFailureCode"];
const draftKeys = ["version", "ownerUid", "accountId", "sessionId", "draftRevision", "structuralSchemaFingerprint", "draft", "assembledSpecification", "confirmations", "workflowAcknowledgment", "selectedTemplate", "updatedAt"];
class Refusal extends Error {
  readonly result: ImportSessionFailure;
  constructor(result: ImportSessionFailure) {
    super(result.code);
    this.result = result;
  }
}
function fail(code: Exclude<ImportSessionFailure["code"], "stale-revision" | "source-csv-invalid">): never { throw new Refusal({ ok: false, code }); }
function take<T>(result: ImportSessionResult<T>): T { if (!result.ok) throw new Refusal(result); return result.value; }
async function safe<T>(
  work: () => Promise<T>,
): Promise<ImportSessionResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    return error instanceof Refusal
      ? error.result
      : { ok: false, code: "session-storage-unavailable" };
  }
}
function uidCheck(uid: string) {
  if (typeof uid !== "string" || uid.length > 128 || !decodeListImportSessionsRequest({ accountId: uid }).ok) fail("session-request-invalid");
}
function refs(uid: string) {
  const user = getAdminDb().collection("users").doc(uid);
  return { sessions: user.collection("importSessions"), quota: user.collection("importWorkflowMeta").doc("limits") };
}
function bytes(value: unknown) { return encoder.encode(JSON.stringify(value)).byteLength; }
function bounded(value: unknown, maximum: number) { if (bytes(value) > maximum) fail("session-resource-limit"); }
function detached<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }
function exact(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  try { return !inspectBoundedJson(value) && hasOnlyKeys(value, keys) && keys.every((key) => Object.hasOwn(value as object, key)); }
  catch { return false; }
}
function iso(value: unknown): value is string {
  return typeof value === "string" && value.length === 24 && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}
function hash(value: unknown) { return typeof value === "string" && /^[0-9a-f]{64}$/.test(value); }
function version(value: unknown) {
  if (value !== 1) fail(Number.isSafeInteger(value) ? "session-version-unsupported" : "session-record-invalid");
}
function envelope(input: unknown, uid: string, sessionId: string): ImportSessionRecord {
  if (!exact(input, rootKeys)) fail("session-record-invalid");
  version(input.version);
  bounded(input, L.sourceShardBytes);
  if (input.ownerUid !== uid || input.sessionId !== sessionId || !hash(sessionId)
    || !decodeListImportSessionsRequest({ accountId: input.accountId }).ok
    || !iso(input.createdAt) || !iso(input.updatedAt) || input.updatedAt < input.createdAt
    || !Number.isSafeInteger(input.draftRevision) || (input.draftRevision as number) < 0
    || !["generic", "legacy-ttp"].includes(input.mode as string)
    || !["awaiting-upload", "reviewing", "preview-ready", "confirming", "job-linked"].includes(input.state as string)
    || (input.previewDigest !== null && !hash(input.previewDigest))
    || (input.approvedJobId !== null && !hash(input.approvedJobId))
    || (input.safeFailureCode !== null && !["storage-unavailable", "source-unavailable", "source-integrity-invalid", "resource-limit", "stale-revision", "stale-preview", "account-context-changed", "origin-unavailable", "handoff-incomplete"].includes(input.safeFailureCode as string))) fail("session-record-invalid");
  if (input.state === "awaiting-upload") {
    if (input.source !== null || input.draftRevision !== 0 || input.previewDigest !== null || input.approvedJobId !== null) fail("session-record-invalid");
  } else {
    if (!isPlainRecord(input.source) || (input.draftRevision as number) < 1) fail("session-record-invalid");
    if (["reviewing", "preview-ready"].includes(input.state as string) && input.approvedJobId !== null) fail("session-record-invalid");
    if (input.state === "reviewing" && input.previewDigest !== null) fail("session-record-invalid");
    if (input.state !== "reviewing" && !hash(input.previewDigest)) fail("session-record-invalid");
    if (["confirming", "job-linked"].includes(input.state as string) && !hash(input.approvedJobId)) fail("session-record-invalid");
  }
  return structuredClone(input) as unknown as ImportSessionRecord;
}
function supported(session: ImportSessionRecord) {
  if (session.mode !== "generic" || !["awaiting-upload", "reviewing", "preview-ready"].includes(session.state)) fail("session-state-conflict");
}
function expired(session: ImportSessionRecord, now: string) {
  return session.state === "awaiting-upload" && Date.parse(now) - Date.parse(session.createdAt) >= L.unacceptedReservationLifetimeMs;
}
async function account(tx: Tx, uid: string, accountId: string, active: boolean) {
  const current = await getAccount(uid, accountId, tx);
  if (!current) fail("account-not-found");
  if (active && current.status !== "active") fail("account-inactive");
}
async function owned(tx: Tx, ref: Ref, uid: string, accountId: string): Promise<ImportSessionRecord | null> {
  const doc = await tx.get(ref);
  if (!doc.exists) return null;
  const session = envelope(doc.data(), uid, ref.id);
  if (session.accountId !== accountId) fail("session-not-found");
  return session;
}
function accountKey(accountId: string) { return digest(["vertsai.import.session-account-quota", 1, accountId]); }
function countsFor(sessions: ImportSessionRecord[]) {
  const counts: Record<string, number> = Object.create(null);
  for (const session of sessions) { const key = accountKey(session.accountId); counts[key] = (counts[key] ?? 0) + 1; }
  return counts;
}
async function inventory(tx: Tx, uid: string) {
  const r = refs(uid);
  const quotaDoc = await tx.get(r.quota);
  const docs = await tx.get(r.sessions.limit(L.sessionsPerUid + 1));
  if (docs.size > L.sessionsPerUid) fail("session-record-invalid");
  const sessions = docs.docs.map((doc) => envelope(doc.data(), uid, doc.id));
  const quota: ImportSessionQuota = quotaDoc.exists ? take(decodeImportSessionQuota(quotaDoc.data()))
    : { version: 1, sessionCount: 0, sessionCountsByAccount: {}, savedMappingCount: 0 };
  if (!quotaDoc.exists && sessions.length) fail("session-record-invalid");
  const actual = countsFor(sessions);
  if (quota.sessionCount !== sessions.length || Object.keys(actual).length !== Object.keys(quota.sessionCountsByAccount).length
    || Object.entries(actual).some(([key, count]) => quota.sessionCountsByAccount[key] !== count)) fail("session-record-invalid");
  bounded(quota, L.uploadMetadataBytes);
  return { sessions, quota };
}
function nextQuota(sessions: ImportSessionRecord[], savedMappingCount: number): ImportSessionQuota {
  const quota = take(decodeImportSessionQuota({ version: 1, sessionCount: sessions.length, sessionCountsByAccount: countsFor(sessions), savedMappingCount }));
  bounded(quota, L.uploadMetadataBytes); return quota;
}
async function children(tx: Tx, ref: Ref) {
  const source = await tx.get(ref.collection("source").limit(L.sourceShards + 1));
  const state = await tx.get(ref.collection("state").limit(2));
  if (source.size > L.sourceShards || source.docs.some((doc) => !/^(0[0-9]|1[0-5])$/.test(doc.id))
    || state.size > 1 || state.docs.some((doc) => doc.id !== "draft")) fail("session-record-invalid");
  const preview = await tx.get(ref.collection("preview").limit(22));
  if (preview.size > 21 || preview.docs.some((doc) => !/^(record|page-00(?:0[0-9]|1[0-9]))$/.test(doc.id))) fail("session-record-invalid");
  return { source, state, preview };
}
async function load(tx: Tx, ref: Ref, session: ImportSessionRecord): Promise<LoadedImportSession> {
  supported(session);
  const docs = await children(tx, ref);
  if (session.state === "awaiting-upload") {
    if (docs.source.size || docs.state.size || docs.preview.size) fail("session-record-invalid");
    return { session, source: null, draft: null };
  }
  if (session.state === "reviewing" && docs.preview.size) fail("session-record-invalid");
  if (session.state === "preview-ready") storedPreview(docs.preview.docs,session);
  const shards = docs.source.docs.map((doc) => doc.data());
  // Firestore field ordering is not part of source identity; document IDs are.
  for (let i = 0; i < docs.source.docs.length; i++) if (docs.source.docs[i].id !== String(i).padStart(2, "0")) fail("source-integrity-invalid");
  const source = take(verifyRetainedImportSource({ manifest: session.source, shards }));
  if (docs.state.size !== 1) fail("session-record-invalid");
  const data = docs.state.docs[0].data();
  if (!exact(data, draftKeys)) fail("session-record-invalid");
  version(data.version); bounded(data, L.draftDocumentBytes);
  if (data.ownerUid !== session.ownerUid || data.accountId !== session.accountId || data.sessionId !== session.sessionId
    || data.draftRevision !== session.draftRevision || data.structuralSchemaFingerprint !== session.source!.fingerprint.structural
    || !iso(data.updatedAt) || data.updatedAt < session.createdAt || data.updatedAt > session.updatedAt
    || data.assembledSpecification !== null || data.workflowAcknowledgment !== null || data.selectedTemplate !== null
    || !Array.isArray(data.confirmations)) fail("session-record-invalid");
  const decoded = decodeImportMappingDraft(data.draft);
  if (!decoded.ok) fail(decoded.code === "workflow-resource-limit" ? "session-resource-limit" : "session-record-invalid");
  const reviewed = reviewImportMappingReviewState({
    version: 1,
    source,
    state: {
      version: 1,
      draftRevision: data.draftRevision,
      structuralSchemaFingerprint: data.structuralSchemaFingerprint,
      draft: decoded.value,
      confirmations: data.confirmations,
    },
  });
  if (!reviewed.ok) fail(reviewed.code === "workflow-resource-limit" ? "session-resource-limit" : "session-record-invalid");
  return {
    session,
    source,
    draft: {
      ...data,
      draft: reviewed.value.state.draft,
      confirmations: reviewed.value.state.confirmations,
    } as unknown as ImportDraftRecord,
  };
}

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
        if (docs.source.size || docs.state.size || docs.preview.size) fail("session-record-invalid");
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
      if (docs.source.size || docs.state.size) fail("session-record-invalid");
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
      return load(tx, ref, session);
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
        await load(tx, doc.ref, session); records.push(session);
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
      const next = nextQuota(sessions.filter((item) => item.sessionId !== request.sessionId), quota.savedMappingCount);
      for (const doc of [...docs.source.docs, ...docs.state.docs, ...docs.preview.docs]) tx.delete(doc.ref);
      tx.delete(ref); tx.set(r.quota, next);
      return { sessionId: request.sessionId, removed: true };
    });
  });
}

class PreviewRefusal extends Error {
  constructor(readonly result: Exclude<ImportSessionPreviewResult<never>, { ok: true }>) { super(result.code); }
}
function previewTake<T>(result: ImportSessionPreviewResult<T>): T { if (!result.ok) throw new PreviewRefusal(result); return result.value; }
function previewFail(code: "preview-not-found" | "preview-record-invalid" | "stale-preview" | "account-context-changed" | "preview-mapping-not-executable"): never { throw new PreviewRefusal({ ok: false, code }); }
async function previewSafe<T>(work: () => Promise<T>): Promise<ImportSessionPreviewResult<T>> {
  try { return { ok: true, value: await work() }; }
  catch (error) {
    if (error instanceof Refusal || error instanceof PreviewRefusal) return error.result;
    if (error instanceof ImportSafetyError) return { ok: false, code: error.code === "resource-limit" ? "session-resource-limit" : "stale-preview" };
    return { ok: false, code: "session-storage-unavailable" };
  }
}
function storedPreview(docs: readonly FirebaseFirestore.QueryDocumentSnapshot[], session: ImportSessionRecord) {
  const held = docs.find((doc) => doc.id === "record");
  if (!held || !exact(held.data(),["version","payload"]) || held.data().version !== 1) previewFail("preview-record-invalid");
  const record = previewTake(decodeImportSessionPreviewRecord(held.data().payload));
  if (record.previewDigest !== session.previewDigest || record.receipt.ownerUid !== session.ownerUid || record.receipt.accountId !== session.accountId || record.receipt.sessionId !== session.sessionId || record.receipt.draftRevision !== session.draftRevision || docs.length !== record.pageDigests.length + 1) previewFail("preview-record-invalid");
  const pages: ImportSessionPreviewPage[] = [];
  for (let index = 0; index < record.pageDigests.length; index++) {
    const heldPage = docs.find((doc) => doc.id === `page-${String(index).padStart(4,"0")}`);
    if (!heldPage || !exact(heldPage.data(),["version","payload"]) || heldPage.data().version !== 1) previewFail("preview-record-invalid");
    const page = previewTake(decodeImportSessionPreviewPage(heldPage.data().payload));
    if (page.pageIndex !== index || page.pageCount !== record.pageDigests.length || importPreviewPageDigest(page) !== record.pageDigests[index]) previewFail("preview-record-invalid");
    pages.push(page);
  }
  if (pages.reduce((sum,page) => sum+page.trades.length,0) !== record.receipt.counts.reconstructedTrades) previewFail("preview-record-invalid");
  bounded({ record, pages },IMPORT_BUDGET.previewBytes);
  return { record, pages };
}
function previewView(record: ImportSessionPreviewRecord): ImportSessionPreviewView {
  const { ownerUid: _owner, accountId, sessionId, ...receipt } = record.receipt;
  void _owner;
  return previewTake(decodeImportSessionPreviewView({ version: 1, accountId, sessionId, state: "preview-ready", draftRevision: receipt.draftRevision, previewDigest: record.previewDigest, receipt, pageCount: record.pageDigests.length, diagnostics: record.diagnostics }));
}
async function previewReplay(tx: Tx, uid: string, ref: Ref, session: ImportSessionRecord, now: string) {
  const current = await getAccount(uid,session.accountId,tx); if (!current) fail("account-not-found");
  if (current.status !== "active") fail("account-inactive");
  const loaded = await load(tx,ref,session); if (!loaded.source || !loaded.draft || !session.source) fail("session-record-invalid");
  const mapping = evaluateImportMappingDraft({ version: 1, source: loaded.source, draft: loaded.draft.draft, confirmations: loaded.draft.confirmations });
  if (!mapping.ok) fail(mapping.code === "workflow-resource-limit" || mapping.code === "source-resource-limit" ? "session-resource-limit" : "session-record-invalid");
  if (mapping.value.readiness !== "executable-mapping" || !loaded.draft.draft.workflowContext) throw new PreviewRefusal({ ok: false, code: "preview-mapping-not-executable", diagnostics: mapping.value.diagnostics.slice(0,256).map((item) => ({ code: item.code, message: item.message.slice(0,512), sourceOrdinal: null, severity: "blocking" })) });
  const context = loaded.draft.draft.workflowContext;
  const accountContextDigest = importAccountContextDigest({ version: 1, accountId: current.id, status: current.status, currency: current.currency, markets: current.markets, category: current.category, capitalKind: current.capitalKind, timezone: current.timezone, dayBoundaryMinutes: current.dayBoundaryMinutes });
  if (!accountContextDigest.ok) fail("session-record-invalid");
  const input = { version: 1 as const, source: loaded.source, mapping: mapping.value, confirmations: loaded.draft.confirmations, workflowContext: context, account: current, knownFingerprints: null, now };
  let evaluation = evaluateGenericImport(input);
  let duplicateSnapshotDigest = digest(["vertsai.import.duplicate-snapshot",1,{ kind: "not-checked" }]);
  if (evaluation.candidateWork.length && evaluation.reconstructionStatus === "complete") {
    const coverage = await readCoverage(tx,uid,session.accountId);
    const coverageDocument = await tx.get(coverageRef(uid,session.accountId));
    const documents = new Map<string,ClaimDocument>();
    const families = new Set(evaluation.candidateWork.flatMap((item) => item.identities.map((identity) => identity.family)));
    if (families.size > 400) fail("session-resource-limit");
    for (const item of evaluation.candidateWork) {
      const read = await readClaimDocuments(tx,uid,session.accountId,coverage,item.identities);
      for (const [family,document] of read) documents.set(family,document);
    }
    const ordered = [...documents].sort(([a],[b]) => a.localeCompare(b));
    if (inspectBoundedJson(ordered)) fail("session-record-invalid"); bounded(ordered,IMPORT_BUDGET.claimBytes);
    const coverageBinding = coverageDocument.exists && digest(coverageDocument.data()) === digest(coverage) ? coverage : { kind: "empty-account", token: coverage.token };
    duplicateSnapshotDigest = digest(["vertsai.import.duplicate-snapshot",1,{ coverage: coverageBinding, claims: ordered }]);
    const known: [string,string][] = [];
    try {
      for (const item of evaluation.candidateWork) { const owner = resolveClaimOwner(documents,item.identities,item.tradeId); if (owner) known.push([`trade:${item.tradeId}`,owner]); }
      evaluation = evaluateGenericImport({ ...input, knownFingerprints: known });
    } catch (error) {
      if (!(error instanceof ImportSafetyError) || error.code !== "identity-ambiguous") throw error;
      const diagnostic = { code: "execution-overlap", message: "Existing execution evidence has an ambiguous or partial overlap.", sourceOrdinal: null, severity: "blocking" as const };
      evaluation = { ...evaluation, duplicateCheckStatus: "blocked", counts: { ...evaluation.counts, blockingDiagnostics: evaluation.counts.blockingDiagnostics + 1, suppressedDiagnostics: evaluation.counts.suppressedDiagnostics + (evaluation.diagnostics.length >= 256 ? 1 : 0) }, diagnostics: [...evaluation.diagnostics,diagnostic].slice(0,256) };
      evaluation.previewResultDigest = genericPreviewResultDigest(evaluation);
    }
  }
  if (!evaluation.evidenceDigest) {
    if (evaluation.diagnostics.some((item) => item.code === "financial-scope-unsupported")) throw new PreviewRefusal({ ok: false, code: "financial-scope-unsupported", diagnostics: evaluation.diagnostics });
    if (evaluation.diagnostics.some((item) => item.code === "generic-evidence-resource-limit")) fail("session-resource-limit");
    fail("session-record-invalid");
  }
  const sourceDocs = await tx.get(ref.collection("source").limit(L.sourceShards+1));
  const rawDraft = await tx.get(ref.collection("state").doc("draft"));
  const sourceSnapshotDigest = digest(["vertsai.import.source-snapshot",1,{ manifest: session.source, shards: sourceDocs.docs.map((doc) => doc.data()) }]);
  const draftSnapshotDigest = digest(["vertsai.import.draft-snapshot",1,rawDraft.data()]);
  const receipt: GenericImportPreviewReceipt = { version: 1, evaluatorVersion: 1, mode: "generic", ownerUid: uid, accountId: session.accountId, sessionId: session.sessionId, artifactDigest: session.source.artifactDigest, retainedDigest: session.source.retainedDigest, structuralSchemaFingerprint: session.source.fingerprint.structural, draftRevision: session.draftRevision, mappingDigest: mapping.value.mappingDigest!, mappingRevision: mapping.value.mappingRevision!, confirmationDigest: genericConfirmationDigest(loaded.draft.confirmations), workflowContextDigest: genericWorkflowContextDigest(context), accountContextDigest: accountContextDigest.value, normalizedPlanDigest: evaluation.normalizedPlanDigest, previewResultDigest: evaluation.previewResultDigest, mappingReadiness: "executable-mapping", canonicalStatus: evaluation.canonicalStatus, financialCompleteness: evaluation.financialCompleteness, legacyCompatibility: evaluation.legacyCompatibility, reconstructionStatus: evaluation.reconstructionStatus, duplicateCheckStatus: evaluation.duplicateCheckStatus, importEligibility: evaluation.importEligibility, counts: evaluation.counts, builtAt: now };
  const pageCount = Math.ceil(evaluation.trades.length/L.displayPageRows);
  if (pageCount > 20) fail("session-resource-limit");
  const pages = Array.from({ length: pageCount },(_,index) => previewTake(decodeImportSessionPreviewPage({ version: 1, pageIndex: index, pageCount, trades: evaluation.trades.slice(index*L.displayPageRows,(index+1)*L.displayPageRows) })));
  const bound = { version: 1 as const, receipt, evidenceDigest: evaluation.evidenceDigest, sourceSnapshotDigest, draftSnapshotDigest, duplicateSnapshotDigest, pageDigests: pages.map(importPreviewPageDigest), diagnostics: evaluation.diagnostics };
  const record = previewTake(decodeImportSessionPreviewRecord({ ...bound, previewDigest: importSessionPreviewDigest(bound) }));
  bounded({ record, pages },IMPORT_BUDGET.previewBytes);
  return { record, pages, evaluation };
}
async function currentPreview(tx: Tx, uid: string, ref: Ref, session: ImportSessionRecord, expectedDigest: string) {
  if (session.state !== "preview-ready" || session.previewDigest !== expectedDigest) previewFail("stale-preview");
  const docs = await children(tx,ref); const stored = storedPreview(docs.preview.docs,session);
  const replayed = await previewReplay(tx,uid,ref,session,stored.record.receipt.builtAt);
  if (replayed.record.receipt.accountContextDigest !== stored.record.receipt.accountContextDigest) previewFail("account-context-changed");
  if (replayed.record.previewDigest !== stored.record.previewDigest) previewFail("stale-preview");
  return stored;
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
      const published: ImportSessionRecord = { ...session, state: "preview-ready", previewDigest: built.record.previewDigest, updatedAt: now };
      const recordRef = ref.collection("preview").doc("record"); const recordDocument = { version: 1, payload: built.record };
      const pageDocuments = built.pages.map((page,index) => ({ ref: ref.collection("preview").doc(`page-${String(index).padStart(4,"0")}`), data: { version: 1, payload: page } }));
      bounded({ root: { path: ref.path, data: published }, record: { path: recordRef.path, data: recordDocument }, pages: pageDocuments.map((item) => ({ path: item.ref.path, data: item.data })) },L.sourceAcceptanceTransactionBytes);
      tx.create(recordRef,recordDocument); for (const item of pageDocuments) tx.create(item.ref,item.data); tx.set(ref,published);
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
