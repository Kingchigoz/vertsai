import { isCurrency } from "../money.ts";
import { COMMISSION_DENOMINATION_TARGET, COMMISSION_DENOMINATION_CONFIRMATION_REF } from "./mapping-spec.ts";
import { decimalToString, normalizeDecimal, parseDecimal } from "../decimal.ts";
import { known, CANONICAL_IMPORT_LIMITS, type CanonicalDenomination, type CanonicalInstrument, type CanonicalSourceEventCandidate, type Evidence, type QuantityUnit } from "./canonical.ts";
import { inspectBoundedJson, hasOnlyKeys } from "./contract-runtime.ts";
import { digest } from "./event-identity.ts";
import { EXECUTION_COST_TOTAL_CONFIRMATION_REF, EXECUTION_COST_TOTAL_TARGET } from "./execution-cost-contract.ts";
import { validateFinancialObservations, type CanonicalAmount, type FinancialMetric, type FinancialObservation } from "./financial-observations.ts";
import { mappedTimestampConnector, isMappedMoneyTarget, readMappedMoneyTag, isMappingSpecificationRuntimeValid, applyMappingTransforms, interpretMappedValue, mappingSpecificationDigest, resolveMappedAction, resolveMappedTimestamp, validateMappingSpecification, type CanonicalMappingTarget, type GenericMappingSpecification, type MappingEntry } from "./mapping-spec.ts";
import { validateProvenance, type CanonicalValueProvenance, type MappingConfirmation } from "./provenance.ts";
import { decodeRetainedImportSource, shardRetainedImportSource, type RetainedImportSource, type RetainedImportSourceRow } from "./retained-source.ts";
import { decodeImportWorkflowContext, getImportMappingRevision, type ImportWorkflowContext } from "./workflow-contract.ts";
import { validateCanonicalImportContract } from "./canonical-validation.ts";

export interface GenericImportFieldBinding { target: CanonicalMappingTarget; provenanceRef: string }
export interface GenericImportEventBinding { eventRef: string; sourceOrdinal: number; fields: readonly GenericImportFieldBinding[] }
export interface GenericImportEvidence {
  version: 1; evaluatorVersion: 1; artifactDigest: string; retainedDigest: string;
  structuralSchemaFingerprint: string; mappingDigest: string; mappingRevision: number;
  confirmationDigest: string; workflowContextDigest: string;
  candidates: readonly CanonicalSourceEventCandidate[]; observations: readonly FinancialObservation[];
  provenance: readonly CanonicalValueProvenance[]; eventBindings: readonly GenericImportEventBinding[];
}
export interface GenericImportEvidenceInput { source: RetainedImportSource; specification: GenericMappingSpecification; confirmations: readonly MappingConfirmation[]; workflowContext: ImportWorkflowContext }
export type GenericImportEvidenceResult = { ok: true; value: GenericImportEvidence } | { ok: false; code: "generic-evidence-invalid" | "generic-evidence-resource-limit" | "financial-scope-unsupported"; diagnostics: readonly { code: string; message: string }[]; blockingDiagnosticCount?: number };
export function genericConfirmationDigest(confirmations: readonly MappingConfirmation[]): string { return digest(["vertsai.import.confirmations", 1, [...confirmations].sort((a, b) => a.confirmationRef.localeCompare(b.confirmationRef))]); }
export function genericWorkflowContextDigest(context: ImportWorkflowContext): string { return digest(["vertsai.import.workflow-context", 1, context]); }
export function genericImportEvidenceDigest(evidence: GenericImportEvidence): string { return digest(["vertsai.import.generic-evidence", 1, canonicalEvidence(evidence)]); }
function canonicalEvidence(evidence: GenericImportEvidence): GenericImportEvidence {
  return { ...evidence, candidates: [...evidence.candidates].sort((a,b) => a.ordering.sourceOrdinal - b.ordering.sourceOrdinal).map((event) => ({ ...event, financialObservationRefs: [...event.financialObservationRefs].sort() })), observations: [...evidence.observations].sort((a,b) => a.observationRef.localeCompare(b.observationRef)).map((item) => ({ ...item, provenanceRefs: [...item.provenanceRefs].sort(), includesObservationRefs: [...item.includesObservationRefs].sort() })), provenance: [...evidence.provenance].sort((a,b) => a.provenanceRef.localeCompare(b.provenanceRef)).map((item) => ({ ...item, confirmationRefs: [...item.confirmationRefs].sort() })), eventBindings: [...evidence.eventBindings].sort((a,b) => a.sourceOrdinal-b.sourceOrdinal).map((item) => ({ ...item, fields: [...item.fields].sort((a,b) => a.target.localeCompare(b.target)) })) };
}
function directEventReferences(records: readonly CanonicalValueProvenance[], mapped: ReadonlyMap<CanonicalMappingTarget, Evidence<string>>): string[] {
  const market = mapped.get("instrument.market"); const key = market?.state === "known" ? market.value : "";
  const primary: CanonicalMappingTarget = key === "stocks" ? "instrument.symbol" : key === "futures" ? "instrument.root" : key === "forex" || key === "crypto" ? "instrument.base" : "instrument.underlying";
  const targets: CanonicalMappingTarget[] = mapped.has("timestamp") ? ["timestamp"] : ["timestamp.date", "timestamp.time"];
  targets.push("instrument.market", primary, "action", "quantity", "quantityUnit", "price");
  return targets.flatMap((target) => records.filter((item) => item.target === target).map((item) => item.provenanceRef));
}
const COMPONENT_METRIC: Readonly<Record<string, FinancialMetric>> = {
  "financial.commission": "commission",
  "financial.executionFee": "execution-fee",
  "financial.otherFee": "other-fee",
  "financial.totalExecutionCost": "total-execution-cost",
  "financial.reportedGrossPnl": "reported-gross-pnl",
  "financial.reportedNetPnl": "reported-net-pnl",
};

