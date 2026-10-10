import { isCurrency, decimalToMinor, currencyExponent } from "./money.ts";
import { parseDecimal, normalizeDecimal } from "./decimal.ts";
import { isSourcePrecision, type SourcePrecision } from "./pnl-reconciliation.ts";
import type { PnlMethod } from "./trade-derivation.ts";
import type { SourceEventIdentity } from "./import/event-identity.ts";
import { hasOnlyKeys, inspectBoundedJson } from "./import/contract-runtime.ts";
import { validateFinancialObservations, type FinancialObservation } from "./import/financial-observations.ts";
import type { CanonicalExecutionEvent } from "./import/canonical.ts";
import type { SourceSchema } from "./import/schema-fingerprint.ts";
import type { GenericMappingSpecification } from "./import/mapping-spec.ts";
import type { ImportWorkflowContext, ImportAccountContext } from "./import/workflow-contract.ts";
import type { MappingConfirmation } from "./import/provenance.ts";
import type { CanonicalValueProvenance } from "./import/provenance.ts";

export const FINANCIAL_READER_SCHEMA_VERSION: number = 3;
export const FINANCIAL_LIMITS = { observations: 512, sourceRows: 512, provenance: 2048, evidenceBytes: 160_000, rawCodePoints: 512, groupMembers: 128, groupDays: 32, groupBytes: 256_000, groupsPerJob: 128, joinGroups: 256, joinBatch: 32, joinConcurrency: 2, joinBytes: 2_000_000, rebuildGroups: 10_000 } as const;
export type FinancialAmount =
  | { state: "known"; amountMinor: number; basis: "historical" | "calculated" | "source-reported" | "user-confirmed"; observationRefs: string[] }
  | { state: "unavailable"; reason: "not-provided" | "partial" | "unresolved" | "group-only" | "invalidated"; observationRefs: string[] };
