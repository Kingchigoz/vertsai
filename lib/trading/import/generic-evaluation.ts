import type { TradingAccount } from "../accounts.ts";
import type { Instrument } from "../instruments.ts";
import { inspectBoundedJson, hasOnlyKeys } from "./contract-runtime.ts";
import { validateCanonicalImportContract } from "./canonical-validation.ts";
import { digest } from "./event-identity.ts";
import { additiveFinancialObservations, resolveCompleteAuthoritativeObservation, validateFinancialObservations } from "./financial-observations.ts";
import { bridgeCanonicalExecutionsToLegacy } from "./legacy-bridge.ts";
import { mappingSpecificationDigest } from "./mapping-spec.ts";
import type { ImportMappingDraftEvaluation } from "./mapping-workflow.ts";
import { buildPreview, isImportable, type PreviewTrade } from "./preview.ts";
import { validateProvenance, type MappingConfirmation } from "./provenance.ts";
import { buildGenericImportEvidence, validateGenericImportEvidence, genericImportEvidenceDigest, type GenericImportEvidence } from "./generic-provenance.ts";
import { reconstruct } from "./reconstruct.ts";
import type { RetainedImportSource } from "./retained-source.ts";
import { validateWork, type ImportWorkItem } from "./jobs.ts";
import type { ImportWorkflowContext } from "./workflow-contract.ts";
import { isPreviewTimestamp, type ImportPreviewDisplayTrade } from "./session-preview-contract.ts";

export interface GenericEvaluationDiagnostic {
  code: string;
  message: string;
  sourceOrdinal: number | null;
  severity: "blocking" | "warning";
}

export interface GenericImportEvaluation {
  version: 1;
  evaluatorVersion: 1;
  mappingReadiness: ImportMappingDraftEvaluation["readiness"];
  canonicalStatus: "not-evaluated" | "valid" | "blocked";
  financialCompleteness: "not-evaluated" | "complete" | "incomplete";
  legacyCompatibility: "not-evaluated" | "compatible" | "blocked";
  reconstructionStatus: "not-evaluated" | "complete" | "blocked";
  duplicateCheckStatus: "not-checked" | "checked" | "blocked";
  importEligibility: "blocked" | "no-work" | "confirmable";
  counts: {
    sourceRows: number; candidateEvents: number; validEvents: number; rejectedEvents: number;
    reconstructedTrades: number; blockingDiagnostics: number; warningDiagnostics: number; suppressedDiagnostics: number;
  };
  diagnostics: readonly GenericEvaluationDiagnostic[];
  trades: readonly ImportPreviewDisplayTrade[];
  normalizedPlan: readonly ImportWorkItem[] | null;
  normalizedPlanDigest: string | null;
  previewResultDigest: string;
  evidence: GenericImportEvidence | null;
  evidenceDigest: string | null;
  candidateWork: readonly ImportWorkItem[];
}

export interface EvaluateGenericImportInput {
  version: 1;
  source: RetainedImportSource;
  mapping: ImportMappingDraftEvaluation;
  confirmations: readonly MappingConfirmation[];
  workflowContext: ImportWorkflowContext;
  account: TradingAccount;
  knownFingerprints: readonly (readonly [string, string])[] | null;
  now: string;
}

function toDisplay(trade: PreviewTrade): ImportPreviewDisplayTrade {
  return {
    symbol: trade.symbol, direction: trade.direction, status: trade.status, quantity: trade.quantity, fills: trade.fills,
    openedAt: trade.openedAt, closedAt: trade.closedAt, feesTotalMinor: trade.feesTotalMinor,
    feesAvailability: trade.feesTotalMinor === null ? "unavailable" : "known",
    feesReason: trade.feesTotalMinor === null ? trade.problem ?? "Execution costs are unavailable." : null,
    netPnlMinor: trade.netPnlMinor, netPnlAvailability: trade.netPnlMinor === null ? "unavailable" : "known",
    netPnlReason: trade.netPnlMinor === null ? trade.problem ?? "Net P&L is unavailable." : null,
    classification: trade.classification.kind, problem: trade.problem,
  };
}