function unavailable(input: MappingEntry["input"]): Evidence<never> {
  return input.kind === "unavailable"
    ? input.state === "missing" ? { state: "missing" } : { state: "unknown", reason: input.reason }
    : { state: "missing" };
}

function raw(entry: MappingEntry, row: RetainedImportSourceRow): { value: string | null; lexemes: string[]; columns: number[]; unavailable?: Evidence<never> } {
  if (entry.input.kind === "unavailable") return { value: null, lexemes: [], columns: [], unavailable: unavailable(entry.input) };
  if (entry.input.kind === "constant") return { value: entry.input.value, lexemes: [], columns: [] };
  if (entry.input.kind === "column") return { value: row.cells[entry.input.ordinal] ?? "", lexemes: [row.cells[entry.input.ordinal] ?? ""], columns: [entry.input.ordinal] };
  const lexemes = entry.input.inputs.map((part) => row.cells[part.ordinal] ?? "");
  return { value: lexemes.join(entry.input.separator), lexemes, columns: entry.input.inputs.map((part) => part.ordinal) };
}

function evidence(entry: MappingEntry | undefined, row: RetainedImportSourceRow, specification: GenericMappingSpecification): Evidence<string> {
  if (!entry) return { state: "missing" };
  const source = raw(entry, row);
  if (source.unavailable) return source.unavailable;
  if (source.value === null || source.value.trim().length === 0) return { state: "missing" };
  const value = interpretMappedValue({ target: entry.target, rawValue: source.value, transforms: entry.transforms, specification });
  /* A contract missing from Vertsai's checked list (or listed with another tick size) is not a broken row: its tick value is unknown, so its results are too. */
  if (value === null && entry.transforms.some(transform => transform.kind === "futures-tick-value")) return { state: "unknown", reason: "This contract is not in Vertsai's checked contract list." };
  return value === null ? { state: "malformed", reason: `${entry.target} does not match its declared interpretation.` } : known(value);
}

function eventRef(artifactDigest: string, row: RetainedImportSourceRow): string {
  return `event:${digest([artifactDigest, row.sourceOrdinal]).slice(0, 48)}`;
}