export const FINANCIAL_METRICS = ["computedGross", "reportedGross", "commission", "executionFees", "otherFees", "totalCost", "reportedNet", "effectiveNet"] as const;
export type FinancialMetricKey = typeof FINANCIAL_METRICS[number];
export interface FinancialSourceRow {
  artifactDigest: string; canonicalRowIndex: number; sourceLine: number; eventRef: string;
  financialCells: { columnIndex: number; raw: string; observationRef: string }[];
}
export interface FinancialInterpretation {
 version:1; purpose:"historical-import-evidence"; schema:SourceSchema; specification:GenericMappingSpecification;
 confirmations:MappingConfirmation[]; mappingRevision:number; workflowContext:ImportWorkflowContext;
 accountContext:ImportAccountContext; accountContextDigest:string; interpretationDigest:string;
}
export function financialInterpretationDigest(value:Omit<FinancialInterpretation,"interpretationDigest">|FinancialInterpretation):string {
 const {interpretationDigest:_excluded,...body}=value as FinancialInterpretation;void _excluded;return digest(["vertsai.financial-interpretation",1,body]);
}
/** Preflight is browser-safe; authoritative replay uses accepted server validators. */
export function isFinancialInterpretation(value:unknown):value is FinancialInterpretation {
 try{
 if(inspectBoundedJson(value)||!record(value)||!hasOnlyKeys(value,["version","purpose","schema","specification","confirmations","mappingRevision","workflowContext","accountContext","accountContextDigest","interpretationDigest"])||Object.keys(value).length!==10||value.version!==1||value.purpose!=="historical-import-evidence"||!safe(value.mappingRevision)||value.mappingRevision<1||!record(value.schema)||!record(value.specification)||!record(value.workflowContext)||!record(value.accountContext)||!Array.isArray(value.confirmations)||value.confirmations.length>1024||typeof value.accountContextDigest!=="string"||!HEX.test(value.accountContextDigest)||typeof value.interpretationDigest!=="string"||!HEX.test(value.interpretationDigest))return false;
 if(new TextEncoder().encode(JSON.stringify(value)).length>80_000)return false;
 let edges=0;const stack:{value:unknown;depth:number}[]=[{value,depth:0}];
 while(stack.length){const n=stack.pop()!;if(n.depth>32)return false;if(n.value&&typeof n.value==="object"){const values=Object.values(n.value);edges+=values.length;if(edges>16384)return false;for(const item of values)stack.push({value:item,depth:n.depth+1});}}
 const i=value as unknown as FinancialInterpretation;
 return i.confirmations.every((c,index)=>typeof c.confirmationRef==="string"&&(index===0||i.confirmations[index-1].confirmationRef.localeCompare(c.confirmationRef)<0))&&i.interpretationDigest===financialInterpretationDigest(i);
 }catch{return false;}
}
export interface FinancialEvidenceEnvelope {
  interpretation:FinancialInterpretation;
  version: 1; artifactDigest: string; structuralSchemaFingerprint: string; mappingDigest: string;
  confirmationDigest: string; workflowContextDigest: string; sourceCurrency: string; accountCurrency: string;
  sourcePrecision: SourcePrecision; rowGranularity: "execution";
  observations: FinancialObservation[]; provenance: CanonicalValueProvenance[];
  sourceRows: FinancialSourceRow[]; events: CanonicalExecutionEvent[];
}
export interface SourceTradeFinancialKnowledge {
  version: 2; currency: string;
  computedGross: FinancialAmount; reportedGross: FinancialAmount; commission: FinancialAmount;
  executionFees: FinancialAmount; otherFees: FinancialAmount; totalCost: FinancialAmount;
  reportedNet: FinancialAmount; effectiveNet: FinancialAmount;
  pricePrecision: SourcePrecision; rowGranularity: "execution"; calculationMethod: PnlMethod;
  basisState: "source-valid" | "manually-replaced" | "invalidated";
  groupRef: string | null; groupSignature: string | null;
  sourceEvidence: FinancialEvidenceEnvelope | null; originalSourceEvidence: FinancialEvidenceEnvelope | null;
  originalGroupRef: string | null; originalGroupSignature: string | null;
  signature: string;
}
export interface EnrichedFinancialKnowledge extends Omit<SourceTradeFinancialKnowledge, "version" | "sourceEvidence" | "originalSourceEvidence"> {
  version: 3; sourceEvidence: null; originalSourceEvidence: null;
  enrichment: {version: 1; receiptId: string; proofDigest: string; memberTradeId: string};
}
export type TradeFinancialKnowledge = SourceTradeFinancialKnowledge | EnrichedFinancialKnowledge;
/** Internal structural decoder only: public repositories must join and replay the immutable receipt. */
export function isEnrichedFinancialKnowledge(value: unknown): value is EnrichedFinancialKnowledge {
  try {
    if (inspectBoundedJson(value) || !record(value) || !hasOnlyKeys(value, ["version", "currency", ...FINANCIAL_METRICS, "pricePrecision", "rowGranularity", "calculationMethod", "basisState", "groupRef", "groupSignature", "sourceEvidence", "originalSourceEvidence", "originalGroupRef", "originalGroupSignature", "signature", "enrichment"]) || Object.keys(value).length !== 22 || value.version !== 3 || !isCurrency(String(value.currency)) || !isSourcePrecision(value.pricePrecision) || value.rowGranularity !== "execution" || value.calculationMethod !== "weighted-average" || !["source-valid", "manually-replaced", "invalidated"].includes(String(value.basisState)) || value.sourceEvidence !== null || value.originalSourceEvidence !== null || !FINANCIAL_METRICS.every(key => isFinancialAmount(value[key], ["commission", "executionFees", "otherFees", "totalCost"].includes(key))) || !record(value.enrichment) || !hasOnlyKeys(value.enrichment, ["version", "receiptId", "proofDigest", "memberTradeId"]) || Object.keys(value.enrichment).length !== 4 || value.enrichment.version !== 1 || typeof value.enrichment.receiptId !== "string" || !/^enrich-[a-f0-9]{64}$/.test(value.enrichment.receiptId) || typeof value.enrichment.proofDigest !== "string" || !HEX.test(value.enrichment.proofDigest) || typeof value.enrichment.memberTradeId !== "string" || !TRADE.test(value.enrichment.memberTradeId) || new TextEncoder().encode(JSON.stringify(value)).length > 48_000) return false;
    const f = value as unknown as EnrichedFinancialKnowledge;
    if (f.computedGross.state !== "known" || f.computedGross.basis !== "calculated") return false;
    for (const [ref, signature] of [[f.groupRef, f.groupSignature], [f.originalGroupRef, f.originalGroupSignature]]) if ((ref === null) !== (signature === null) || ref !== null && (!GROUP.test(ref) || typeof signature !== "string" || !HEX.test(signature))) return false;
    if (f.groupRef !== null && (f.effectiveNet.state !== "unavailable" || f.effectiveNet.reason !== "group-only" || f.reportedNet.state !== "unavailable")) return false;
    if(f.basisState!=="source-valid"){
      if(f.groupRef!==null||f.groupSignature!==null||!f.pricePrecision.pricesAreExact||FINANCIAL_METRICS.some(key=>f[key].observationRefs.length!==0)||f.reportedGross.state!=="unavailable"||f.reportedGross.reason!=="invalidated"||f.reportedNet.state!=="unavailable"||f.reportedNet.reason!=="invalidated"||f.executionFees.state!=="unavailable"||f.executionFees.reason!=="not-provided")return false;
      if(f.basisState==="manually-replaced"&&(f.totalCost.state!=="known"||f.totalCost.basis!=="user-confirmed"||f.effectiveNet.state!=="known"||f.effectiveNet.basis!=="calculated"))return false;
      if(f.basisState==="invalidated"&&(f.effectiveNet.state!=="unavailable"||f.effectiveNet.reason!=="invalidated"))return false;
    }
    return f.signature === tradeFinancialSignature(f);
  } catch { return false; }
}
export interface FinancialGroupDescriptor {
  version: 1; groupId: string; accountId: string; currency: string; memberTradeIds: string[];
  sourceIdentityRefs: SourceEventIdentity[]; membership: "complete";
  memberTradingDays: { tradeId: string; day: string }[]; sourceTradingDays: string[];
  accountingDay: { state: "known"; day: string } | { state: "unattributed" };
  allocation: "group-only"; reportedNet: FinancialAmount; evidence: FinancialEvidenceEnvelope;
  financialSignature: string; descriptorDigest: string;
}
export interface FinancialGroupRecord {
  descriptor: FinancialGroupDescriptor; state: "pending" | "complete" | "invalidated";
  jobId: string; planDigest: string; committedMemberIds: string[]; revision: number;
  createdAt: string; updatedAt: string; completedAt: string | null; invalidationReason: string | null;
  accountId: string; activeNetMinor: number | null; activeMemberCount: number; accountingDay: string | null;
}
const HEX = /^[a-f0-9]{64}$/;
const REF = /^[A-Za-z0-9:_-]{1,160}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TRADE = /^import-[a-f0-9]{40}$/;
const GROUP = /^fg-[a-f0-9]{64}$/;
const safe = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value);
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const refs = (value: unknown): value is string[] => Array.isArray(value) && value.length <= FINANCIAL_LIMITS.observations && value.every(v => typeof v === "string" && REF.test(v)) && new Set(value).size === value.length;
export function knownFinancial(amountMinor: number, basis: Extract<FinancialAmount, {state:"known"}>["basis"], observationRefs: readonly string[] = []): FinancialAmount {
  if (!safe(amountMinor)) throw new Error("Financial amount is unsafe.");
  return {state:"known", amountMinor, basis, observationRefs:[...observationRefs]};
}
export function unavailableFinancial(reason: Extract<FinancialAmount, {state:"unavailable"}>["reason"], observationRefs: readonly string[] = []): FinancialAmount {
  return {state:"unavailable", reason, observationRefs:[...observationRefs]};
}
export function financialNumber(amount: FinancialAmount): number | null { return amount.state === "known" ? amount.amountMinor : null; }
export function isFinancialAmount(value: unknown, cost = false): value is FinancialAmount {
  if (inspectBoundedJson(value) || !record(value) || !refs(value.observationRefs)) return false;
  if (value.state === "known") return hasOnlyKeys(value,["state","amountMinor","basis","observationRefs"]) && safe(value.amountMinor) && (!cost || value.amountMinor >= 0) && ["historical","calculated","source-reported","user-confirmed"].includes(String(value.basis));
  return value.state === "unavailable" && hasOnlyKeys(value,["state","reason","observationRefs"]) && ["not-provided","partial","unresolved","group-only","invalidated"].includes(String(value.reason));
}
export function evidenceEnvelopeDigest(value: FinancialEvidenceEnvelope): string { return digest(["vertsai.financial-evidence",1,value]); }
export function isFinancialEvidenceEnvelope(value: unknown): value is FinancialEvidenceEnvelope {
  try {
  if (inspectBoundedJson(value) || !record(value) || !hasOnlyKeys(value,["version","artifactDigest","structuralSchemaFingerprint","mappingDigest","confirmationDigest","workflowContextDigest","sourceCurrency","accountCurrency","sourcePrecision","rowGranularity","observations","provenance","sourceRows","events","interpretation"])) return false;
  if (!isFinancialInterpretation(value.interpretation) || value.version!==1 || ![value.artifactDigest,value.structuralSchemaFingerprint,value.mappingDigest,value.confirmationDigest,value.workflowContextDigest].every(v => typeof v==="string" && HEX.test(v)) || !isCurrency(String(value.sourceCurrency)) || value.sourceCurrency!==value.accountCurrency || !isSourcePrecision(value.sourcePrecision) || value.rowGranularity!=="execution") return false;
  if (!Array.isArray(value.observations) || value.observations.length>FINANCIAL_LIMITS.observations || !Array.isArray(value.provenance) || value.provenance.length>FINANCIAL_LIMITS.provenance || !Array.isArray(value.sourceRows) || value.sourceRows.length>FINANCIAL_LIMITS.sourceRows || !Array.isArray(value.events) || value.events.length>FINANCIAL_LIMITS.sourceRows || new TextEncoder().encode(JSON.stringify(value)).length>FINANCIAL_LIMITS.evidenceBytes) return false;
  if(value.provenance.some(node=>!record(node))||value.events.some(event=>!record(event))||value.sourceRows.some(row=>!record(row)))return false;
  const envelope=value as unknown as FinancialEvidenceEnvelope;
  if(envelope.interpretation.mappingRevision!==envelope.provenance[0]?.mapping.version||envelope.provenance.some(p=>p.mapping.version!==envelope.interpretation.mappingRevision))return false;
  if (validateFinancialObservations(envelope.observations).length || envelope.sourceRows.length!==envelope.events.length || !envelope.events.length) return false;
  const observationRefs=new Set(envelope.observations.map(v=>v.observationRef));
  const provenanceRefs=new Set(envelope.provenance.map(v=>v.provenanceRef));
  const eventRefs=new Set(envelope.events.map(v=>v.eventRef));
  if (provenanceRefs.size!==envelope.provenance.length || eventRefs.size!==envelope.events.length || new Set(envelope.sourceRows.map(v=>v.canonicalRowIndex)).size!==envelope.sourceRows.length) return false;
  for (const observation of envelope.observations) {
    if (observation.amount.state==="known" && (observation.amount.value.denomination.kind!=="currency" || observation.amount.value.denomination.code!==envelope.accountCurrency)) return false;
    if (observation.includesObservationRefs.some(ref=>!observationRefs.has(ref)) || observation.provenanceRefs.some(ref=>!provenanceRefs.has(ref)) || (observation.scope.kind==="execution" && !eventRefs.has(observation.scope.eventRef))) return false;
  }
  for (const node of envelope.provenance) {
    if(!hasOnlyKeys(node,["version","provenanceRef","target","location","sourceLexemes","normalizedValue","mapping","preset","confirmationRefs"])||node.version!==1||!REF.test(node.provenanceRef)||typeof node.target!=="string"||!record(node.location)||!hasOnlyKeys(node.location,["artifactDigest","sourceOrdinal","line","columns"])||node.location.artifactDigest!==envelope.artifactDigest||!safe(node.location.sourceOrdinal)||node.location.sourceOrdinal<0||!safe(node.location.line)||node.location.line<1||!Array.isArray(node.location.columns)||new Set(node.location.columns).size!==node.location.columns.length||node.location.columns.some(c=>!safe(c)||c<0||c>=128)||!Array.isArray(node.sourceLexemes)||node.sourceLexemes.length!==node.location.columns.length||node.sourceLexemes.some(v=>typeof v!=="string"||[...v].length>FINANCIAL_LIMITS.rawCodePoints)||node.normalizedValue!==null&&(typeof node.normalizedValue!=="string"||[...node.normalizedValue].length>FINANCIAL_LIMITS.rawCodePoints)||!record(node.mapping)||!hasOnlyKeys(node.mapping,["digest","version"])||node.mapping.digest!==envelope.mappingDigest||!safe(node.mapping.version)||node.mapping.version<1||!refs(node.confirmationRefs)||node.confirmationRefs.length>8||node.preset!==null&&(!record(node.preset)||!hasOnlyKeys(node.preset,["id","version"])||typeof node.preset.id!=="string"||!safe(node.preset.version)||node.preset.version<1))return false;
  }
  for (const row of envelope.sourceRows) {
    if (!record(row) || !hasOnlyKeys(row,["artifactDigest","canonicalRowIndex","sourceLine","eventRef","financialCells"]) || row.artifactDigest!==envelope.artifactDigest || !safe(row.canonicalRowIndex) || row.canonicalRowIndex<0 || !safe(row.sourceLine) || row.sourceLine<1 || !eventRefs.has(row.eventRef) || !Array.isArray(row.financialCells)) return false;
    const event=envelope.events.find(event=>event.eventRef===row.eventRef);if(!event||event.ordering.sourceOrdinal!==row.canonicalRowIndex||envelope.provenance.some(node=>node.location.sourceOrdinal===row.canonicalRowIndex&&node.location.line!==row.sourceLine))return false;
    for (const cell of row.financialCells) if (!record(cell) || !hasOnlyKeys(cell,["columnIndex","raw","observationRef"]) || !safe(cell.columnIndex) || cell.columnIndex<0 || typeof cell.raw!=="string" || [...cell.raw].length>FINANCIAL_LIMITS.rawCodePoints || !observationRefs.has(cell.observationRef)||!envelope.observations.some(o=>o.observationRef===cell.observationRef&&o.scope.kind==="execution"&&o.scope.eventRef===row.eventRef&&o.provenanceRefs.some(ref=>envelope.provenance.some(p=>p.provenanceRef===ref&&p.location.sourceOrdinal===row.canonicalRowIndex&&p.location.columns.some((c,i)=>c===cell.columnIndex&&p.sourceLexemes[i]===cell.raw))))) return false;
  }
  return true;
  }catch{return false;}
}
function amountSemantics(amount: FinancialAmount) { return amount.state==="known" ? {state:amount.state,amountMinor:amount.amountMinor,basis:amount.basis} : {state:amount.state,reason:amount.reason}; }
function observationSemantics(evidence: FinancialEvidenceEnvelope | null) {
  if (!evidence) return null;
  const byRef=new Map(evidence.observations.map(o=>[o.observationRef,o]));
  const semantic=(o:FinancialObservation) => ({metric:o.metric,amount:o.amount,basis:o.basis,authority:o.authority,completeness:o.completeness,relationship:o.relationship});
  return evidence.observations.map(o=>({...semantic(o),includes:o.includesObservationRefs.map(ref=>semantic(byRef.get(ref)!)).sort((a,b)=>digest(a).localeCompare(digest(b)))})).sort((a,b)=>digest(a).localeCompare(digest(b)));
}
export function tradeFinancialSignature(value: Omit<TradeFinancialKnowledge,"signature"> | TradeFinancialKnowledge): string {
  if (value.version === 3 && "enrichment" in value) { const {signature: _signature, ...body} = value as EnrichedFinancialKnowledge; void _signature; return digest(["vertsai.trade.financial", 3, body]); }
  return digest(["vertsai.trade.financial",2,{currency:value.currency,metrics:Object.fromEntries(FINANCIAL_METRICS.map(key=>[key,amountSemantics(value[key])])),pricePrecision:value.pricePrecision,rowGranularity:value.rowGranularity,calculationMethod:value.calculationMethod,basisState:value.basisState,groupRef:value.groupRef,groupSignature:value.groupSignature,originalGroupRef:value.originalGroupRef,originalGroupSignature:value.originalGroupSignature,authority:observationSemantics(value.sourceEvidence)}]);
}
export function isTradeFinancialKnowledge(value: unknown, group?: FinancialGroupDescriptor): value is TradeFinancialKnowledge {
  try {
  if (isEnrichedFinancialKnowledge(value)) return true;
  if (inspectBoundedJson(value) || !record(value) || !hasOnlyKeys(value,["version","currency",...FINANCIAL_METRICS,"pricePrecision","rowGranularity","calculationMethod","basisState","groupRef","groupSignature","sourceEvidence","originalSourceEvidence","originalGroupRef","originalGroupSignature","signature"])) return false;
  if (value.version!==2 || !isCurrency(String(value.currency)) || !isSourcePrecision(value.pricePrecision) || value.rowGranularity!=="execution" || value.calculationMethod!=="weighted-average" || !["source-valid","manually-replaced","invalidated"].includes(String(value.basisState)) || !FINANCIAL_METRICS.every(key=>isFinancialAmount(value[key],["commission","executionFees","otherFees","totalCost"].includes(key)))) return false;
  const f=value as unknown as TradeFinancialKnowledge;
  if(new TextEncoder().encode(JSON.stringify(f)).length>FINANCIAL_LIMITS.evidenceBytes)return false;
  if (f.computedGross.state!=="known" || f.computedGross.basis!=="calculated" || (f.sourceEvidence===null ? f.basisState==="source-valid" || !isFinancialEvidenceEnvelope(f.originalSourceEvidence) : !isFinancialEvidenceEnvelope(f.sourceEvidence)) || (f.originalSourceEvidence!==null && !isFinancialEvidenceEnvelope(f.originalSourceEvidence))) return false;
  if (f.sourceEvidence && (f.sourceEvidence.accountCurrency!==f.currency || f.basisState!=="source-valid" || f.originalSourceEvidence!==null || digest(f.pricePrecision)!==digest(f.sourceEvidence.sourcePrecision))) return false;
  if(f.basisState==="source-valid"&&f.sourceEvidence===null||f.basisState!=="source-valid"&&f.sourceEvidence!==null)return false;
  for (const [ref,signature] of [[f.groupRef,f.groupSignature],[f.originalGroupRef,f.originalGroupSignature]]) if ((ref===null)!==(signature===null) || ref!==null && (!GROUP.test(ref) || typeof signature!=="string" || !HEX.test(signature))) return false;
  if (f.groupRef!==null && (f.effectiveNet.state!=="unavailable" || f.effectiveNet.reason!=="group-only" || f.reportedNet.state!=="unavailable")) return false;
  const reachable=new Set([...(f.sourceEvidence?.observations??[]),...(f.originalSourceEvidence?.observations??[]),...(group?.evidence.observations??[])].map(o=>o.observationRef));
  if (!FINANCIAL_METRICS.every(key=>f[key].observationRefs.every(ref=>reachable.has(ref)))) return false;
  if (group && (f.groupRef!==group.groupId || f.groupSignature!==group.financialSignature || f.currency!==group.currency)) return false;
  return typeof f.signature==="string" && HEX.test(f.signature) && f.signature===tradeFinancialSignature(f);
  }catch{return false;}
}
export function financialGroupId(accountId: string, memberTradeIds: readonly string[], sourceIdentityRefs: readonly SourceEventIdentity[]): string {
  return `fg-${digest(["vertsai.financial-group",1,accountId,[...memberTradeIds].sort(),[...sourceIdentityRefs].sort((a,b)=>digest(a).localeCompare(digest(b)))])}`;
}
export function financialGroupSignature(value: Omit<FinancialGroupDescriptor,"financialSignature"|"descriptorDigest"> | FinancialGroupDescriptor): string {
  return digest(["vertsai.financial-group-semantics",1,value.groupId,value.currency,value.memberTradeIds,value.memberTradingDays,value.sourceTradingDays,value.accountingDay,value.allocation,amountSemantics(value.reportedNet),observationSemantics(value.evidence)]);
}
export function financialGroupDescriptorDigest(value: Omit<FinancialGroupDescriptor,"descriptorDigest"> | FinancialGroupDescriptor): string {
  const {descriptorDigest: _excluded, ...body}=value as FinancialGroupDescriptor;
  void _excluded;
  return digest(["vertsai.financial-group-descriptor",1,body]);
}
export function isFinancialGroupDescriptor(value: unknown): value is FinancialGroupDescriptor {
  try {
  if (inspectBoundedJson(value) || !record(value) || !hasOnlyKeys(value,["version","groupId","accountId","currency","memberTradeIds","sourceIdentityRefs","membership","memberTradingDays","sourceTradingDays","accountingDay","allocation","reportedNet","evidence","financialSignature","descriptorDigest"])) return false;
  const g=value as unknown as FinancialGroupDescriptor;
  if (g.version!==1 || !/^[A-Za-z0-9_-]{1,128}$/.test(g.accountId) || !isCurrency(g.currency) || g.membership!=="complete" || g.allocation!=="group-only" || !Array.isArray(g.memberTradeIds) || g.memberTradeIds.length<2 || g.memberTradeIds.length>FINANCIAL_LIMITS.groupMembers || g.memberTradeIds.some(id=>!TRADE.test(id)) || new Set(g.memberTradeIds).size!==g.memberTradeIds.length || g.memberTradeIds.join()!==[...g.memberTradeIds].sort().join() || !Array.isArray(g.sourceIdentityRefs) || g.sourceIdentityRefs.length>FINANCIAL_LIMITS.sourceRows || !isFinancialEvidenceEnvelope(g.evidence) || g.evidence.accountCurrency!==g.currency || !isFinancialAmount(g.reportedNet)) return false;
  if (!Array.isArray(g.memberTradingDays) || g.memberTradingDays.length!==g.memberTradeIds.length || g.memberTradingDays.some((pair,i)=>!record(pair) || !hasOnlyKeys(pair,["tradeId","day"]) || pair.tradeId!==g.memberTradeIds[i] || !DAY.test(pair.day)) || !Array.isArray(g.sourceTradingDays) || !g.sourceTradingDays.length || g.sourceTradingDays.some(day=>!DAY.test(day)) || new Set([...g.sourceTradingDays,...g.memberTradingDays.map(p=>p.day)]).size>FINANCIAL_LIMITS.groupDays || !record(g.accountingDay)) return false;
  const days=new Set([...g.sourceTradingDays,...g.memberTradingDays.map(p=>p.day)]);
  if (g.accountingDay.state==="known" ? !hasOnlyKeys(g.accountingDay,["state","day"]) || days.size!==1 || !days.has(g.accountingDay.day) : g.accountingDay.state!=="unattributed" || !hasOnlyKeys(g.accountingDay,["state"]) || days.size===1) return false;
  return g.groupId===financialGroupId(g.accountId,g.memberTradeIds,g.sourceIdentityRefs) && g.financialSignature===financialGroupSignature(g) && g.descriptorDigest===financialGroupDescriptorDigest(g) && new TextEncoder().encode(JSON.stringify(g)).length<FINANCIAL_LIMITS.groupBytes;
  }catch{return false;}
}
export function isFinancialGroupRecord(value: unknown): value is FinancialGroupRecord {
  try {
  if (inspectBoundedJson(value) || !record(value) || !hasOnlyKeys(value,["descriptor","state","jobId","planDigest","committedMemberIds","revision","createdAt","updatedAt","completedAt","invalidationReason","accountId","activeNetMinor","activeMemberCount","accountingDay"])) return false;
  const g=value as unknown as FinancialGroupRecord;
  if (!isFinancialGroupDescriptor(g.descriptor) || !["pending","complete","invalidated"].includes(g.state) || !safe(g.revision) || g.revision<1 || !HEX.test(g.planDigest) || (typeof g.jobId!=="string"||!/^job-[a-f0-9]{64}$/.test(g.jobId)) || !Array.isArray(g.committedMemberIds) || new Set(g.committedMemberIds).size!==g.committedMemberIds.length || g.committedMemberIds.some(id=>!g.descriptor.memberTradeIds.includes(id)) || g.accountId!==g.descriptor.accountId || g.accountingDay!==(g.descriptor.accountingDay.state==="known"?g.descriptor.accountingDay.day:null) || new TextEncoder().encode(JSON.stringify(g)).length>FINANCIAL_LIMITS.groupBytes) return false;
  const iso=(v:unknown):v is string=>typeof v==="string"&&v.length===24&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
  if(!iso(g.createdAt)||!iso(g.updatedAt)||g.updatedAt<g.createdAt||g.completedAt!==null&&(!iso(g.completedAt)||g.completedAt<g.createdAt||g.completedAt>g.updatedAt)||g.committedMemberIds.join()!==[...g.committedMemberIds].sort().join()||g.state==="pending"&&g.committedMemberIds.length>=g.descriptor.memberTradeIds.length)return false;
  const complete=g.state==="complete";
  return (!complete || g.committedMemberIds.length===g.descriptor.memberTradeIds.length) && g.activeNetMinor===(complete?financialNumber(g.descriptor.reportedNet):null) && g.activeMemberCount===(complete && g.descriptor.reportedNet.state==="known"?g.descriptor.memberTradeIds.length:0) && (complete?typeof g.completedAt==="string":g.completedAt===null || g.state==="invalidated") && (g.state==="invalidated"?typeof g.invalidationReason==="string" && g.invalidationReason.length>0:g.invalidationReason===null);
  }catch{return false;}
}
export function observationMinor(observation: FinancialObservation, currency: string): number | null {
  if (observation.amount.state!=="known") return null;
  if (observation.amount.value.denomination.kind!=="currency" || observation.amount.value.denomination.code!==currency) throw new Error("Financial denomination mismatch.");
  const decimal=parseDecimal(observation.amount.value.value);
  if (!decimal || normalizeDecimal(decimal).scale>currencyExponent(currency)) throw new Error("Financial amount is not exact in minor units.");
  return decimalToMinor(decimal,currency);
}

