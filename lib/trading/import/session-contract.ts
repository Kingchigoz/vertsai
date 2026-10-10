import { hasOnlyKeys, inspectBoundedJson, isPlainRecord } from "./contract-runtime.ts";
import type { RetainedImportSource, RetainedSourceFailure } from "./retained-source.ts";
import { PHASE_3_WORKFLOW_LIMITS as L, type ImportDraftRecord, type ImportSessionRecord } from "./workflow-contract.ts";

export interface BeginImportSessionRequest { accountId: string; requestId: string }
export interface ImportSessionRequest { accountId: string; sessionId: string }
export interface ListImportSessionsRequest { accountId: string }
export interface RemoveImportSessionRequest { accountId: string; sessionId: string; expectedRevision: number }
export interface ImportSessionQuota {
  version: 1;
  sessionCount: number;
  sessionCountsByAccount: Readonly<Record<string, number>>;
  savedMappingCount: number;
}
export interface ImportSessionView {
  version: 1;
  sessionId: string;
  accountId: string;
  state: "awaiting-upload" | "reviewing" | "preview-ready" | "job-linked";
  mode: "generic";
  createdAt: string;
  updatedAt: string;
  draftRevision: number;
  reservationExpiresAt: string | null;
  filename: string | null;
  originalBytes: number | null;
  rowCount: number | null;
  columnCount: number | null;
  artifactDigest: string | null;
  structuralSchemaFingerprint: string | null;
}
export interface LoadedImportSession {
  session: ImportSessionRecord;
  source: RetainedImportSource | null;
  draft: ImportDraftRecord | null;
}
export interface RemovedImportSession { sessionId: string; removed: boolean }
export type ImportSessionFailure = RetainedSourceFailure | {
  ok: false;
  code: "session-request-invalid" | "session-record-invalid" | "session-version-unsupported"
    | "unauthenticated" | "account-not-found" | "account-inactive" | "session-not-found"
    | "session-expired" | "session-state-conflict" | "session-source-conflict"
    | "session-quota-exceeded" | "session-storage-unavailable" | "session-resource-limit";
} | { ok: false; code: "stale-revision"; currentRevision: number };
export type ImportSessionResult<T> = { ok: true; value: T } | ImportSessionFailure;

function id(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 256
    && value.isWellFormed() && !/[\p{Cc}/]/u.test(value) && value !== "." && value !== "..";
}
function sha(value: unknown): value is string {
  return typeof value === "string" && value.length === 64 && /^[0-9a-f]{64}$/.test(value);
}
function request(input: unknown, keys: readonly string[]): ImportSessionResult<Record<string, unknown>> {
  try {
    const issue = inspectBoundedJson(input);
    if (issue) return { ok: false, code: issue.code === "resource-limit" ? "session-resource-limit" : "session-request-invalid" };
    if (!hasOnlyKeys(input, keys) || !keys.every((key) => Object.hasOwn(input as object, key))) return { ok: false, code: "session-request-invalid" };
    const value = input as Record<string, unknown>;
    if (!id(value.accountId)) return { ok: false, code: "session-request-invalid" };
    if (keys.includes("sessionId") && !sha(value.sessionId)) return { ok: false, code: "session-request-invalid" };
    if (keys.includes("requestId") && (typeof value.requestId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value.requestId))) return { ok: false, code: "session-request-invalid" };
    if (keys.includes("expectedRevision") && (!Number.isSafeInteger(value.expectedRevision) || (value.expectedRevision as number) < 0)) return { ok: false, code: "session-request-invalid" };
    return { ok: true, value: { ...value } };
  } catch { return { ok: false, code: "session-request-invalid" }; }
}
export function decodeBeginImportSessionRequest(input: unknown): ImportSessionResult<BeginImportSessionRequest> {
  return request(input, ["accountId", "requestId"]) as ImportSessionResult<BeginImportSessionRequest>;
}
export function decodeImportSessionRequest(input: unknown): ImportSessionResult<ImportSessionRequest> {
  return request(input, ["accountId", "sessionId"]) as ImportSessionResult<ImportSessionRequest>;
}
export function decodeListImportSessionsRequest(input: unknown): ImportSessionResult<ListImportSessionsRequest> {
  return request(input, ["accountId"]) as ImportSessionResult<ListImportSessionsRequest>;
}
export function decodeRemoveImportSessionRequest(input: unknown): ImportSessionResult<RemoveImportSessionRequest> {
  return request(input, ["accountId", "sessionId", "expectedRevision"]) as ImportSessionResult<RemoveImportSessionRequest>;
}
export function decodeImportSessionQuota(input: unknown): ImportSessionResult<ImportSessionQuota> {
  try {
    if (inspectBoundedJson(input)) return { ok: false, code: "session-record-invalid" };
    const keys = ["version", "sessionCount", "sessionCountsByAccount", "savedMappingCount"];
    if (!hasOnlyKeys(input, keys) || !keys.every((key) => Object.hasOwn(input as object, key))) return { ok: false, code: "session-record-invalid" };
    const value = input as Record<string, unknown>;
    if (value.version !== 1) return { ok: false, code: Number.isSafeInteger(value.version) ? "session-version-unsupported" : "session-record-invalid" };
    if (!Number.isSafeInteger(value.sessionCount) || (value.sessionCount as number) < 0 || (value.sessionCount as number) > L.sessionsPerUid
      || !Number.isSafeInteger(value.savedMappingCount) || (value.savedMappingCount as number) < 0 || (value.savedMappingCount as number) > L.savedMappingsPerUid
      || !isPlainRecord(value.sessionCountsByAccount)) return { ok: false, code: "session-record-invalid" };
    const counts: Record<string, number> = Object.create(null);
    const entries = Object.entries(value.sessionCountsByAccount);
    if (entries.length > L.sessionsPerUid) return { ok: false, code: "session-record-invalid" };
    let sum = 0;
    for (const [key, count] of entries) {
      if (!sha(key) || !Number.isSafeInteger(count) || (count as number) < 1 || (count as number) > L.sessionsPerAccount) return { ok: false, code: "session-record-invalid" };
      counts[key] = count as number; sum += count as number;
    }
    if (sum !== value.sessionCount) return { ok: false, code: "session-record-invalid" };
    return { ok: true, value: { version: 1, sessionCount: sum, sessionCountsByAccount: counts, savedMappingCount: value.savedMappingCount as number } };
  } catch { return { ok: false, code: "session-record-invalid" }; }
}