function confirmationRefs(target: string, entry: MappingEntry, specification: GenericMappingSpecification): string[] {
  const refs: string[] = [];
  if (entry.input.kind === "constant") refs.push(entry.input.confirmationRef);
  if (target === "timestamp" || target === "timestamp.date" || target === "timestamp.time") {
    refs.push(specification.time.formatConfirmationRef);
    if (specification.time.timezone.kind === "confirmed") refs.push(specification.time.timezone.confirmationRef);
    if (specification.time.dstFoldConfirmationRef) refs.push(specification.time.dstFoldConfirmationRef);
  }
  if (target === "action") refs.push(specification.action.confirmationRef);
  if (["currency","price.denomination","instrument.settlementCurrency"].includes(target) && specification.currency.source === "file" && specification.currency.confirmationRef) refs.push(specification.currency.confirmationRef);
  if (target.startsWith("financial.") && specification.feeSemantics.confirmationRef) refs.push(specification.feeSemantics.confirmationRef);
  if (target === EXECUTION_COST_TOTAL_TARGET) refs.push(EXECUTION_COST_TOTAL_CONFIRMATION_REF);
  const kind = target === "external.executionId" ? "execution" : target === "external.orderId" ? "order" : target === "external.accountRef" ? "provider-account" : null;
  if (kind && specification.externalIdentifiers?.[kind]) refs.push(specification.externalIdentifiers[kind]!.confirmationRef);
  return [...new Set(refs)];
}

function provenanceFor(entry: MappingEntry, row: RetainedImportSourceRow, source: RetainedImportSource, specification: GenericMappingSpecification, mapped: Evidence<string>): CanonicalValueProvenance {
  const input = raw(entry, row);
  return {
    version: 1,
    provenanceRef: `prov:${digest([source.artifactDigest, row.sourceOrdinal, entry.target]).slice(0, 48)}`,
    target: entry.target,
    location: { artifactDigest: source.artifactDigest, sourceOrdinal: row.sourceOrdinal, line: row.line, columns: input.columns },
    sourceLexemes: input.lexemes,
    normalizedValue: mapped.state === "known" ? mapped.value : null,
    mapping: { digest: mappingSpecificationDigest(specification), version: specification.origin.kind === "generic" ? 1 : specification.origin.kind === "provider-preset" ? specification.origin.presetVersion : specification.origin.mappingVersion },
    preset: specification.origin.kind === "provider-preset" ? { id: specification.origin.presetId, version: specification.origin.presetVersion } : null,
    confirmationRefs: confirmationRefs(entry.target, entry, specification),
  };
}

function optional(value: Evidence<string>): Evidence<string> { return value; }

function canonicalInstrument(entries: ReadonlyMap<CanonicalMappingTarget, MappingEntry>, row: RetainedImportSourceRow, specification: GenericMappingSpecification): Evidence<CanonicalInstrument> {
  const get = (target: CanonicalMappingTarget) => evidence(entries.get(target), row, specification);
  const market = get("instrument.market");
  if (market.state !== "known") return market as Evidence<CanonicalInstrument>;
  const required = (target: CanonicalMappingTarget): string | null => { const value = get(target); return value.state === "known" ? value.value : null; };
  switch (market.value) {
    case "stocks": { const symbol = required("instrument.symbol"); return symbol ? known({ market: "stocks", symbol, venue: optional(get("instrument.venue")), securityId: optional(get("instrument.securityId")), settlementCurrency: optional(get("instrument.settlementCurrency")) }) : { state: "missing" }; }
    case "options": { const underlying = required("instrument.underlying"), expiry = required("instrument.expiry"), strike = required("instrument.strike"), right = required("instrument.optionRight"); return underlying && expiry && strike && (right === "call" || right === "put") ? known({ market: "options", symbol: optional(get("instrument.symbol")), underlying, expiry, strike, right, multiplier: optional(get("instrument.multiplier")), settlementCurrency: optional(get("instrument.settlementCurrency")) }) : { state: "missing" }; }
    case "futures": { const root = required("instrument.root"), contractMonth = required("instrument.contractMonth"); return root && contractMonth ? known({ market: "futures", symbol: optional(get("instrument.symbol")), root, contractMonth, tickSize: optional(get("instrument.tickSize")), tickValue: optional(get("instrument.tickValue")), settlementCurrency: optional(get("instrument.settlementCurrency")) }) : { state: "missing" }; }
    case "forex": { const base = required("instrument.base"), quote = required("instrument.quote"); return base && quote ? known({ market: "forex", symbol: optional(get("instrument.symbol")), base, quote, lotSize: optional(get("instrument.lotSize")) }) : { state: "missing" }; }
    case "cfds": { const kind = required("instrument.underlyingKind"), underlying = required("instrument.underlying"); return kind && underlying ? known({ market: "cfds", symbol: optional(get("instrument.symbol")), underlyingKind: kind, underlyingSymbol: underlying, contractSize: optional(get("instrument.contractSize")), settlementCurrency: optional(get("instrument.settlementCurrency")) }) : { state: "missing" }; }
    case "crypto": { const base = required("instrument.base"), quote = required("instrument.quote"), settlement = required("instrument.settlement"); return base && quote && (settlement === "spot" || settlement === "perp") ? known({ market: "crypto", symbol: optional(get("instrument.symbol")), base, quote, settlement, pnlModel: optional(get("instrument.pnlModel")) as Evidence<"linear"> }) : { state: "missing" }; }
    default: return { state: "malformed", reason: "Unsupported canonical market." };
  }
}