/** SHA256 over canonical JSON. Browser-safe validation shares exactly the server digest bytes. */
export function digest(value: unknown): string {
  const json=JSON.stringify(value,(_key,held)=>held!==null&&typeof held==="object"&&!Array.isArray(held)?Object.fromEntries(Object.keys(held).sort().map(key=>[key,held[key]])):held);
  const bytes=new TextEncoder().encode(json), length=Math.ceil((bytes.length+9)/64)*64;
  const data=new Uint8Array(length);data.set(bytes);data[bytes.length]=128;
  const view=new DataView(data.buffer);const bits=BigInt(bytes.length)*8n;
  view.setUint32(length-8,Number(bits>>32n));view.setUint32(length-4,Number(bits&0xffffffffn));
  const k=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  const h=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const rotate=(n:number,r:number)=>(n>>>r)|(n<<(32-r));
  for(let offset=0;offset<length;offset+=64){
    const w=new Uint32Array(64);for(let i=0;i<16;i++)w[i]=view.getUint32(offset+i*4);
    for(let i=16;i<64;i++){const a=w[i-15],b=w[i-2];w[i]=w[i-16]+(rotate(a,7)^rotate(a,18)^(a>>>3))+w[i-7]+(rotate(b,17)^rotate(b,19)^(b>>>10));}
    let [a,b,c,d,e,f,g,z]=h;
    for(let i=0;i<64;i++){const t1=(z+(rotate(e,6)^rotate(e,11)^rotate(e,25))+((e&f)^(~e&g))+k[i]+w[i])|0;const t2=((rotate(a,2)^rotate(a,13)^rotate(a,22))+((a&b)^(a&c)^(b&c)))|0;z=g;g=f;f=e;e=(d+t1)|0;d=c;c=b;b=a;a=(t1+t2)|0;}
    [a,b,c,d,e,f,g,z].forEach((n,i)=>h[i]=(h[i]+n)>>>0);
  }
  return h.map(n=>n.toString(16).padStart(8,"0")).join("");
}

