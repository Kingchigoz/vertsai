import { hasOnlyKeys, inspectBoundedJson } from "./contract-runtime.ts";
import { digest } from "./event-identity.ts";
import { genericImportEvidenceDigest } from "./generic-provenance.ts";
import { genericPreviewResultDigest, type GenericImportEvaluation } from "./generic-evaluation.ts";
import { validateWork, type ImportWorkItem } from "./jobs.ts";
import { decodeImportSessionPreviewRecord, type ImportSessionPreviewRecord } from "./session-preview-contract.ts";

export interface LegacyGenericImportHandoffCandidate {
  version: 1;
  ownerUid: string; accountId: string; sessionId: string; draftRevision: number;
  previewDigest: string; evidenceDigest: string;
  artifactDigest: string; retainedDigest: string; structuralSchemaFingerprint: string;
  mappingDigest: string; mappingRevision: number; confirmationDigest: string;
  workflowContextDigest: string; accountContextDigest: string;
  normalizedPlanDigest: string;
  work: readonly ImportWorkItem[];
}
export type GenericImportHandoffCandidate = LegacyGenericImportHandoffCandidate | (Omit<LegacyGenericImportHandoffCandidate,"version"> & {version:2;financialSummaryDigest:string});
export interface GenericPreviewApprovalBindings {
  ownerUid: string; accountId: string; sessionId: string; draftRevision: number;
  previewDigest: string; artifactDigest: string; retainedDigest: string;
  structuralSchemaFingerprint: string; mappingDigest: string; mappingRevision: number;
  confirmationDigest: string; workflowContextDigest: string; accountContextDigest: string;
  evidenceDigest: string; duplicateSnapshotDigest: string;
}
export function checkGenericPreviewApproval(input: {
  record: ImportSessionPreviewRecord;
  evaluation: GenericImportEvaluation;
  current: GenericPreviewApprovalBindings;
}): { ok: true; value: GenericImportHandoffCandidate } | { ok: false; code: "preview-approval-blocked" | "stale-preview" | "preview-record-invalid" } {
  try {
    if (inspectBoundedJson(input) || !hasOnlyKeys(input,["record","evaluation","current"])) return { ok: false, code: "preview-record-invalid" };
    const decoded = decodeImportSessionPreviewRecord(input.record); if (!decoded.ok) return { ok: false, code: "preview-record-invalid" };
    const record = decoded.value, evaluation = input.evaluation;
    const keys = ["ownerUid","accountId","sessionId","draftRevision","previewDigest","artifactDigest","retainedDigest","structuralSchemaFingerprint","mappingDigest","mappingRevision","confirmationDigest","workflowContextDigest","accountContextDigest","evidenceDigest","duplicateSnapshotDigest"] as const;
    if (!hasOnlyKeys(input.current,keys) || !keys.every((key) => Object.hasOwn(input.current,key))) return { ok: false, code: "preview-record-invalid" };
    for (const key of keys) {
      const expected = key === "previewDigest" || key === "evidenceDigest" || key === "duplicateSnapshotDigest" ? record[key] : record.receipt[key];
      if (input.current[key] !== expected) return { ok: false, code: "stale-preview" };
    }
    if (record.receipt.importEligibility !== "confirmable" || evaluation.importEligibility !== "confirmable"
      || evaluation.canonicalStatus !== "valid" || record.receipt.evaluatorVersion === 1 && (evaluation.financialCompleteness !== "complete" || evaluation.legacyCompatibility !== "compatible") || record.receipt.evaluatorVersion === 2 && !["compatible","financial"].includes(evaluation.legacyCompatibility)
      || evaluation.reconstructionStatus !== "complete" || evaluation.duplicateCheckStatus !== "checked"
      || evaluation.counts.blockingDiagnostics !== 0 || evaluation.counts.rejectedEvents !== 0
      || !evaluation.normalizedPlan?.length || !evaluation.evidence) return { ok: false, code: "preview-approval-blocked" };
    if(evaluation.evaluatorVersion !== record.receipt.evaluatorVersion || evaluation.evaluatorVersion === 2 && record.receipt.evaluatorVersion === 2 && evaluation.financialSummaryDigest !== record.receipt.financialSummaryDigest)return {ok:false,code:"stale-preview"};
    if (evaluation.evidenceDigest !== record.evidenceDigest || genericImportEvidenceDigest(evaluation.evidence) !== record.evidenceDigest
      || genericPreviewResultDigest(evaluation) !== record.receipt.previewResultDigest || evaluation.previewResultDigest !== record.receipt.previewResultDigest
      || digest(["vertsai.import.normalized-plan",1,evaluation.normalizedPlan]) !== record.receipt.normalizedPlanDigest
      || evaluation.normalizedPlanDigest !== record.receipt.normalizedPlanDigest) return { ok: false, code: "stale-preview" };
    validateWork(evaluation.normalizedPlan,record.receipt.accountId);
    const { version, ownerUid, accountId, sessionId, draftRevision, artifactDigest, retainedDigest, structuralSchemaFingerprint, mappingDigest, mappingRevision, confirmationDigest, workflowContextDigest, accountContextDigest } = record.receipt;
    return { ok: true, value: structuredClone({ version, ...(record.receipt.evaluatorVersion === 2 ? {financialSummaryDigest:record.receipt.financialSummaryDigest} : {}), ownerUid, accountId, sessionId, draftRevision, previewDigest: record.previewDigest, evidenceDigest: record.evidenceDigest, artifactDigest, retainedDigest, structuralSchemaFingerprint, mappingDigest, mappingRevision, confirmationDigest, workflowContextDigest, accountContextDigest, normalizedPlanDigest: evaluation.normalizedPlanDigest!, work: evaluation.normalizedPlan }) as GenericImportHandoffCandidate };
  } catch { return { ok: false, code: "preview-approval-blocked" }; }
}