function currencyEvidence(entries: ReadonlyMap<CanonicalMappingTarget, MappingEntry>, row: RetainedImportSourceRow, specification: GenericMappingSpecification): Evidence<CanonicalDenomination> {
  if (specification.currency.source === "file") return known({ kind: "currency", code: specification.currency.value! });
  const value = evidence(entries.get("currency") ?? entries.get("price.denomination"), row, specification);
  return value.state === "known" ? known({ kind: "currency", code: value.value }) : value as Evidence<CanonicalDenomination>;
}

function priceDenominationEvidence(entries: ReadonlyMap<CanonicalMappingTarget, MappingEntry>, row: RetainedImportSourceRow, specification: GenericMappingSpecification, financialDenomination: Evidence<CanonicalDenomination>): Evidence<CanonicalDenomination> {
  const entry = entries.get("price.denomination");
  if (!entry) return financialDenomination;
  const value = evidence(entry, row, specification);
  return value.state === "known" ? known({ kind: "currency", code: value.value }) : value as Evidence<CanonicalDenomination>;
}

function financialAmount(value: Evidence<string>, denomination: Evidence<CanonicalDenomination>): Evidence<CanonicalAmount> {
  if (value.state !== "known") return value as Evidence<CanonicalAmount>;
  if (denomination.state !== "known") return denomination as Evidence<CanonicalAmount>;
  const parsed = parseDecimal(value.value);
  if (!parsed) return { state: "malformed", reason: "Financial amount is not a canonical decimal." };
  const signed = parsed;
  return known({ value: decimalToString(normalizeDecimal(signed)), denomination: denomination.value });
}


function mappedMoneyDiagnostics(source:RetainedImportSource,specification:GenericMappingSpecification) {
 const entries=new Map(specification.entries.map(e=>[e.target,e]));
  const tagDiagnostics:{code:string;message:string}[]=[];
  let tagDiagnosticCount=0;
  const tagIssue=(code:string,row:number,target:string)=>{tagDiagnosticCount++;if(tagDiagnostics.length<256)tagDiagnostics.push({code,message:`Mapped monetary evidence conflicts or is malformed for source row ${row}, target ${target}.`});};
 for(const row of source.rows){
    const monetaryCurrencies=new Set<string>();
    if(specification.currency.source === "file" && specification.currency.value)monetaryCurrencies.add(specification.currency.value);
    for(const target of ["currency","price.denomination","instrument.settlementCurrency"] as const){const declared=evidence(entries.get(target),row,specification);if(declared.state === "known")monetaryCurrencies.add(declared.value);}
    for (const binding of specification.moneyDenominations ?? []) {
      const code = (row.cells[binding.column.ordinal] ?? "").trim().toUpperCase();
      if (!isCurrency(code) || !/^[A-Z]{3}$/.test(code) || monetaryCurrencies.size === 0 || [...monetaryCurrencies].some(currency => currency !== code)) tagIssue("denomination-conflict", row.sourceOrdinal, COMMISSION_DENOMINATION_TARGET);
    }
    for(const entry of specification.entries){
      if(!isMappedMoneyTarget(entry.target) || entry.input.kind === "unavailable")continue;
      /* A tick value from the checked list is looked up by contract ("ES 0.25"), not read as an amount, and every listed value is USD. */
      if(entry.transforms.some(t=>t.kind === "futures-tick-value")){if([...monetaryCurrencies].some(code=>code !== "USD"))tagIssue("denomination-conflict",row.sourceOrdinal,entry.target);continue;}
      const original=raw(entry,row);
      const tags=[...original.lexemes,...(original.value !== null ? [original.value] : [])].map(readMappedMoneyTag);
      const declaredCodes=entry.transforms.filter(t=>t.kind === "canonical-money").map(t=>t.currency);
      if(tags.some(t=>t.kind === "malformed")){
        tagIssue("malformed-money",row.sourceOrdinal,entry.target);
        // Keep the accepted v1 diagnostic when raw validation refuses a mapped total.
        if(entry.target === "financial.totalExecutionCost")tagIssue("execution-cost-total-unavailable",row.sourceOrdinal,entry.target);
      }
      if(tags.some(t=>t.kind === "explicit" && ([...monetaryCurrencies,...declaredCodes].some(code=>code !== t.currency))))tagIssue("denomination-conflict",row.sourceOrdinal,entry.target);
    }
 }
 return {diagnostics:tagDiagnostics,count:tagDiagnosticCount};
}

