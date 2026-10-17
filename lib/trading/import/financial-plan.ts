import { FINANCIAL_LIMITS, observationMinor, financialNumber, type TradeFinancialKnowledge, type FinancialAmount, isTradeFinancialKnowledge, isFinancialGroupDescriptor, isFinancialEvidenceEnvelope, type FinancialInterpretation, type FinancialEvidenceEnvelope, type FinancialGroupDescriptor, knownFinancial, unavailableFinancial } from "../financial-knowledge.ts";
import { isFinancialTradeInput } from "../trades.ts";
import { inspectBoundedJson, hasOnlyKeys } from "./contract-runtime.ts";
import { digest } from "./event-identity.ts";
import { fingerprintSourceSchema } from "./schema-fingerprint.ts";
import { mappingSpecificationDigest, validateMappingSpecification, isMappingSpecificationRuntimeValid, mappedTimestampConnector, resolveMappedTimestamp } from "./mapping-spec.ts";
import { validateMappingConfirmations, validateProvenance } from "./provenance.ts";
import { genericConfirmationDigest, genericWorkflowContextDigest } from "./generic-provenance.ts";
import { decodeImportAccountContext, decodeImportWorkflowContext, getImportMappingRevision, importAccountContextDigest } from "./workflow-contract.ts";
import { resolveCompleteAuthoritativeObservation, type FinancialMetric } from "./financial-observations.ts";
import { futuresCostComponentEvidence } from "./legacy-bridge.ts";
import { computeTradingDay } from "../trading-day.ts";
import { validateCanonicalExecutionEvent } from "./canonical-validation.ts";
import { normalizeDecimal, parseDecimal, decimalToString } from "../decimal.ts";
import type { ImportWorkItem } from "./jobs.ts";

/** Complete membership/closure is checked before any job/queue/item publication. */
export function financialPlanIssue(items:readonly ImportWorkItem[],accountId:string):"invalid-plan"|"resource-limit"|null {
 if(inspectBoundedJson(items))return "invalid-plan";
 const groups=new Map<string,FinancialGroupDescriptor>();
 for(const item of items){
  if(!hasOnlyKeys(item,["tradeId","input","identities","financialGroup"]))return "invalid-plan";
  if(item.financialGroup){const d=item.financialGroup;if(!validateHistoricalFinancialGroup(d) || groups.has(d.groupId) || d.accountId!==accountId || d.memberTradeIds[0]!==item.tradeId)return "invalid-plan";groups.set(d.groupId,d);}
 }
 if(groups.size>FINANCIAL_LIMITS.groupsPerJob)return "resource-limit";
 for(const item of items){
  if(!isFinancialTradeInput(item.input)){if(item.financialGroup)return "invalid-plan";continue;}
  const f=item.input.financial;
  if(!hasOnlyKeys(item.input,["accountId","setupId","market","symbol","instrument","executions","otherFeesMinor","reportedNetPnlMinor","journal","sourcePrecision","source","importId","grouping","pnlMethod","financial"]) || item.input.accountId!==accountId || f.version!==2 || !isTradeFinancialKnowledge(f,f.groupRef?groups.get(f.groupRef):undefined) || !validateSourceFinancialMetrics(f) || f.sourceEvidence!==null&&f.sourceEvidence.interpretation.accountContext.accountId!==accountId || f.sourceEvidence!==null&&!validateHistoricalFinancialEvidence(f.sourceEvidence) || f.originalSourceEvidence!==null&&!validateHistoricalFinancialEvidence(f.originalSourceEvidence))return "invalid-plan";
  if(f.groupRef){const g=groups.get(f.groupRef);if(!g || !g.memberTradeIds.includes(item.tradeId) || g.currency!==f.currency || g.evidence.interpretation.interpretationDigest!==f.sourceEvidence?.interpretation.interpretationDigest)return "invalid-plan";}
 }
 for(const g of groups.values()){
  const members=items.filter(item=>isFinancialTradeInput(item.input)&&item.input.financial.groupRef===g.groupId);
  if(members.length!==g.memberTradeIds.length || g.memberTradeIds.some(id=>!members.some(item=>item.tradeId===id)))return "invalid-plan";
  const identities=[...new Map(members.flatMap(item=>item.identities).map(id=>[`${id.family}:${id.occurrence}`,id])).values()].sort((a,b)=>digest(a).localeCompare(digest(b)));
  if(digest(identities)!==digest(g.sourceIdentityRefs))return "invalid-plan";
 }
 return null;
}
export function financialGroupDescriptors(items:readonly ImportWorkItem[]):ReadonlyMap<string,FinancialGroupDescriptor>{return new Map(items.flatMap(item=>item.financialGroup?[[item.financialGroup.groupId,item.financialGroup] as const]:[]));}

