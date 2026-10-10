import { isCurrency } from "../money.ts";
import { inspectBoundedJson } from "./contract-runtime.ts";
import { exactObject, encodedBytes } from "./saved-mapping-contract.ts";
import { decodeImportSessionRequest } from "./session-contract.ts";
import { decodeImportSessionPreviewView, decodeImportSessionPreviewPage, type ImportSessionPreviewResult, type ImportSessionPreviewView, type ImportSessionPreviewPage } from "./session-preview-contract.ts";
import { decodeImportWorkflowContext, type ImportWorkflowContext } from "./workflow-contract.ts";
export interface PreviewRecoveryRequest { version: 1; accountId: string; sessionId: string }
export interface ImportSessionPreviewRecoveryView {
  version: 1; freshness: "stored-snapshot"; displayCurrency: string | null; preview: ImportSessionPreviewView; workflowContext: ImportWorkflowContext;
  classificationCounts: { new: number; alreadyImported: number; overlapping: number };
}
export function decodePreviewRecoveryRequest(input: unknown): ImportSessionPreviewResult<PreviewRecoveryRequest> {
  try {
    const issue = inspectBoundedJson(input); if (issue) return { ok: false, code: issue.code === "resource-limit" ? "session-resource-limit" : "session-request-invalid" };
    if (encodedBytes(input) > 8192) return { ok: false, code: "session-resource-limit" };
    if (!exactObject(input, ["version", "accountId", "sessionId"]) || input.version !== 1) return { ok: false, code: "session-request-invalid" };
    const decoded = decodeImportSessionRequest({ accountId: input.accountId, sessionId: input.sessionId }); return decoded.ok ? { ok: true, value: { version: 1, ...decoded.value } } : decoded;
  } catch { return { ok: false, code: "session-request-invalid" }; }
}
export function previewRecoveryWithinBudget(result: unknown): boolean { return !inspectBoundedJson(result) && encodedBytes(result) <= 600 * 1024; }
export function projectPreviewRecovery(preview: ImportSessionPreviewView, context: ImportWorkflowContext, pages: readonly ImportSessionPreviewPage[], displayCurrency: string | null): ImportSessionPreviewResult<ImportSessionPreviewRecoveryView> {
  try {
    const validated = decodeImportSessionPreviewView(preview), workflow = decodeImportWorkflowContext(context);
    if (displayCurrency !== null && (typeof displayCurrency !== "string" || displayCurrency !== displayCurrency.toUpperCase() || !isCurrency(displayCurrency))) return { ok: false, code: "preview-record-invalid" };
    if (!validated.ok || !workflow.ok || inspectBoundedJson(pages) || pages.length !== preview.pageCount) return { ok: false, code: "preview-record-invalid" };
    const counts = { new: 0, alreadyImported: 0, overlapping: 0 };
    for (let index = 0; index < pages.length; index++) {
      const page = decodeImportSessionPreviewPage(pages[index]); if (!page.ok || page.value.pageIndex !== index || page.value.pageCount !== pages.length) return { ok: false, code: "preview-record-invalid" };
      for (const trade of page.value.trades) { if (trade.classification === "new") counts.new++; else if (trade.classification === "already-imported") counts.alreadyImported++; else counts.overlapping++; }
    }
    if (counts.new + counts.alreadyImported + counts.overlapping !== preview.receipt.counts.reconstructedTrades || Object.values(counts).some(v => !Number.isSafeInteger(v) || v < 0 || v > 2000)) return { ok: false, code: "preview-record-invalid" };
    const result = { ok: true as const, value: { version: 1 as const, freshness: "stored-snapshot" as const, displayCurrency, preview: validated.value, workflowContext: workflow.value, classificationCounts: counts } };
    return previewRecoveryWithinBudget(result) ? { ok: true, value: structuredClone(result.value) } : { ok: false, code: "session-resource-limit" };
  } catch { return { ok: false, code: "preview-record-invalid" }; }
}