export function buildGenericImportEvidence(input: GenericImportEvidenceInput): GenericImportEvidenceResult {
  try {
    const structure = inspectBoundedJson(input);
    if (structure) return { ok: false, code: structure.code === "resource-limit" ? "generic-evidence-resource-limit" : "generic-evidence-invalid", diagnostics: [structure] };
    if (!hasOnlyKeys(input, ["source", "specification", "confirmations", "workflowContext"])) return invalidEvidence();
    const source = decodeRetainedImportSource(input.source), context = decodeImportWorkflowContext(input.workflowContext);
    if (!source.ok || !context.ok) return { ok: false, code: !source.ok && source.code === "source-resource-limit" || !context.ok && context.code === "workflow-resource-limit" ? "generic-evidence-resource-limit" : "generic-evidence-invalid", diagnostics: [{ code: "generic-evidence-invalid", message: "Source or workflow context is invalid." }] };
    const bundle = shardRetainedImportSource(source.value); if (!bundle.ok) return invalidEvidence();
    if (isMappingSpecificationRuntimeValid(input.specification) && input.specification.financialSemantics?.some((item) => item.scope !== "execution")) return { ok: false, code: "financial-scope-unsupported", diagnostics: [{ code: "financial-scope-unsupported", message: "Only explicitly execution-scoped financial evidence is supported." }] };
    const tags=isMappingSpecificationRuntimeValid(input.specification) ? mappedMoneyDiagnostics(source.value,input.specification) : {diagnostics:[],count:0};
    const mappingIssues = validateMappingSpecification({ specification: input.specification, headers: source.value.headers, structuralFingerprint: bundle.value.manifest.fingerprint.structural, confirmations: input.confirmations });
    if (mappingIssues.length) return { ok: false, code: mappingIssues.some((i) => i.code === "mapping-resource-limit") ? "generic-evidence-resource-limit" : "generic-evidence-invalid", diagnostics: [...tags.diagnostics,...mappingIssues].slice(0,256), blockingDiagnosticCount:tags.count+mappingIssues.length };
    if (input.specification.financialSemantics?.some((item) => item.scope !== "execution")) return { ok: false, code: "financial-scope-unsupported", diagnostics: [{ code: "financial-scope-unsupported", message: "Only explicitly execution-scoped financial evidence is supported." }] };
    const revision = getImportMappingRevision(input.specification.origin); if (!revision.ok) return invalidEvidence();
    const mappingRevision = revision.value;
  const specification = input.specification;
  const entries = new Map(specification.entries.map((entry) => [entry.target, entry]));
  const provenance: CanonicalValueProvenance[] = [];
  const observations: FinancialObservation[] = [];
  const candidates: CanonicalSourceEventCandidate[] = [];
  const eventBindings: GenericImportEventBinding[] = [];
  for (const row of input.source.rows) {
    const ref = eventRef(input.source.artifactDigest, row);
    const mapped = new Map<CanonicalMappingTarget, Evidence<string>>();
    for (const entry of specification.entries) {
      const value = evidence(entry, row, specification); mapped.set(entry.target, value);
      provenance.push(provenanceFor(entry, row, input.source, specification, value));
    }
    for (const binding of specification.moneyDenominations ?? []) {
      const lexeme = row.cells[binding.column.ordinal] ?? "";
      provenance.push({version: 1, provenanceRef: `prov:${digest([input.source.artifactDigest, row.sourceOrdinal, COMMISSION_DENOMINATION_TARGET]).slice(0,48)}`, target: COMMISSION_DENOMINATION_TARGET, location: {artifactDigest: input.source.artifactDigest, sourceOrdinal: row.sourceOrdinal, line: row.line, columns: [binding.column.ordinal]}, sourceLexemes: [lexeme], normalizedValue: lexeme.trim().toUpperCase(), mapping: {digest: mappingSpecificationDigest(specification), version: mappingRevision}, preset: specification.origin.kind === "provider-preset" ? {id: specification.origin.presetId, version: specification.origin.presetVersion} : null, confirmationRefs: [COMMISSION_DENOMINATION_CONFIRMATION_REF]});
    }
    const transformed = (target: CanonicalMappingTarget) => {
      const entry = entries.get(target); if (!entry) return null;
      const value = raw(entry, row).value;
      return value === null ? null : applyMappingTransforms(value, entry.transforms);
    };
    let timestamp: CanonicalSourceEventCandidate["timestamp"];
    const combined = mapped.get("timestamp");
    if (combined) timestamp = combined.state === "known" ? (resolveMappedTimestamp(transformed("timestamp") ?? "", specification) ? known(resolveMappedTimestamp(transformed("timestamp") ?? "", specification)!) : { state: "malformed", reason: "Timestamp does not match its declared format." }) : combined as CanonicalSourceEventCandidate["timestamp"];
    else {
      const date = mapped.get("timestamp.date"), time = mapped.get("timestamp.time");
      if (date?.state === "known" && time?.state === "known") { const connector=mappedTimestampConnector(specification.time.format);const value = connector===null?null:resolveMappedTimestamp(`${date.value}${connector}${time.value}`, specification); timestamp = value ? known(value) : { state: "malformed", reason: "Split timestamp does not match its declared format." }; }
      else timestamp = (date?.state !== "known" ? date : time) as CanonicalSourceEventCandidate["timestamp"] ?? { state: "missing" };
    }
    const quantity = mapped.get("quantity") ?? { state: "missing" } as Evidence<string>;
    const actionValue = mapped.get("action") ?? { state: "missing" } as Evidence<string>;
    const action = actionValue.state === "known" && quantity.state === "known" ? resolveMappedAction({ rawAction: transformed("action") ?? "", rawQuantity: transformed("quantity") ?? "", specification: specification.action }) : null;
    const financialDenomination = currencyEvidence(entries, row, specification);
    const financialDenominationTarget = specification.currency.source === "file" || entries.has("currency") ? "currency" : "price.denomination";
    const financialDenominationRef = `prov:${digest([input.source.artifactDigest, row.sourceOrdinal, financialDenominationTarget]).slice(0, 48)}`;
    const priceDenomination = priceDenominationEvidence(entries, row, specification, financialDenomination);
    if (specification.currency.source === "file" && !entries.has("currency")) {
      provenance.push({ version: 1, provenanceRef: financialDenominationRef, target: "currency",
        location: { artifactDigest: input.source.artifactDigest, sourceOrdinal: row.sourceOrdinal, line: row.line, columns: [] },
        sourceLexemes: [], normalizedValue: specification.currency.value!,
        mapping: { digest: mappingSpecificationDigest(specification), version: mappingRevision },
        preset: specification.origin.kind === "provider-preset" ? { id: specification.origin.presetId, version: specification.origin.presetVersion } : null,
        confirmationRefs: [specification.currency.confirmationRef!] });
    }
    const priceValue = mapped.get("price") ?? { state: "missing" } as Evidence<string>;
    const observationRefs: string[] = [];
    const byTarget = new Map<string, FinancialObservation>();
    for (const entry of specification.entries.filter((item) => item.target.startsWith("financial."))) {
      const semantics = specification.financialSemantics?.find((item) => item.target === entry.target);
      if (!semantics) continue;
      const metric = COMPONENT_METRIC[entry.target]!;
      const obsRef = `obs:${digest([ref, entry.target]).slice(0, 48)}`;
      const provRef = `prov:${digest([input.source.artifactDigest, row.sourceOrdinal, entry.target]).slice(0, 48)}`;
      const observation: FinancialObservation = { version: 1, observationRef: obsRef, factRef: `fact:${digest([input.source.artifactDigest, row.sourceOrdinal, entry.target, "fact"]).slice(0, 48)}`, relationship: entry.target === EXECUTION_COST_TOTAL_TARGET ? "total" : metric.endsWith("pnl") ? "measurement" : "charge", metric, scope: { kind: "execution", eventRef: ref }, amount: financialAmount(mapped.get(entry.target) ?? { state: "missing" }, financialDenomination), basis: semantics.basis, authority: semantics.authority, completeness: semantics.completeness, includesObservationRefs: [], provenanceRefs: [...new Set([provRef, financialDenominationRef, ...(entry.target === "financial.commission" && specification.moneyDenominations?.length ? [`prov:${digest([input.source.artifactDigest, row.sourceOrdinal, COMMISSION_DENOMINATION_TARGET]).slice(0,48)}`] : [])])] };
      observations.push(observation); byTarget.set(entry.target, observation); observationRefs.push(obsRef);
    }
    const totalSemantics = specification.financialSemantics?.find((item) => item.target === EXECUTION_COST_TOTAL_TARGET);
    const total = byTarget.get(EXECUTION_COST_TOTAL_TARGET);
    if (total && totalSemantics?.target === EXECUTION_COST_TOTAL_TARGET) {
      total.includesObservationRefs = totalSemantics.executionCostTotal.includesComponentTargets.map((target) => byTarget.get(target)!.observationRef);

    }
    const quantityUnit = mapped.get("quantityUnit") ?? { state: "missing" } as Evidence<string>;
    candidates.push({ version: 1, eventRef: ref, eventKind: "execution", ordering: { sequence: row.sourceOrdinal, sourceOrdinal: row.sourceOrdinal }, timestamp, instrument: canonicalInstrument(entries, row, specification), action: action?.ok ? known({ side: action.side, positionEffect: action.positionEffect, sourceValue: transformed("action") ?? "" }) : action ? { state: "unresolved", reason: action.code } : actionValue as CanonicalSourceEventCandidate["action"], quantity: action?.ok ? known(action.quantity) : quantity, quantityUnit: quantityUnit.state === "known" ? known(quantityUnit.value as QuantityUnit) : quantityUnit as Evidence<QuantityUnit>, price: priceValue.state === "known" ? known({ value: priceValue.value, denomination: priceDenomination }) : priceValue as CanonicalSourceEventCandidate["price"], externalIdentifiers: ([ ["external.executionId", "execution"], ["external.orderId", "order"], ["external.accountRef", "provider-account"] ] as const).filter(([target]) => entries.has(target)).map(([target, kind]) => {
      const value = mapped.get(target)!; const semantics = specification.externalIdentifiers![kind]!;
      return { kind, issuer: semantics.issuer, scope: semantics.scope, value: value.state === "known" ? value.value : "" };
    }), financialObservationRefs: observationRefs, provenanceRefs: directEventReferences(provenance.filter((item) => item.location.sourceOrdinal === row.sourceOrdinal), mapped), origin: specification.origin });
    eventBindings.push({ eventRef: ref, sourceOrdinal: row.sourceOrdinal,
      fields: provenance.filter((item) => item.location.sourceOrdinal === row.sourceOrdinal).map((item) => ({ target: item.target as CanonicalMappingTarget, provenanceRef: item.provenanceRef })).sort((a, b) => a.target.localeCompare(b.target)) });
  }

    if(tags.count) return {ok:false,code:"generic-evidence-invalid",diagnostics:tags.diagnostics,blockingDiagnosticCount:tags.count};
    const value: GenericImportEvidence = { version: 1, evaluatorVersion: 1, artifactDigest: input.source.artifactDigest, retainedDigest: bundle.value.manifest.retainedDigest, structuralSchemaFingerprint: bundle.value.manifest.fingerprint.structural, mappingDigest: mappingSpecificationDigest(specification), mappingRevision, confirmationDigest: genericConfirmationDigest(input.confirmations), workflowContextDigest: genericWorkflowContextDigest(context.value), candidates, observations, provenance, eventBindings };
    if (provenance.length > CANONICAL_IMPORT_LIMITS.provenanceRecords || candidates.length > CANONICAL_IMPORT_LIMITS.events || observations.length > CANONICAL_IMPORT_LIMITS.observations) return { ok: false, code: "generic-evidence-resource-limit", diagnostics: [{ code: "generic-evidence-resource-limit", message: "Evidence exceeds the accepted aggregate limit." }] };
    const bounded = inspectBoundedJson(value); if (bounded) return { ok: false, code: bounded.code === "resource-limit" ? "generic-evidence-resource-limit" : "generic-evidence-invalid", diagnostics: [bounded] };
    return { ok: true, value: structuredClone(value) };
  } catch { return invalidEvidence(); }
}
function invalidEvidence(): GenericImportEvidenceResult { return { ok: false, code: "generic-evidence-invalid", diagnostics: [{ code: "generic-evidence-invalid", message: "Evidence cannot be validated against its retained interpretation." }] }; }
function denominationConflicts(evidence: GenericImportEvidence): { code: string; message: string }[] {
  const diagnostics: { code: string; message: string }[] = [];
  for (const candidate of evidence.candidates) {
    const denominations = new Set<string>();
    if (candidate.price.state === "known" && candidate.price.value.denomination.state === "known" && candidate.price.value.denomination.value.kind === "currency") denominations.add(candidate.price.value.denomination.value.code);
    if (candidate.instrument.state === "known" && "settlementCurrency" in candidate.instrument.value && candidate.instrument.value.settlementCurrency.state === "known") denominations.add(candidate.instrument.value.settlementCurrency.value);
    for (const observation of evidence.observations) {
      if (observation.scope.kind !== "execution" || observation.scope.eventRef !== candidate.eventRef || observation.amount.state !== "known" || observation.amount.value.denomination.kind !== "currency") continue;
      denominations.add(observation.amount.value.denomination.code);
    }
    if (denominations.size > 1) diagnostics.push({ code: "denomination-conflict", message: `Explicit denomination evidence conflicts for source row ${candidate.ordering.sourceOrdinal}.` });
  }
  return diagnostics;
}
export function validateGenericImportEvidence(input: GenericImportEvidenceInput & { evidence: GenericImportEvidence }): GenericImportEvidenceResult {
  try {
    const structure = inspectBoundedJson(input); if (structure) return { ok: false, code: structure.code === "resource-limit" ? "generic-evidence-resource-limit" : "generic-evidence-invalid", diagnostics: [structure] };
    if (!hasOnlyKeys(input, ["source", "specification", "confirmations", "workflowContext", "evidence"])) return invalidEvidence();
    const { evidence, ...authority } = input;
    const expected = buildGenericImportEvidence(authority); if (!expected.ok) return expected;
    if (genericImportEvidenceDigest(evidence) !== genericImportEvidenceDigest(expected.value)) return invalidEvidence();
    const value = expected.value;
    const issues = validateProvenance({ provenance: value.provenance, confirmations: input.confirmations, artifactDigests: new Set([value.artifactDigest]), schemaFingerprint: value.structuralSchemaFingerprint, mappingDigest: value.mappingDigest, mappingRevision: value.mappingRevision, sourceColumnCount: input.source.headers.length, mappingSpecification: input.specification, expectedPreset: input.specification.origin.kind === "provider-preset" ? { id: input.specification.origin.presetId, version: input.specification.origin.presetVersion } : null, confirmationRefsByTarget: new Map(value.provenance.map((record) => [record.target, new Set(record.confirmationRefs)])), ...(input.specification.currency.source === "file" ? {confirmationExpectationsByTarget:new Map(["currency","price.denomination","instrument.settlementCurrency"].map(target=>[target,[{kind:"currency" as const,target:"currency",acceptedValue:input.specification.currency.value!}]]))} : {}) });
    const canonical = validateCanonicalImportContract({ candidates: value.candidates, observations: value.observations, financialGroups: [], provenanceRefs: new Set(value.provenance.map((item) => item.provenanceRef)), accountScope: "generic-evidence-validation" });
    const financial = validateFinancialObservations(value.observations);
    const diagnostics = [...issues, ...canonical.diagnostics.filter((item) => item.severity === "blocking"), ...financial, ...denominationConflicts(value)];
    if (diagnostics.length) return { ok: false, code: diagnostics.some((item) => item.code === "resource-limit") ? "generic-evidence-resource-limit" : "generic-evidence-invalid", diagnostics };
    return { ok: true, value: structuredClone(value) };
  } catch { return invalidEvidence(); }
}
