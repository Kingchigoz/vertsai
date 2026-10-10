import { inspectBoundedJson } from "./contract-runtime.ts";
import { decodeImportSessionRequest, type ImportSessionResult } from "./session-contract.ts";
import { exactObject, encodedBytes, validSavedReference, type SavedMappingReference } from "./saved-mapping-contract.ts";
import { inspectImportSource } from "./inspection.ts";
import { suggestImportMappings, type ImportColumnSuggestion } from "./mapping-suggestions.ts";
import type { RetainedImportSource } from "./retained-source.ts";
import type { ImportDraftRecord, ImportSessionRecord } from "./workflow-contract.ts";

export const INSPECTION_LIMITS = { requestBytes: 8192, resultBytes: 600 * 1024, columns: 8, rows: 5, cellCodePoints: 160 } as const;
export interface InspectionRequest { version: 1; accountId: string; sessionId: string; columnPageIndex: number }
export interface InspectionView {
  version: 1; accountId: string; sessionId: string; state: "reviewing" | "preview-ready"; draftRevision: number;
  artifactDigest: string; structuralSchemaFingerprint: string; filename: string; originalBytes: number;
  delimiter: RetainedImportSource["delimiter"]; rowCount: number; columnCount: number;
  columnPageIndex: number; columnPageCount: number; profileSampledRowCount: number; profileSampleComplete: boolean;
  visibleSampleRowCount: number; visibleSampleComplete: boolean; selectedTemplate: SavedMappingReference | null;
  columns: readonly { ordinal: number; header: string; emptyHeader: boolean; entirelyEmpty: boolean; sampledEmptyCells: number; sampledNonEmptyCells: number }[];
  sampleRows: readonly { sourceOrdinal: number; line: number; cells: readonly { ordinal: number; text: string; truncated: boolean }[] }[];
  suggestions: readonly ImportColumnSuggestion[]; totalSuggestionCount: number; suppressedSuggestionCount: number;
  unmatchedColumnOrdinals: readonly number[];
}
export function inspectionResultWithinBudget(result: unknown): boolean { return !inspectBoundedJson(result) && encodedBytes(result) <= INSPECTION_LIMITS.resultBytes; }
export function decodeInspectionRequest(input: unknown): ImportSessionResult<InspectionRequest> {
  try {
    const issue = inspectBoundedJson(input);
    if (issue) return { ok: false, code: issue.code === "resource-limit" ? "session-resource-limit" : "session-request-invalid" };
    if (encodedBytes(input) > INSPECTION_LIMITS.requestBytes) return { ok: false, code: "session-resource-limit" };
    if (!exactObject(input, ["version", "accountId", "sessionId", "columnPageIndex"]) || input.version !== 1 || !Number.isSafeInteger(input.columnPageIndex) || (input.columnPageIndex as number) < 0 || (input.columnPageIndex as number) > 15) return { ok: false, code: "session-request-invalid" };
    const session = decodeImportSessionRequest({ accountId: input.accountId, sessionId: input.sessionId });
    return session.ok ? { ok: true, value: { version: 1, ...session.value, columnPageIndex: input.columnPageIndex as number } } : session;
  } catch { return { ok: false, code: "session-request-invalid" }; }
}
export function projectImportSessionInspection(input: { session: ImportSessionRecord; source: RetainedImportSource; draft: ImportDraftRecord }, pageIndex: number): ImportSessionResult<InspectionView> {
  try {
    if (inspectBoundedJson(input)) return { ok: false, code: "session-record-invalid" };
    const { session, source, draft } = input;
    if (session.state !== "reviewing" && session.state !== "preview-ready") return { ok: false, code: "session-state-conflict" };
    const inspected = inspectImportSource(source), suggested = suggestImportMappings(source);
    if (!inspected.ok || !suggested.ok || !session.source || !validSavedReference(draft.selectedTemplate) || inspected.value.structuralSchemaFingerprint !== session.source.fingerprint.structural || suggested.value.structuralSchemaFingerprint !== inspected.value.structuralSchemaFingerprint || draft.structuralSchemaFingerprint !== inspected.value.structuralSchemaFingerprint || draft.draftRevision !== session.draftRevision || source.artifactDigest !== session.source.artifactDigest) return { ok: false, code: "session-record-invalid" };
    const columnPageCount = Math.ceil(inspected.value.columnCount / INSPECTION_LIMITS.columns);
    if (!Number.isSafeInteger(pageIndex) || pageIndex < 0 || pageIndex >= columnPageCount) return { ok: false, code: "session-request-invalid" };
    const start = pageIndex * INSPECTION_LIMITS.columns, end = Math.min(start + INSPECTION_LIMITS.columns, inspected.value.columnCount);
    const value: InspectionView = {
      version: 1, accountId: session.accountId, sessionId: session.sessionId, state: session.state, draftRevision: session.draftRevision,
      artifactDigest: session.source.artifactDigest, structuralSchemaFingerprint: inspected.value.structuralSchemaFingerprint,
      filename: session.source.filename, originalBytes: session.source.originalBytes, delimiter: source.delimiter,
      rowCount: inspected.value.rowCount, columnCount: inspected.value.columnCount, columnPageIndex: pageIndex, columnPageCount,
      profileSampledRowCount: inspected.value.sampledRowCount, profileSampleComplete: inspected.value.sampleComplete,
      visibleSampleRowCount: Math.min(source.rows.length, INSPECTION_LIMITS.rows), visibleSampleComplete: source.rows.length <= INSPECTION_LIMITS.rows,
      selectedTemplate: draft.selectedTemplate as SavedMappingReference | null,
      columns: inspected.value.columns.slice(start, end).map(column => ({ ...column, header: source.headers[column.ordinal]! })),
      sampleRows: source.rows.slice(0, INSPECTION_LIMITS.rows).map(row => ({ sourceOrdinal: row.sourceOrdinal, line: row.line, cells: row.cells.slice(start, end).map((cell, index) => { const points = Array.from(cell); return { ordinal: start + index, text: points.slice(0, INSPECTION_LIMITS.cellCodePoints).join(""), truncated: points.length > INSPECTION_LIMITS.cellCodePoints }; }) })),
      suggestions: suggested.value.suggestions.filter(suggestion => suggestion.input.ordinal >= start && suggestion.input.ordinal < end),
      totalSuggestionCount: suggested.value.suggestions.length, suppressedSuggestionCount: suggested.value.suppressedSuggestionCount,
      unmatchedColumnOrdinals: suggested.value.unmatchedColumnOrdinals.filter(ordinal => ordinal >= start && ordinal < end),
    };
    const result = { ok: true as const, value: structuredClone(value) };
    return inspectionResultWithinBudget(result) ? result : { ok: false, code: "session-resource-limit" };
  } catch { return { ok: false, code: "session-record-invalid" }; }
}
