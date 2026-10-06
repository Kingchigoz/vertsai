import "server-only";

import { getAccount } from "@/lib/firestore/accounts";
import { beginImportSession, acceptImportSessionSource, applyImportSessionReview, readImportSession, readImportSessionReview, listImportSessions, removeImportSession } from "@/lib/firestore/import-sessions";
import { CSV_LIMITS, type Delimiter } from "@/lib/trading/import/csv";
import { parseRetainedImportSource, shardRetainedImportSource } from "@/lib/trading/import/retained-source";
import type { ImportSessionReviewActionMutation, ImportSessionReviewActionResult, ImportSessionReviewActionView } from "@/lib/trading/import/session-review-action-contract";
import type { ImportSessionReviewMutation, ImportSessionReviewView } from "@/lib/trading/import/session-review-contract";
import { decodeImportSessionRequest, type ImportSessionResult, type ImportSessionView, type RemovedImportSession } from "@/lib/trading/import/session-contract";
import { PHASE_3_WORKFLOW_LIMITS as L, type ImportSessionRecord } from "@/lib/trading/import/workflow-contract";

function view(session: ImportSessionRecord): ImportSessionView {
  return {
    version: 1, sessionId: session.sessionId, accountId: session.accountId,
    state: session.state as ImportSessionView["state"], mode: "generic", createdAt: session.createdAt,
    updatedAt: session.updatedAt, draftRevision: session.draftRevision,
    reservationExpiresAt: session.state === "awaiting-upload" ? new Date(Date.parse(session.createdAt) + L.unacceptedReservationLifetimeMs).toISOString() : null,
    filename: session.source?.filename ?? null, originalBytes: session.source?.originalBytes ?? null,
    rowCount: session.source ? session.source.metrics.records - 1 : null,
    columnCount: session.source?.schema.columns.length ?? null,
    artifactDigest: session.source?.artifactDigest ?? null,
    structuralSchemaFingerprint: session.source?.fingerprint.structural ?? null,
  };
}
function response<T>(value: T): ImportSessionResult<T> {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength > L.displayPageBytes
    ? { ok: false, code: "session-resource-limit" } : { ok: true, value };
}
function toImportSessionReviewActionView(value: ImportSessionReviewView): ImportSessionReviewActionView {
  return { version: 1, session: view(value.session), report: value.report };
}
function toImportSessionReviewActionMutation(value: ImportSessionReviewMutation): ImportSessionReviewActionMutation {
  return {
    version: 1,
    changed: value.changed,
    invalidatedConfirmationRefs: value.invalidatedConfirmationRefs,
    session: view(value.session),
    report: value.report,
  };
}
function reviewActionResponse<T>(value: T): ImportSessionReviewActionResult<T> {
  const result = { ok: true as const, value };
  return new TextEncoder().encode(JSON.stringify(result)).byteLength > L.jobReviewBytes
    ? { ok: false, code: "session-resource-limit" }
    : result;
}
export async function beginImportSessionForUser(uid: string, input: unknown): Promise<ImportSessionResult<ImportSessionView>> {
  const result = await beginImportSession(uid, input); return result.ok ? response(view(result.value)) : result;
}
export async function getImportSessionForUser(uid: string, input: unknown): Promise<ImportSessionResult<ImportSessionView>> {
  const result = await readImportSession(uid, input); return result.ok ? response(view(result.value.session)) : result;
}
export async function listImportSessionsForUser(uid: string, input: unknown): Promise<ImportSessionResult<readonly ImportSessionView[]>> {
  const result = await listImportSessions(uid, input); return result.ok ? response(result.value.map(view)) : result;
}
export async function removeImportSessionForUser(uid: string, input: unknown): Promise<ImportSessionResult<RemovedImportSession>> {
  return removeImportSession(uid, input);
}
export async function getImportSessionReviewForUser(uid: string, input: unknown): Promise<ImportSessionReviewActionResult<ImportSessionReviewActionView>> {
  const result = await readImportSessionReview(uid, input);
  return result.ok ? reviewActionResponse(toImportSessionReviewActionView(result.value)) : result;
}
export async function applyImportSessionReviewForUser(uid: string, input: unknown): Promise<ImportSessionReviewActionResult<ImportSessionReviewActionMutation>> {
  const result = await applyImportSessionReview(uid, input);
  return result.ok ? reviewActionResponse(toImportSessionReviewActionMutation(result.value)) : result;
}
export async function acceptImportUploadForUser(uid: string, input: unknown, formData: FormData): Promise<ImportSessionResult<ImportSessionView>> {
  const request = decodeImportSessionRequest(input); if (!request.ok) return request;
  try {
    if (!(formData instanceof FormData)) return { ok: false, code: "session-request-invalid" };
    const entries: Array<[string, FormDataEntryValue]> = [];
    for (const entry of formData.entries()) {
      if (entries.length === 3) return { ok: false, code: "session-request-invalid" };
      entries.push(entry);
    }
    if (entries.length !== 3 || !["file", "delimiter", "headerConfirmed"].every((key) => entries.filter(([name]) => name === key).length === 1)) return { ok: false, code: "session-request-invalid" };
    const file = formData.get("file"), delimiter = formData.get("delimiter");
    if (!(file instanceof File) || typeof delimiter !== "string" || !["auto", ",", ";", "\t", "|"].includes(delimiter)
      || formData.get("headerConfirmed") !== "true") return { ok: false, code: "session-request-invalid" };
    const current = await readImportSession(uid, request.value); if (!current.ok) return current;
    const account = await getAccount(uid, request.value.accountId);
    if (!account) return { ok: false, code: "account-not-found" };
    if (account.status !== "active") return { ok: false, code: "account-inactive" };
    if (file.size === 0) return { ok: false, code: "session-request-invalid" };
    if (file.size > CSV_LIMITS.bytes) return { ok: false, code: "source-resource-limit" };
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength > CSV_LIMITS.bytes) return { ok: false, code: "source-resource-limit" };
    if (bytes.byteLength !== file.size) return { ok: false, code: "session-request-invalid" };
    let text: string;
    try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); }
    catch { return { ok: false, code: "source-csv-invalid", reason: "invalid-text", line: null }; }
    const parsed = parseRetainedImportSource({ text, filename: file.name, delimiter: delimiter === "auto" ? null : delimiter as Delimiter });
    if (!parsed.ok) return parsed;
    const bundle = shardRetainedImportSource(parsed.value); if (!bundle.ok) return bundle;
    const accepted = await acceptImportSessionSource(uid, request.value, bundle.value);
    return accepted.ok ? response(view(accepted.value)) : accepted;
  } catch { return { ok: false, code: "session-storage-unavailable" }; }
}
