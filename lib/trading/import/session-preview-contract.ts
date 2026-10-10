import { isCurrency } from "../money.ts";
import { isImportFinancialSummary, financialSummaryDigest } from "../financial-knowledge.ts";
import { digest } from "./event-identity.ts";
import { parseDecimal, compareDecimal, decimalFromInt } from "../decimal.ts";
import { hasOnlyKeys, inspectBoundedJson, isPlainRecord } from "./contract-runtime.ts";
import { decodeImportSessionRequest, type ImportSessionResult } from "./session-contract.ts";
import type { GenericImportPreviewReceipt as LegacyGenericImportPreviewReceipt, ImportSessionState } from "./workflow-contract.ts";
import { PHASE_3_WORKFLOW_LIMITS as L } from "./workflow-contract.ts";

export type GenericImportPreviewReceipt = LegacyGenericImportPreviewReceipt | (Omit<LegacyGenericImportPreviewReceipt,"version"|"evaluatorVersion"|"legacyCompatibility"> & {version:2;evaluatorVersion:2;legacyCompatibility:"not-evaluated"|"compatible"|"financial"|"blocked";financialSummary:import("../financial-knowledge.ts").ImportFinancialSummary;financialSummaryDigest:string});

export interface BuildImportSessionPreviewRequest { version: 1; accountId: string; sessionId: string; expectedRevision: number }
export interface ReadImportSessionPreviewRequest { version: 1; accountId: string; sessionId: string; previewDigest: string }
export interface ReadImportSessionPreviewPageRequest extends ReadImportSessionPreviewRequest { pageIndex: number }
export interface ReturnImportSessionToReviewRequest extends ReadImportSessionPreviewRequest { expectedRevision: number }
export interface ImportPreviewDiagnostic { code: string; message: string; sourceOrdinal: number | null; severity: "blocking" | "warning" }
export interface ImportPreviewDisplayTrade {
  symbol: string; direction: "long" | "short" | null; status: "open" | "closed" | null;
  quantity: string | null; fills: number; openedAt: string | null; closedAt: string | null;
  feesTotalMinor: number | null; netPnlMinor: number | null;
  feesAvailability: "known" | "unavailable"; feesReason: string | null;
  netPnlAvailability: "known" | "unavailable"; netPnlReason: string | null;
  financial?: {version:2;computedGrossMinor:number;netBasis:"historical"|"calculated"|"source-reported"|"user-confirmed"|null;costBasis:"historical"|"calculated"|"source-reported"|"user-confirmed"|null;group:{groupId:string;memberCount:number;reportedNetMinor:number|null;currency:string;accountingDay:string|null}|null};
  classification: "new" | "already-imported" | "overlapping"; problem: string | null;
}
export interface ImportSessionPreviewPage { version: 1|2; pageIndex: number; pageCount: number; trades: readonly ImportPreviewDisplayTrade[] }
type PublicReceipt<T> = T extends GenericImportPreviewReceipt ? Omit<T,"ownerUid"|"accountId"|"sessionId"> : never;
export type ImportSessionPreviewSummary = PublicReceipt<GenericImportPreviewReceipt>;
export interface ImportSessionPreviewView {
  version: 1|2; accountId: string; sessionId: string; state: Extract<ImportSessionState, "preview-ready">; draftRevision: number;
  previewDigest: string; receipt: ImportSessionPreviewSummary; pageCount: number;
  diagnostics: readonly ImportPreviewDiagnostic[];
}
export type ImportSessionPreviewResult<T> = ImportSessionResult<T> | {
  ok: false; code: "preview-request-invalid" | "preview-version-unsupported" | "preview-record-invalid"
    | "financial-scope-unsupported" | "preview-mapping-not-executable" | "preview-not-found" | "stale-preview" | "account-context-changed" | "origin-unavailable";
  diagnostics?: readonly ImportPreviewDiagnostic[];
};
export function isPreviewHash(input: unknown): input is string { return typeof input === "string" && /^[a-f0-9]{64}$/.test(input); }
export function isPreviewTimestamp(input: unknown): input is string {
  return typeof input === "string" && input.length === 24 && Number.isFinite(Date.parse(input)) && new Date(input).toISOString() === input;
}
export function exactPreviewRecord(input: unknown, keys: readonly string[]): input is Record<string, unknown> {
  try { return !inspectBoundedJson(input) && hasOnlyKeys(input, keys) && keys.every((key) => Object.hasOwn(input as object, key)); }
  catch { return false; }
}
function request(input: unknown, extras: readonly string[]): ImportSessionPreviewResult<Record<string, unknown>> {
  try {
    const inspected = inspectBoundedJson(input);
    if (inspected) return { ok: false, code: inspected.code === "resource-limit" ? "session-resource-limit" : "preview-request-invalid" };
    if (!exactPreviewRecord(input, ["version", "accountId", "sessionId", ...extras])) return { ok: false, code: "preview-request-invalid" };
    if (input.version !== 1) return { ok: false, code: Number.isSafeInteger(input.version) ? "preview-version-unsupported" : "preview-request-invalid" };
    const session = decodeImportSessionRequest({ accountId: input.accountId, sessionId: input.sessionId });
    if (!session.ok) return session;
    if (extras.includes("expectedRevision") && (!Number.isSafeInteger(input.expectedRevision) || (input.expectedRevision as number) < 1)
      || extras.includes("previewDigest") && !isPreviewHash(input.previewDigest)
      || extras.includes("pageIndex") && (!Number.isSafeInteger(input.pageIndex) || (input.pageIndex as number) < 0)) return { ok: false, code: "preview-request-invalid" };
    return { ok: true, value: structuredClone(input) };
  } catch { return { ok: false, code: "preview-request-invalid" }; }
}
export function decodeBuildImportSessionPreviewRequest(input: unknown) { return request(input, ["expectedRevision"]) as ImportSessionPreviewResult<BuildImportSessionPreviewRequest>; }
export function decodeReadImportSessionPreviewRequest(input: unknown) { return request(input, ["previewDigest"]) as ImportSessionPreviewResult<ReadImportSessionPreviewRequest>; }
export function decodeReadImportSessionPreviewPageRequest(input: unknown) { return request(input, ["previewDigest", "pageIndex"]) as ImportSessionPreviewResult<ReadImportSessionPreviewPageRequest>; }
export function decodeReturnImportSessionToReviewRequest(input: unknown) { return request(input, ["previewDigest", "expectedRevision"]) as ImportSessionPreviewResult<ReturnImportSessionToReviewRequest>; }

