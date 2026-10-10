import { reconstructFinancialImport } from "./financial-reconstruction.ts";
import { buildFinancialTrade } from "../trades.ts";
import { isCurrency } from "../money.ts";
import { financialNumber, financialSummaryDigest, type ImportFinancialSummary } from "../financial-knowledge.ts";
import type { TradingAccount } from "../accounts.ts";
import type { Instrument } from "../instruments.ts";
import { inspectBoundedJson, hasOnlyKeys, isPlainRecord } from "./contract-runtime.ts";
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

export interface LegacyGenericImportEvaluation {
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

export type GenericImportEvaluation = LegacyGenericImportEvaluation | (Omit<LegacyGenericImportEvaluation,"version"|"evaluatorVersion"|"legacyCompatibility"> & {version:2;evaluatorVersion:2;legacyCompatibility:"not-evaluated"|"compatible"|"financial"|"blocked";financialSummary:ImportFinancialSummary;financialSummaryDigest:string});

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
  return digest(["vertsai.import.generic-preview-result", result.evaluatorVersion, {...(result.evaluatorVersion === 2 ? {financialSummary:result.financialSummary,financialSummaryDigest:result.financialSummaryDigest} : {}), evaluatorVersion: result.evaluatorVersion, evidenceDigest: result.evidenceDigest, mappingReadiness: result.mappingReadiness, canonicalStatus: result.canonicalStatus, financialCompleteness: result.financialCompleteness, legacyCompatibility: result.legacyCompatibility, reconstructionStatus: result.reconstructionStatus, duplicateCheckStatus: result.duplicateCheckStatus, importEligibility: result.importEligibility, counts: result.counts, diagnostics: result.diagnostics, trades: result.trades, normalizedPlanDigest: result.normalizedPlanDigest }]);
}
function evaluateGenericImportLegacy(input: EvaluateGenericImportInput): LegacyGenericImportEvaluation {
  const result: LegacyGenericImportEvaluation = { version: 1, evaluatorVersion: 1, mappingReadiness: "blocked", canonicalStatus: "not-evaluated", financialCompleteness: "not-evaluated", legacyCompatibility: "not-evaluated", reconstructionStatus: "not-evaluated", duplicateCheckStatus: "not-checked", importEligibility: "blocked", counts: { sourceRows: 0, candidateEvents: 0, validEvents: 0, rejectedEvents: 0, reconstructedTrades: 0, blockingDiagnostics: 0, warningDiagnostics: 0, suppressedDiagnostics: 0 }, diagnostics: [], trades: [], normalizedPlan: null, normalizedPlanDigest: null, previewResultDigest: "", evidence: null, evidenceDigest: null, candidateWork: [] };
  const diagnostics: GenericEvaluationDiagnostic[] = [];
  let additionalSuppressedBlocking=0;
  const add = (code: string, message: string, sourceOrdinal: number | null = null) => diagnostics.push({ code, message, sourceOrdinal, severity: "blocking" });
  const finish = () => {
    result.counts.blockingDiagnostics = diagnostics.filter((item) => item.severity === "blocking").length + additionalSuppressedBlocking;
    result.counts.warningDiagnostics = diagnostics.filter((item) => item.severity === "warning").length;
    result.counts.suppressedDiagnostics = Math.max(0, diagnostics.length - 256) + additionalSuppressedBlocking;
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
    if (!built.ok) { additionalSuppressedBlocking = Math.max(0,(built.blockingDiagnosticCount ?? built.diagnostics.length)-built.diagnostics.length); for (const item of built.diagnostics) add(item.code, item.message); if (built.code === "generic-evidence-resource-limit" && !diagnostics.some(item => item.code === built.code)) add(built.code, "Evidence exceeds the accepted aggregate limit."); if (built.code === "financial-scope-unsupported" || built.diagnostics.some((item) => item.code === "mapping-financial-decomposition-incomplete")) result.financialCompleteness = "incomplete"; return finish(); }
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
        // Wrapper conflicts are already exhaustive and are not produced by row validators.
        for (const item of checked.diagnostics.filter(item => item.code === "denomination-conflict")) add(item.code, item.message);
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

/** Evaluator selection is an internal server decision, never a public request field. */
export function evaluateGenericImport(input:EvaluateGenericImportInput):LegacyGenericImportEvaluation;
export function evaluateGenericImport(input:EvaluateGenericImportInput,evaluatorVersion:1):LegacyGenericImportEvaluation;
export function evaluateGenericImport(input:EvaluateGenericImportInput,evaluatorVersion:1|2):GenericImportEvaluation;
export function evaluateGenericImport(input:EvaluateGenericImportInput,evaluatorVersion:1|2=1):GenericImportEvaluation {
 const legacy=evaluateGenericImportLegacy(input);
 if(evaluatorVersion===1 || inspectBoundedJson(input) || !isPlainRecord(input) || !isPlainRecord(input.account) || !isCurrency(input.account.currency))return legacy;
 const financialSummary:ImportFinancialSummary={version:1,currency:input.account.currency,knownIndividualNet:0,unknownIndividualNet:0,knownTotalCost:0,unknownTotalCost:0,groups:0,knownCombinedGroups:0,unattributedGroups:0,individualOutcomeCoverage:"complete"};
 const result:Extract<GenericImportEvaluation,{evaluatorVersion:2}>={...legacy,version:2,evaluatorVersion:2,financialSummary,financialSummaryDigest:financialSummaryDigest(financialSummary)};
 const finish=()=>{financialSummary.knownIndividualNet=result.trades.filter(t=>t.netPnlMinor !== null).length;financialSummary.unknownIndividualNet=result.counts.reconstructedTrades-financialSummary.knownIndividualNet;financialSummary.knownTotalCost=result.trades.filter(t=>t.feesTotalMinor !== null).length;financialSummary.unknownTotalCost=result.counts.reconstructedTrades-financialSummary.knownTotalCost;financialSummary.individualOutcomeCoverage=financialSummary.unknownIndividualNet?"incomplete":"complete";result.financialSummaryDigest=financialSummaryDigest(result.financialSummary);result.previewResultDigest=genericPreviewResultDigest(result);return structuredClone(result);};
 if(legacy.importEligibility!=="blocked" || legacy.reconstructionStatus==="complete") {
  financialSummary.knownIndividualNet=legacy.counts.reconstructedTrades;financialSummary.knownTotalCost=legacy.counts.reconstructedTrades;return finish();
 }
 if(!legacy.evidence || !input.mapping.specification)return finish();
 const checked=validateGenericImportEvidence({source:input.source,specification:input.mapping.specification,confirmations:input.confirmations,workflowContext:input.workflowContext,evidence:legacy.evidence});
 if(!checked.ok)return finish();
 const canonical=validateCanonicalImportContract({candidates:legacy.evidence.candidates,observations:legacy.evidence.observations,financialGroups:[],provenanceRefs:new Set(legacy.evidence.provenance.map(p=>p.provenanceRef)),accountScope:input.account.id});
 if(canonical.diagnostics.some(d=>d.severity === "blocking") || canonical.events.length!==input.source.rows.length)return finish();
 try {
  const rebuilt=reconstructFinancialImport({events:canonical.events,evidence:legacy.evidence,source:input.source,account:input.account,precision:input.workflowContext.sourcePrecision,specification:input.mapping.specification,confirmations:input.confirmations,workflowContext:input.workflowContext});
  validateWork(rebuilt.work,input.account.id);
  result.diagnostics=legacy.diagnostics.filter(d=>!["execution-cost-total-missing","execution-cost-total-unavailable"].includes(d.code));
  result.counts={...legacy.counts,reconstructedTrades:rebuilt.trades.length,blockingDiagnostics:result.diagnostics.filter(d=>d.severity === "blocking").length,warningDiagnostics:result.diagnostics.filter(d=>d.severity === "warning").length,suppressedDiagnostics:0};
  // Other authority, decomposition and financial errors are never converted into unavailability.
  if(result.counts.blockingDiagnostics)return finish();
  result.trades=rebuilt.trades.map(t=>{
   const g=t.input.financial.groupRef?rebuilt.groups.find(g=>g.groupId===t.input.financial.groupRef):undefined;
   const built=buildFinancialTrade(t.input,input.account,new Date(input.now),g);if(!built.ok)throw new Error("financial-build-invalid");
   const trade=built.trade,f=t.input.financial;
   return {symbol:trade.symbol,direction:trade.direction,status:trade.status,quantity:trade.quantity,fills:trade.executions.length,openedAt:trade.openedAt,closedAt:trade.closedAt,feesTotalMinor:trade.feesTotalMinor,feesAvailability:trade.feesTotalMinor===null?"unavailable":"known",feesReason:trade.feesTotalMinor===null?(f.totalCost.state === "unavailable"?f.totalCost.reason:"unavailable"):null,netPnlMinor:trade.netPnlMinor,netPnlAvailability:trade.netPnlMinor===null?"unavailable":"known",netPnlReason:trade.netPnlMinor===null?(f.effectiveNet.state === "unavailable"?f.effectiveNet.reason:"unavailable"):null,classification:input.knownFingerprints?.some(([key])=>key===`trade:${t.tradeId}`)?"already-imported":"new",problem:null,financial:{version:2,computedGrossMinor:trade.grossPnlMinor,netBasis:f.effectiveNet.state === "known"?f.effectiveNet.basis:null,costBasis:f.totalCost.state === "known"?f.totalCost.basis:null,group:g?{groupId:g.groupId,memberCount:g.memberTradeIds.length,reportedNetMinor:financialNumber(g.reportedNet),currency:g.currency,accountingDay:g.accountingDay.state === "known"?g.accountingDay.day:null}:null}};
  });
  financialSummary.knownIndividualNet=rebuilt.trades.filter(t=>t.input.financial.effectiveNet.state === "known").length;financialSummary.unknownIndividualNet=rebuilt.trades.length-financialSummary.knownIndividualNet;
  financialSummary.knownTotalCost=rebuilt.trades.filter(t=>t.input.financial.totalCost.state === "known").length;financialSummary.unknownTotalCost=rebuilt.trades.length-financialSummary.knownTotalCost;
  financialSummary.groups=rebuilt.groups.length;financialSummary.knownCombinedGroups=rebuilt.groups.filter(g=>g.reportedNet.state === "known").length;financialSummary.unattributedGroups=rebuilt.groups.filter(g=>g.accountingDay.state === "unattributed").length;financialSummary.individualOutcomeCoverage=financialSummary.unknownIndividualNet?"incomplete":"complete";
  result.canonicalStatus="valid";result.financialCompleteness=financialSummary.unknownTotalCost||financialSummary.unknownIndividualNet?"incomplete":"complete";result.legacyCompatibility="financial";result.reconstructionStatus="complete";result.candidateWork=rebuilt.work;result.normalizedPlan=null;result.normalizedPlanDigest=null;
  if(input.knownFingerprints === null){result.duplicateCheckStatus="not-checked";return finish();}
  result.duplicateCheckStatus="checked";
  for(const group of rebuilt.groups){const imported=group.memberTradeIds.filter(id=>input.knownFingerprints!.some(([key])=>key===`trade:${id}`)).length;if(imported>0 && imported<group.memberTradeIds.length)throw new Error("execution-overlap");}
  const plan=rebuilt.work.filter((_,index)=>result.trades[index].classification === "new");if(plan.length)validateWork(plan,input.account.id);
  result.importEligibility=plan.length?"confirmable":"no-work";result.normalizedPlan=plan.length?plan:null;result.normalizedPlanDigest=plan.length?digest(["vertsai.import.normalized-plan",1,plan]):null;
  return finish();
 }catch(error){const code=error && typeof error === "object" && "code" in error && typeof error.code === "string"?error.code:"financial-conflict";result.importEligibility="blocked";result.normalizedPlan=null;result.normalizedPlanDigest=null;result.reconstructionStatus="blocked";result.duplicateCheckStatus="not-checked";const message="Financial reconstruction refused inconsistent authority or resource limits.";const total=result.counts.blockingDiagnostics+result.counts.warningDiagnostics;result.diagnostics=[...result.diagnostics,{code,message,sourceOrdinal:null,severity:"blocking" as const}].slice(0,256);result.counts.blockingDiagnostics++;result.counts.suppressedDiagnostics=Math.max(0,total+1-result.diagnostics.length);return finish();}
}