export interface ImportFinancialSummary {
 version:1; currency:string; knownIndividualNet:number; unknownIndividualNet:number;
 knownTotalCost:number; unknownTotalCost:number; groups:number; knownCombinedGroups:number;
 unattributedGroups:number; individualOutcomeCoverage:"complete"|"incomplete";
}
export function financialSummaryDigest(summary:ImportFinancialSummary):string {return digest(["vertsai.import.financial-summary",1,summary]);}
export function isImportFinancialSummary(value:unknown,totalTrades:number):value is ImportFinancialSummary {
 if(inspectBoundedJson(value) || !record(value) || !hasOnlyKeys(value,["version","currency","knownIndividualNet","unknownIndividualNet","knownTotalCost","unknownTotalCost","groups","knownCombinedGroups","unattributedGroups","individualOutcomeCoverage"]) || value.version!==1 || !isCurrency(value.currency))return false;
 const counts=[value.knownIndividualNet,value.unknownIndividualNet,value.knownTotalCost,value.unknownTotalCost,value.groups,value.knownCombinedGroups,value.unattributedGroups];
 return counts.every(n=>safe(n)&&n>=0) && (value.knownIndividualNet as number)+(value.unknownIndividualNet as number)===totalTrades && (value.knownTotalCost as number)+(value.unknownTotalCost as number)===totalTrades && (value.knownCombinedGroups as number)<=(value.groups as number) && (value.unattributedGroups as number)<=(value.groups as number) && (value.groups as number)<=totalTrades && value.individualOutcomeCoverage===(value.unknownIndividualNet===0?"complete":"incomplete");
}