const receiptKeys = ["version", "evaluatorVersion", "mode", "ownerUid", "accountId", "sessionId", "artifactDigest", "retainedDigest", "structuralSchemaFingerprint", "draftRevision", "mappingDigest", "mappingRevision", "confirmationDigest", "workflowContextDigest", "accountContextDigest", "normalizedPlanDigest", "previewResultDigest", "mappingReadiness", "canonicalStatus", "financialCompleteness", "legacyCompatibility", "reconstructionStatus", "duplicateCheckStatus", "importEligibility", "counts", "builtAt"];
const countKeys = ["sourceRows", "candidateEvents", "validEvents", "rejectedEvents", "reconstructedTrades", "blockingDiagnostics", "warningDiagnostics", "suppressedDiagnostics"];
export function decodeGenericImportPreviewReceipt(input: unknown): ImportSessionPreviewResult<GenericImportPreviewReceipt> {
  try {
    const financialVersion = isPlainRecord(input) && input.version === 2;
    if (!exactPreviewRecord(input, financialVersion ? [...receiptKeys,"financialSummary","financialSummaryDigest"] : receiptKeys) || !isPlainRecord(input.counts) || !exactPreviewRecord(input.counts, countKeys)) return { ok: false, code: "preview-record-invalid" };
    const session = decodeImportSessionRequest({ accountId: input.accountId, sessionId: input.sessionId });
    if (!session.ok || (!financialVersion && (input.version !== 1 || input.evaluatorVersion !== 1) || financialVersion && input.evaluatorVersion !== 2) || input.mode !== "generic"
      || typeof input.ownerUid !== "string" || input.ownerUid.length === 0 || input.ownerUid.length > 128
      || !decodeImportSessionRequest({ accountId: input.ownerUid, sessionId: input.sessionId }).ok
      || !["artifactDigest", "retainedDigest", "structuralSchemaFingerprint", "mappingDigest", "confirmationDigest", "workflowContextDigest", "accountContextDigest", "previewResultDigest"].every((key) => isPreviewHash(input[key]))
      || input.normalizedPlanDigest !== null && !isPreviewHash(input.normalizedPlanDigest)
      || ![input.draftRevision, input.mappingRevision].every((n) => Number.isSafeInteger(n) && (n as number) > 0)
      || !isPreviewTimestamp(input.builtAt)
      || input.mappingReadiness !== "executable-mapping"
      || !["not-evaluated", "valid", "blocked"].includes(input.canonicalStatus as string)
      || !["not-evaluated", "complete", "incomplete"].includes(input.financialCompleteness as string)
      || !(financialVersion ? ["not-evaluated","compatible","financial","blocked"] : ["not-evaluated", "compatible", "blocked"]).includes(input.legacyCompatibility as string)
      || !["not-evaluated", "complete", "blocked"].includes(input.reconstructionStatus as string)
      || !["not-checked", "checked", "blocked"].includes(input.duplicateCheckStatus as string)
      || !["blocked", "no-work", "confirmable"].includes(input.importEligibility as string)
      || !Object.values(input.counts).every((n) => Number.isSafeInteger(n) && (n as number) >= 0)) return { ok: false, code: "preview-record-invalid" };
    const counts = input.counts as unknown as GenericImportPreviewReceipt["counts"];
    if (counts.candidateEvents !== counts.sourceRows || counts.validEvents + counts.rejectedEvents !== counts.candidateEvents
      || counts.suppressedDiagnostics > counts.blockingDiagnostics + counts.warningDiagnostics
      || counts.reconstructedTrades > 2000
      || input.canonicalStatus === "valid" && (counts.rejectedEvents !== 0 || counts.validEvents !== counts.candidateEvents)
      || input.financialCompleteness === "complete" && counts.validEvents === 0) return { ok: false, code: "preview-record-invalid" };
    if (financialVersion && (!isImportFinancialSummary(input.financialSummary, counts.reconstructedTrades) || !isPreviewHash(input.financialSummaryDigest) || financialSummaryDigest(input.financialSummary) !== input.financialSummaryDigest)) return {ok:false,code:"preview-record-invalid"};
    if (input.importEligibility === "blocked" && input.normalizedPlanDigest !== null
      || input.canonicalStatus !== "valid" && input.financialCompleteness === "complete"
      || input.canonicalStatus !== "valid" && input.legacyCompatibility !== "not-evaluated"
      || !financialVersion && input.financialCompleteness !== "complete" && input.legacyCompatibility !== "not-evaluated"
      || (financialVersion ? !["compatible","financial"].includes(input.legacyCompatibility as string) : input.legacyCompatibility !== "compatible") && input.reconstructionStatus !== "not-evaluated"
      || input.reconstructionStatus !== "complete" && input.duplicateCheckStatus !== "not-checked") return { ok: false, code: "preview-record-invalid" };
    if (input.importEligibility !== "blocked" && (input.canonicalStatus !== "valid" || !financialVersion && input.financialCompleteness !== "complete"
      || (financialVersion ? !["compatible","financial"].includes(input.legacyCompatibility as string) : input.legacyCompatibility !== "compatible") || input.reconstructionStatus !== "complete" || input.duplicateCheckStatus !== "checked"
      || counts.blockingDiagnostics !== 0 || counts.rejectedEvents !== 0
      || input.importEligibility === "confirmable" && (input.normalizedPlanDigest === null || counts.reconstructedTrades === 0)
      || input.importEligibility === "no-work" && input.normalizedPlanDigest !== null)) return { ok: false, code: "preview-record-invalid" };
    if (new TextEncoder().encode(JSON.stringify(input)).byteLength > L.jobReviewBytes) return { ok: false, code: "session-resource-limit" };
    return { ok: true, value: structuredClone(input) as unknown as GenericImportPreviewReceipt };
  } catch { return { ok: false, code: "preview-record-invalid" }; }
}