/** Replays retained mapped facts, never manufactures the deleted original CSV. */
export function validateHistoricalFinancialEvidence(envelope:unknown):envelope is FinancialEvidenceEnvelope {
 try{
 if(!isFinancialEvidenceEnvelope(envelope))return false;
 const i=envelope.interpretation,s=i.specification;
 if(!isMappingSpecificationRuntimeValid(s))return false;
 const fingerprint=fingerprintSourceSchema(i.schema),revision=getImportMappingRevision(s.origin),account=decodeImportAccountContext(i.accountContext),workflow=decodeImportWorkflowContext(i.workflowContext),accountDigest=importAccountContextDigest(i.accountContext);
 const {interpretationDigest:_excluded,...body}=i;void _excluded;
 if(!revision.ok||revision.value!==i.mappingRevision||!account.ok||!workflow.ok||!accountDigest.ok||accountDigest.value!==i.accountContextDigest||account.value.currency!==envelope.accountCurrency||fingerprint.structural!==envelope.structuralSchemaFingerprint||s.schemaFingerprint!==fingerprint.structural||mappingSpecificationDigest(s)!==envelope.mappingDigest||genericConfirmationDigest(i.confirmations)!==envelope.confirmationDigest||genericWorkflowContextDigest(workflow.value)!==envelope.workflowContextDigest||digest(workflow.value.sourcePrecision)!==digest(envelope.sourcePrecision)||workflow.value.rowGranularity!==envelope.rowGranularity||i.interpretationDigest!==digest(["vertsai.financial-interpretation",1,body]))return false;
 if(validateMappingConfirmations({confirmations:i.confirmations,schemaFingerprint:fingerprint.structural,mappingDigest:envelope.mappingDigest,mappingRevision:i.mappingRevision}).issues.length||validateMappingSpecification({specification:s,headers:i.schema.columns.map(c=>c.header),structuralFingerprint:fingerprint.structural,confirmations:i.confirmations}).length)return false;
 if(validateProvenance({provenance:envelope.provenance,confirmations:i.confirmations,artifactDigests:new Set([envelope.artifactDigest]),schemaFingerprint:fingerprint.structural,mappingDigest:envelope.mappingDigest,mappingRevision:i.mappingRevision,sourceColumnCount:i.schema.columns.length,mappingSpecification:s,expectedPreset:s.origin.kind==="provider-preset"?{id:s.origin.presetId,version:s.origin.presetVersion}:null,confirmationRefsByTarget:new Map(envelope.provenance.map(p=>[p.target,new Set(p.confirmationRefs)])),...(s.currency.source==="file"?{confirmationExpectationsByTarget:new Map(["currency","price.denomination","instrument.settlementCurrency"].map(target=>[target,[{kind:"currency" as const,target:"currency",acceptedValue:s.currency.value!}]]))}:{})}).length)return false;
 const normalize=(v:string)=>{const parsed=parseDecimal(v);return parsed?decimalToString(normalizeDecimal(parsed)):null;};
 for(const event of envelope.events){
  if(validateCanonicalExecutionEvent(event).status!=="valid"||digest(event.origin)!==digest(s.origin))return false;
  const nodes=envelope.provenance.filter(p=>p.location.sourceOrdinal===event.ordering.sourceOrdinal),byTarget=new Map(nodes.map(p=>[p.target,p]));
  if(nodes.some(p=>p.location.columns.some(c=>c>=i.schema.columns.length))||event.provenanceRefs.some(ref=>!nodes.some(p=>p.provenanceRef===ref)))return false;
  for(const [target,expected] of [["instrument.market",event.instrument.market],["instrument.symbol",event.instrument.market==="stocks"?event.instrument.symbol:event.instrument.market==="futures"&&event.instrument.symbol.state==="known"?event.instrument.symbol.value:null],["quantity",event.quantity],["quantityUnit",event.quantityUnit],["price",event.price.value]] as const){const node=byTarget.get(target);if(!node||node.normalizedValue===null||(["quantity","price"].includes(target)?normalize(node.normalizedValue)!==normalize(expected!):node.normalizedValue!==expected))return false;}
  for (const binding of s.moneyDenominations ?? []) {
    const denomination = byTarget.get("financial.commission.denomination");
    if (!denomination || denomination.normalizedValue !== envelope.accountCurrency || denomination.location.columns.length !== 1 || denomination.location.columns[0] !== binding.column.ordinal || denomination.sourceLexemes.length !== 1 || denomination.sourceLexemes[0]!.trim().toUpperCase() !== envelope.accountCurrency) return false;
  }
  const timestamp=byTarget.get("timestamp");
  if(timestamp ? timestamp.normalizedValue!==event.timestamp.instant : (()=>{const date=byTarget.get("timestamp.date")?.normalizedValue,time=byTarget.get("timestamp.time")?.normalizedValue,connector=mappedTimestampConnector(s.time.format);return date===null||date===undefined||time===null||time===undefined||connector===null||resolveMappedTimestamp(`${date}${connector}${time}`,s)?.instant!==event.timestamp.instant;})())return false;
  const action=byTarget.get("action");if(!action||action.normalizedValue!==event.action.side)return false;
 }
 const targets={"commission":"financial.commission","execution-fee":"financial.executionFee","other-fee":"financial.otherFee","total-execution-cost":"financial.totalExecutionCost","reported-gross-pnl":"financial.reportedGrossPnl","reported-net-pnl":"financial.reportedNetPnl"} as const;
 for(const observation of envelope.observations){
  if(observation.scope.kind!=="execution")return false;const eventRef=observation.scope.eventRef;
  if(observation.metric==="calculated-gross-pnl"||observation.metric==="calculated-net-pnl")return false;
  const target=targets[observation.metric],semantics=s.financialSemantics?.find(v=>v.target===target),node=envelope.provenance.find(p=>p.target===target&&observation.provenanceRefs.includes(p.provenanceRef));
  if(!semantics||!node||observation.scope.kind!=="execution"||!envelope.events.some(e=>e.eventRef===eventRef&&e.ordering.sourceOrdinal===node.location.sourceOrdinal)||observation.factRef!==`fact:${digest([envelope.artifactDigest,node.location.sourceOrdinal,target,"fact"]).slice(0,48)}`||observation.observationRef!==`obs:${digest([eventRef,target]).slice(0,48)}`||observation.relationship!==(target==="financial.totalExecutionCost"?"total":observation.metric.endsWith("pnl")?"measurement":"charge")||semantics.authority!==observation.authority||semantics.basis!==observation.basis||semantics.completeness!==observation.completeness)return false;
  if(semantics.target==="financial.totalExecutionCost"&&digest([...observation.includesObservationRefs].sort())!==digest(semantics.executionCostTotal.includesComponentTargets.map(component=>envelope.observations.find(o=>o.scope.kind==="execution"&&o.scope.eventRef===eventRef&&o.provenanceRefs.some(ref=>envelope.provenance.some(p=>p.provenanceRef===ref&&p.target===component)))?.observationRef??null).sort()))return false;
  if(observation.amount.state==="known"&&(node.normalizedValue===null||normalize(node.normalizedValue)!==normalize(observation.amount.value.value)))return false;
 }
 return true;
 }catch{return false;}
}
export function buildFinancialInterpretation(input:Omit<FinancialInterpretation,"version"|"purpose"|"interpretationDigest"|"accountContextDigest">):FinancialInterpretation {
 const accountDigest=importAccountContextDigest(input.accountContext);if(!accountDigest.ok)throw new Error("Invalid historical account context.");
 const body={version:1 as const,purpose:"historical-import-evidence" as const,...structuredClone(input),confirmations:[...structuredClone(input.confirmations)].sort((a,b)=>a.confirmationRef.localeCompare(b.confirmationRef)),accountContextDigest:accountDigest.value};
 return {...body,interpretationDigest:digest(["vertsai.financial-interpretation",1,body])};
}