export function genericPreviewResultDigest(result: GenericImportEvaluation): string {
  return digest(["vertsai.import.generic-preview-result", 1, { evaluatorVersion: result.evaluatorVersion, evidenceDigest: result.evidenceDigest, mappingReadiness: result.mappingReadiness, canonicalStatus: result.canonicalStatus, financialCompleteness: result.financialCompleteness, legacyCompatibility: result.legacyCompatibility, reconstructionStatus: result.reconstructionStatus, duplicateCheckStatus: result.duplicateCheckStatus, importEligibility: result.importEligibility, counts: result.counts, diagnostics: result.diagnostics, trades: result.trades, normalizedPlanDigest: result.normalizedPlanDigest }]);
}
export function evaluateGenericImport(input: EvaluateGenericImportInput): GenericImportEvaluation {
  const result: GenericImportEvaluation = { version: 1, evaluatorVersion: 1, mappingReadiness: "blocked", canonicalStatus: "not-evaluated", financialCompleteness: "not-evaluated", legacyCompatibility: "not-evaluated", reconstructionStatus: "not-evaluated", duplicateCheckStatus: "not-checked", importEligibility: "blocked", counts: { sourceRows: 0, candidateEvents: 0, validEvents: 0, rejectedEvents: 0, reconstructedTrades: 0, blockingDiagnostics: 0, warningDiagnostics: 0, suppressedDiagnostics: 0 }, diagnostics: [], trades: [], normalizedPlan: null, normalizedPlanDigest: null, previewResultDigest: "", evidence: null, evidenceDigest: null, candidateWork: [] };
  const diagnostics: GenericEvaluationDiagnostic[] = [];
  const add = (code: string, message: string, sourceOrdinal: number | null = null) => diagnostics.push({ code, message, sourceOrdinal, severity: "blocking" });
  const finish = () => {
    result.counts.blockingDiagnostics = diagnostics.filter((item) => item.severity === "blocking").length;
    result.counts.warningDiagnostics = diagnostics.filter((item) => item.severity === "warning").length;
    result.counts.suppressedDiagnostics = Math.max(0, diagnostics.length - 256);
    result.diagnostics = diagnostics.slice(0, 256);
    result.previewResultDigest = genericPreviewResultDigest(result);
    return structuredClone(result);
  };
  try {
    const inspected = inspectBoundedJson(input);
    if (inspected || !hasOnlyKeys(input, ["version", "source", "mapping", "confirmations", "workflowContext", "account", "knownFingerprints", "now"]) || input.version !== 1 || !isPreviewTimestamp(input.now)) { add(inspected?.code === "resource-limit" ? "generic-evidence-resource-limit" : "generic-evidence-invalid", "The evaluation input is invalid or exceeds the accepted limits."); return finish(); }
    const sourceRows = input.source.rows.length;
    result.counts.sourceRows = sourceRows; result.counts.candidateEvents = sourceRows; result.counts.rejectedEvents = sourceRows;
    const specification = input.mapping.specification;
    if (!specification) { for (const item of input.mapping.diagnostics) add(item.code, item.message); if (!diagnostics.length) add("mapping-not-executable", "The mapping is not executable."); return finish(); }
    if (input.mapping.mappingDigest !== mappingSpecificationDigest(specification) || input.mapping.structuralSchemaFingerprint !== specification.schemaFingerprint) { add("generic-evidence-invalid", "Mapping bindings do not match the supplied interpretation."); return finish(); }
    const authority = { source: input.source, specification, confirmations: input.confirmations, workflowContext: input.workflowContext };
    const built = buildGenericImportEvidence(authority);
    if (!built.ok) { for (const item of built.diagnostics) add(item.code, item.message); if (built.code === "generic-evidence-resource-limit" && !diagnostics.some(item => item.code === built.code)) add(built.code, "Evidence exceeds the accepted aggregate limit."); if (built.code === "financial-scope-unsupported" || built.diagnostics.some((item) => item.code === "mapping-financial-decomposition-incomplete")) result.financialCompleteness = "incomplete"; return finish(); }
    if (input.mapping.mappingRevision !== built.value.mappingRevision) { add("generic-evidence-invalid", "Mapping revision does not match the current interpretation."); return finish(); }
    result.mappingReadiness = "executable-mapping";
    result.evidence = built.value; result.evidenceDigest = genericImportEvidenceDigest(built.value);
    const { candidates, observations, provenance } = built.value;
    const checked = validateGenericImportEvidence({ ...authority, evidence: built.value });
    const canonical = validateCanonicalImportContract({ candidates, observations, financialGroups: [], provenanceRefs: new Set(provenance.map((item) => item.provenanceRef)), accountScope: input.account.id });
    result.counts.validEvents = canonical.events.length; result.counts.rejectedEvents = sourceRows - canonical.events.length;
    if (!checked.ok) {
      if (checked.diagnostics.some(item => item.code === "diagnostic-limit")) {
        // Exhaustive builder associations partition every generated value by retained row.
        // Replay unchanged validators to count reasons hidden by their aggregate ceilings.
        for (const candidate of candidates) {
          const rowProvenance = provenance.filter(item => item.location.sourceOrdinal === candidate.ordering.sourceOrdinal);
          const rowObservations = observations.filter(item => item.scope.kind === "execution" && item.scope.eventRef === candidate.eventRef);
          const rowIssues = validateProvenance({ provenance: rowProvenance, confirmations: input.confirmations, artifactDigests: new Set([built.value.artifactDigest]), schemaFingerprint: built.value.structuralSchemaFingerprint, mappingDigest: built.value.mappingDigest, mappingRevision: built.value.mappingRevision, sourceColumnCount: input.source.headers.length, mappingSpecification: specification, expectedPreset: specification.origin.kind === "provider-preset" ? {id:specification.origin.presetId,version:specification.origin.presetVersion} : null, confirmationRefsByTarget: new Map(rowProvenance.map(item => [item.target,new Set(item.confirmationRefs)])) });
          const row = validateCanonicalImportContract({ candidates: [candidate], observations: rowObservations, financialGroups: [], provenanceRefs: new Set(rowProvenance.map(item => item.provenanceRef)), accountScope: input.account.id });
          for (const item of [...rowIssues,...row.diagnostics.filter(item => item.severity === "blocking"),...validateFinancialObservations(rowObservations)]) add(item.code,item.message,candidate.ordering.sourceOrdinal);
        }
      } else for (const item of checked.diagnostics) add(item.code, item.message);
    }
    result.canonicalStatus = checked.ok ? "valid" : "blocked";
    let financialComplete = sourceRows > 0 && validateFinancialObservations(observations).length === 0;
    for (const candidate of candidates) {
      const total = resolveCompleteAuthoritativeObservation({ observations, scope: { kind: "execution", eventRef: candidate.eventRef }, metric: "total-execution-cost" });
      if (!total.ok) { financialComplete = false; add(total.reason === "missing" && !observations.some((item) => item.scope.kind === "execution" && item.scope.eventRef === candidate.eventRef && item.metric === "total-execution-cost") ? "execution-cost-total-missing" : "execution-cost-total-unavailable", "A known complete authoritative execution-cost total is required.", candidate.ordering.sourceOrdinal); }
      const parent = observations.find((item) => item.scope.kind === "execution" && item.scope.eventRef === candidate.eventRef && item.metric === "total-execution-cost");
      if (parent?.includesObservationRefs.some((ref) => { const component = observations.find((item) => item.observationRef === ref); return !component || component.completeness !== "complete" || component.amount.state !== "known"; })) { financialComplete = false; add("execution-cost-breakdown-unresolved", "Every declared component must be known and complete.", candidate.ordering.sourceOrdinal); }
    }
    if (!additiveFinancialObservations(observations).ok) financialComplete = false;
    result.financialCompleteness = !financialComplete ? "incomplete" : checked.ok ? "complete" : "not-evaluated";
    if (!checked.ok || !financialComplete || canonical.events.length !== sourceRows) return finish();
    const bridge = bridgeCanonicalExecutionsToLegacy({ events: canonical.events, observations, financialGroups: [], context: { accountCurrency: input.account.currency } });
    if (!bridge.ok) { result.legacyCompatibility = "blocked"; for (const item of bridge.issues) add(item.code, item.message); return finish(); }
    result.legacyCompatibility = "compatible";
    const bridgeWarnings = bridge.warnings.some((warning) => warning.message === "Additional legacy-bridge warnings were suppressed after the bounded limit.")
      ? canonical.events.flatMap((event) => {
          const single = bridgeCanonicalExecutionsToLegacy({ events: [event], observations: observations.filter((item) => event.financialObservationRefs.includes(item.observationRef)), financialGroups: [], context: { accountCurrency: input.account.currency } });
          if (!single.ok) throw new Error("Validated bridge replay disagrees");
          return single.warnings;
        }) : bridge.warnings;
    diagnostics.push(...bridgeWarnings.map((item) => ({ code: item.code, message: item.message, sourceOrdinal: item.line > 0 ? item.line - 1 : null, severity: "warning" as const })));

    const rebuilt = reconstruct(bridge.executions, input.account.id, "stocks", { reportedPnlSplit: undefined });
    if (rebuilt.failures.length) { result.reconstructionStatus = "blocked"; for (const item of rebuilt.failures) add(item.reason, item.issues[0]?.message ?? "Execution reconstruction failed."); return finish(); }
    const instrument: Instrument = { market: "stocks", settlementCurrency: input.account.currency };
    const preview = buildPreview(rebuilt.trades, { account: input.account, provider: "generic", providerLabel: "Generic CSV", parserVersion: 1, timezone: input.account.timezone, file: { name: input.source.filename, bytes: input.source.originalBytes, sha256: input.source.artifactDigest }, instrument, precision: input.workflowContext.sourcePrecision, known: new Map(input.knownFingerprints ?? []), warnings: bridge.warnings, rowErrors: [], fills: bridge.executions.length, now: new Date(input.now) });
    diagnostics.push(...preview.warnings.slice(bridge.warnings.length).map((item) => ({ code: item.code, message: item.message, sourceOrdinal: item.line > 0 ? item.line - 1 : null, severity: "warning" as const })));
    result.counts.reconstructedTrades = preview.trades.length; result.trades = preview.trades.map(toDisplay);
    if (preview.trades.length > 2000 || preview.trades.some((item) => !item.ok)) { result.reconstructionStatus = "blocked"; add("reconstruction-blocked", "The complete reconstruction cannot be represented within the accepted preview limits."); return finish(); }
    result.reconstructionStatus = "complete";
    const candidateWork = preview.trades.map((trade) => ({ tradeId: trade.tradeId, input: trade.input, identities: trade.sourceIdentities }));
    validateWork(candidateWork, input.account.id);
    result.candidateWork = candidateWork;
    if (input.knownFingerprints === null) return finish();
    result.duplicateCheckStatus = "checked";
    if (preview.trades.some((trade) => trade.classification.kind === "overlapping")) { result.duplicateCheckStatus = "blocked"; add("execution-overlap", "Partial or ambiguous execution overlap blocks the complete preview."); return finish(); }
    const plan = preview.trades.filter(isImportable).map((trade) => ({ tradeId: trade.tradeId, input: trade.input, identities: trade.sourceIdentities }));
    result.importEligibility = plan.length ? "confirmable" : "no-work";
    if (plan.length) { result.normalizedPlan = plan; result.normalizedPlanDigest = digest(["vertsai.import.normalized-plan", 1, plan]); }
    return finish();
  } catch { add("generic-evidence-invalid", "Evaluation refused invalid evidence without producing an import plan."); result.importEligibility = "blocked"; result.normalizedPlan = null; result.normalizedPlanDigest = null; return finish(); }
}