export interface ImportSessionPreviewRecord {
  version: 1|2;
  previewDigest: string;
  receipt: GenericImportPreviewReceipt;
  evidenceDigest: string;
  sourceSnapshotDigest: string;
  draftSnapshotDigest: string;
  duplicateSnapshotDigest: string;
  pageDigests: readonly string[];
  diagnostics: readonly ImportPreviewDiagnostic[];
}
export function importPreviewPageDigest(page: ImportSessionPreviewPage): string { return digest(["vertsai.import.preview-page", page.version, page]); }
export function importSessionPreviewDigest(record: Omit<ImportSessionPreviewRecord, "previewDigest">): string { return digest(["vertsai.import.session-preview", record.version, record]); }
const failure = { ok: false as const, code: "preview-record-invalid" as const };
function preflight(input: unknown, maxBytes: number): ImportSessionPreviewResult<unknown> | null {
  try { const issue = inspectBoundedJson(input); if (issue) return { ok: false, code: issue.code === "resource-limit" ? "session-resource-limit" : "preview-record-invalid" };
    if (new TextEncoder().encode(JSON.stringify(input)).byteLength > maxBytes) return { ok: false, code: "session-resource-limit" };
    return null;
  } catch { return failure; }
}
function text(value: unknown, max = 512): value is string { return typeof value === "string" && value.length > 0 && value.length <= max; }
function nullableText(value: unknown, max = 512) { return value === null || text(value, max); }
function diagnosticsValid(value: unknown): value is readonly ImportPreviewDiagnostic[] {
  return Array.isArray(value) && value.length <= 256 && value.every((item) => exactPreviewRecord(item, ["code", "message", "sourceOrdinal", "severity"]) && text(item.code,160) && text(item.message) && (item.sourceOrdinal === null || Number.isSafeInteger(item.sourceOrdinal) && (item.sourceOrdinal as number) >= 0) && ["blocking","warning"].includes(item.severity as string));
}
function availability(value: unknown, state: unknown, reason: unknown) {
  return state === "known" ? Number.isSafeInteger(value) && reason === null : state === "unavailable" && value === null && text(reason);
}
export function decodeImportPreviewDisplayTrade(input: unknown): ImportSessionPreviewResult<ImportPreviewDisplayTrade> {
  const pre = preflight(input,L.displayPageBytes); if (pre) return pre as ImportSessionPreviewResult<ImportPreviewDisplayTrade>;
  if (!exactPreviewRecord(input,["symbol","direction","status","quantity","fills","openedAt","closedAt","feesTotalMinor","feesAvailability","feesReason","netPnlMinor","netPnlAvailability","netPnlReason","classification","problem",...(isPlainRecord(input) && Object.hasOwn(input,"financial") ? ["financial"] : [])])) return failure;
  const quantity = typeof input.quantity === "string" && input.quantity.length <= 128 ? parseDecimal(input.quantity) : null;
  if (!text(input.symbol) || ![null,"long","short"].includes(input.direction as string | null) || ![null,"open","closed"].includes(input.status as string | null)
    || input.quantity !== null && (!quantity || compareDecimal(quantity,decimalFromInt(0)) < 0)
    || !Number.isSafeInteger(input.fills) || (input.fills as number) < 0 || (input.fills as number) > 20_000
    || ![input.openedAt,input.closedAt].every((value) => value === null || isPreviewTimestamp(value))
    || input.openedAt !== null && input.closedAt !== null && (input.closedAt as string) < (input.openedAt as string)
    || !availability(input.feesTotalMinor,input.feesAvailability,input.feesReason)
    || input.feesAvailability === "known" && (input.feesTotalMinor as number) < 0
    || !availability(input.netPnlMinor,input.netPnlAvailability,input.netPnlReason)
    || !["new","already-imported","overlapping"].includes(input.classification as string) || !nullableText(input.problem)) return failure;
  if(input.financial !== undefined){
    const f=input.financial,bases=[null,"historical","calculated","source-reported","user-confirmed"];
    if(!exactPreviewRecord(f,["version","computedGrossMinor","netBasis","costBasis","group"]) || f.version !== 2 || !Number.isSafeInteger(f.computedGrossMinor) || !bases.includes(f.netBasis as string|null) || !bases.includes(f.costBasis as string|null) || (input.netPnlAvailability === "known") !== (f.netBasis !== null) || (input.feesAvailability === "known") !== (f.costBasis !== null)) return failure;
    if(f.group !== null && (!exactPreviewRecord(f.group,["groupId","memberCount","reportedNetMinor","currency","accountingDay"]) || typeof f.group.groupId !== "string" || !/^fg-[a-f0-9]{64}$/.test(f.group.groupId) || !Number.isSafeInteger(f.group.memberCount) || (f.group.memberCount as number)<2 || (f.group.memberCount as number)>128 || f.group.reportedNetMinor !== null && !Number.isSafeInteger(f.group.reportedNetMinor) || !isCurrency(f.group.currency) || f.group.accountingDay !== null && (typeof f.group.accountingDay !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(f.group.accountingDay)) || input.netPnlMinor !== null || f.netBasis !== null))return failure;
  }
  return { ok: true, value: structuredClone(input) as unknown as ImportPreviewDisplayTrade };
}
export function decodeImportSessionPreviewPage(input: unknown): ImportSessionPreviewResult<ImportSessionPreviewPage> {
  const pre = preflight({ version: 1, payload: input },L.displayPageBytes); if (pre) return pre as ImportSessionPreviewResult<ImportSessionPreviewPage>;
  if (!exactPreviewRecord(input,["version","pageIndex","pageCount","trades"]) || ![1,2].includes(input.version as number)
    || !Number.isSafeInteger(input.pageCount) || (input.pageCount as number) < 1 || (input.pageCount as number) > 20
    || !Number.isSafeInteger(input.pageIndex) || (input.pageIndex as number) < 0 || (input.pageIndex as number) >= (input.pageCount as number)
    || !Array.isArray(input.trades) || input.trades.length < 1 || input.trades.length > L.displayPageRows) return failure;
  for (const trade of input.trades) { const result = decodeImportPreviewDisplayTrade(trade); if (!result.ok) return result; if(input.version===1&&result.value.financial!==undefined)return failure; }
  return { ok: true, value: structuredClone(input) as unknown as ImportSessionPreviewPage };
}
export function decodeImportSessionPreviewRecord(input: unknown): ImportSessionPreviewResult<ImportSessionPreviewRecord> {
  const pre = preflight({ version: 1, payload: input },L.jobReviewBytes); if (pre) return pre as ImportSessionPreviewResult<ImportSessionPreviewRecord>;
  if (!exactPreviewRecord(input,["version","previewDigest","receipt","evidenceDigest","sourceSnapshotDigest","draftSnapshotDigest","duplicateSnapshotDigest","pageDigests","diagnostics"]) || ![1,2].includes(input.version as number)
    || ![input.previewDigest,input.evidenceDigest,input.sourceSnapshotDigest,input.draftSnapshotDigest,input.duplicateSnapshotDigest].every(isPreviewHash)
    || !Array.isArray(input.pageDigests) || input.pageDigests.length > 20 || !input.pageDigests.every(isPreviewHash) || new Set(input.pageDigests).size !== input.pageDigests.length
    || !diagnosticsValid(input.diagnostics)) return failure;
  const receipt = decodeGenericImportPreviewReceipt(input.receipt); if (!receipt.ok) return receipt;
  const counts = receipt.value.counts;
  if (input.version !== receipt.value.version) return failure;
  if (counts.reconstructedTrades > 2000 || input.pageDigests.length !== Math.ceil(counts.reconstructedTrades / 100)
    || counts.blockingDiagnostics + counts.warningDiagnostics !== input.diagnostics.length + counts.suppressedDiagnostics
    || input.diagnostics.filter((item) => item.severity === "blocking").length > counts.blockingDiagnostics
    || input.diagnostics.filter((item) => item.severity === "warning").length > counts.warningDiagnostics) return failure;
  const record = input as unknown as ImportSessionPreviewRecord;
  const { previewDigest, ...bound } = record;
  if (previewDigest !== importSessionPreviewDigest(bound)) return failure;
  return { ok: true, value: structuredClone(record) };
}
export function decodeImportSessionPreviewView(input: unknown): ImportSessionPreviewResult<ImportSessionPreviewView> {
  const pre = preflight(input,L.jobReviewBytes); if (pre) return pre as ImportSessionPreviewResult<ImportSessionPreviewView>;
  if (!exactPreviewRecord(input,["version","accountId","sessionId","state","draftRevision","previewDigest","receipt","pageCount","diagnostics"]) || ![1,2].includes(input.version as number) || input.state !== "preview-ready" || !isPreviewHash(input.previewDigest)
    || !exactPreviewRecord(input.receipt,[...receiptKeys,...(isPlainRecord(input.receipt) && input.receipt.version === 2 ? ["financialSummary","financialSummaryDigest"] : [])].filter((key) => !["ownerUid","accountId","sessionId"].includes(key))) || !diagnosticsValid(input.diagnostics)) return failure;
  const receipt = decodeGenericImportPreviewReceipt({ ...input.receipt, ownerUid: "preview-owner", accountId: input.accountId, sessionId: input.sessionId }); if (!receipt.ok) return receipt;
  if (input.version !== receipt.value.version || input.draftRevision !== receipt.value.draftRevision
    || !Number.isSafeInteger(input.pageCount) || (input.pageCount as number) < 0 || (input.pageCount as number) > 20
    || input.pageCount !== Math.ceil(receipt.value.counts.reconstructedTrades / 100)
    || receipt.value.counts.blockingDiagnostics + receipt.value.counts.warningDiagnostics !== input.diagnostics.length + receipt.value.counts.suppressedDiagnostics
    || input.diagnostics.filter((item) => item.severity === "blocking").length > receipt.value.counts.blockingDiagnostics
    || input.diagnostics.filter((item) => item.severity === "warning").length > receipt.value.counts.warningDiagnostics) return failure;
  return { ok: true, value: structuredClone(input) as unknown as ImportSessionPreviewView };
}