function historicalMetric(evidence:FinancialEvidenceEnvelope,metric:FinancialMetric):FinancialAmount|null {
 let sum=0;const refs:string[]=[];let missing=0,partial=false,unresolved=false;let basis:Extract<FinancialAmount,{state:"known"}>["basis"]|null=null;
 for(const event of evidence.events){
  const raw=evidence.observations.filter(o=>o.scope.kind==="execution"&&o.scope.eventRef===event.eventRef&&o.metric===metric);
  const local=event.instrument.market==="futures"?futuresCostComponentEvidence(raw):raw;
  const resolved=resolveCompleteAuthoritativeObservation({observations:local,scope:{kind:"execution",eventRef:event.eventRef},metric});
  if(!resolved.ok){missing++;partial ||= local.some(o=>o.completeness==="partial");unresolved ||= local.some(o=>o.amount.state==="unresolved"||o.authority!=="authoritative");refs.push(...local.map(o=>o.observationRef));continue;}
  const n=observationMinor(resolved.observation,evidence.accountCurrency);if(n===null||basis!==null&&basis!==resolved.observation.basis)return null;
  basis=resolved.observation.basis;sum+=n;if(!Number.isSafeInteger(sum))return null;refs.push(resolved.observation.observationRef);
 }
 if(missing&&metric==="total-execution-cost"&&evidence.events.every(e=>e.instrument.market==="futures")){
  const components=evidence.observations.filter(o=>["commission","execution-fee","other-fee"].includes(o.metric)&&o.authority==="authoritative"&&o.amount.state==="known");
  if(components.length){partial=true;refs.push(...components.map(o=>o.observationRef));}
 }
 return missing?unavailableFinancial(partial||missing<evidence.events.length?"partial":unresolved?"unresolved":"not-provided",[...new Set(refs)]):knownFinancial(sum,basis??"source-reported",refs);
}
function historicalMetricMatches(evidence:FinancialEvidenceEnvelope,metric:FinancialMetric,amount:FinancialAmount):boolean {
 const expected=historicalMetric(evidence,metric);
 return expected!==null&&digest({...expected,observationRefs:[...expected.observationRefs].sort()})===digest({...amount,observationRefs:[...amount.observationRefs].sort()});
}
export function validateHistoricalFinancialGroup(value:unknown):value is FinancialGroupDescriptor {
 if(!isFinancialGroupDescriptor(value)||!validateHistoricalFinancialEvidence(value.evidence)||value.accountId!==value.evidence.interpretation.accountContext.accountId||!historicalMetricMatches(value.evidence,"reported-net-pnl",value.reportedNet))return false;
 if(value.sourceIdentityRefs.length!==value.evidence.events.length||value.sourceIdentityRefs.some(id=>!hasOnlyKeys(id,["version","family","event","stream","occurrence","multiplicity","allocationIds"])||id.version!==1||![id.family,id.event,id.stream].every(v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v))||!Number.isSafeInteger(id.occurrence)||id.occurrence<0||!Number.isSafeInteger(id.multiplicity)||id.multiplicity<=id.occurrence||id.multiplicity>100||!Array.isArray(id.allocationIds)||id.allocationIds.length<1||id.allocationIds.length>2||new Set(id.allocationIds).size!==id.allocationIds.length||id.allocationIds.some(member=>!value.memberTradeIds.includes(member)))||new Set(value.sourceIdentityRefs.map(id=>id.family+":"+id.occurrence)).size!==value.sourceIdentityRefs.length)return false;
 const context=value.evidence.interpretation.accountContext;
 return digest([...new Set(value.evidence.events.map(e=>computeTradingDay(e.timestamp.instant,context.timezone,context.dayBoundaryMinutes)))].sort())===digest([...value.sourceTradingDays].sort());
}
export function validateSourceFinancialMetrics(f:TradeFinancialKnowledge):boolean {
 if(f.basisState!=="source-valid")return true;
 if(!f.sourceEvidence)return false;
 if(f.groupRef!==null)return [f.reportedGross,f.commission,f.executionFees,f.otherFees,f.totalCost,f.reportedNet,f.effectiveNet].every(a=>a.state==="unavailable"&&a.reason==="group-only");
 for(const [key,metric]of [["reportedGross","reported-gross-pnl"],["commission","commission"],["executionFees","execution-fee"],["otherFees","other-fee"],["totalCost","total-execution-cost"],["reportedNet","reported-net-pnl"]] as const)if(!historicalMetricMatches(f.sourceEvidence,metric,f[key]))return false;
 if(f.totalCost.state==="unavailable"&&f.effectiveNet.state==="known"&&(f.reportedNet.state!=="known"||financialNumber(f.reportedNet)!==financialNumber(f.effectiveNet)||f.effectiveNet.basis!==f.reportedNet.basis||digest(f.effectiveNet.observationRefs)!==digest(f.reportedNet.observationRefs)))return false;
 return true;
}
