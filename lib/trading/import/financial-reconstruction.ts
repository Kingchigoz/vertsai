import type { TradingAccount } from "../accounts.ts";
import type { StocksInstrument, FuturesInstrument } from "../instruments.ts";
import { parseDecimal, normalizeDecimal, decimalToString } from "../decimal.ts";
import { executionFingerprints, type FinancialExecution } from "../executions.ts";
import { deriveFinancialTrade, splitFinancialExecutionsOnFlip } from "../trade-derivation.ts";
import { buildFinancialTrade, type FinancialTradeInput } from "../trades.ts";
import { computeTradingDay } from "../trading-day.ts";
import { reconcilePnl, type SourcePrecision } from "../pnl-reconciliation.ts";
import { financialGroupId, financialGroupSignature, financialGroupDescriptorDigest, tradeFinancialSignature, isFinancialEvidenceEnvelope, isFinancialGroupDescriptor, knownFinancial, unavailableFinancial, financialNumber, observationMinor, type FinancialInterpretation, type FinancialAmount, type FinancialEvidenceEnvelope, type FinancialGroupDescriptor, type TradeFinancialKnowledge } from "../financial-knowledge.ts";
import { validateCanonicalExecutionEvent } from "./canonical-validation.ts";
import type { CanonicalExecutionEvent } from "./canonical.ts";
import { digest, type SourceEventIdentity } from "./event-identity.ts";
import { additiveFinancialObservations, resolveCompleteAuthoritativeObservation, validateFinancialObservations, type FinancialMetric, type FinancialObservation } from "./financial-observations.ts";
import { bridgeCanonicalExecutionsToLegacy, bridgeFee, futuresCostComponentEvidence, resolveFuturesImportInstrument } from "./legacy-bridge.ts";
import { buildFinancialInterpretation, validateHistoricalFinancialEvidence } from "./financial-plan.ts";
import type { GenericMappingSpecification } from "./mapping-spec.ts";
import type { MappingConfirmation } from "./provenance.ts";
import type { ImportWorkflowContext } from "./workflow-contract.ts";
import type { GenericImportEvidence } from "./generic-provenance.ts";
import type { RetainedImportSource } from "./retained-source.ts";
import { tradeIdForImportedTrade } from "./identity.ts";
import { ImportSafetyError, type ImportWorkItem } from "./jobs.ts";

export interface FinancialReconstructedTrade {tradeId:string;symbol:string;executions:FinancialExecution[];events:CanonicalExecutionEvent[];identities:SourceEventIdentity[];input:FinancialTradeInput}
function refuse(code:string,message:string):never{throw new ImportSafetyError(code,message);}
const decimal=(value:string)=>decimalToString(normalizeDecimal(parseDecimal(value)!));
function importInstrument(event:CanonicalExecutionEvent,currency:string):StocksInstrument|FuturesInstrument {
 if(event.instrument.market==="stocks")return {market:"stocks",settlementCurrency:currency};
 if(event.instrument.market!=="futures")return refuse("legacy-market-unsupported","Only stock and futures executions are supported.");
 const instrument=resolveFuturesImportInstrument(event.instrument);
 if(!instrument)return refuse("futures-contract-unknown","Futures root, contract month, or contract specification is unknown.");
 return instrument;
}
function sourceSymbol(event:CanonicalExecutionEvent):string {
 if(event.instrument.market==="stocks")return event.instrument.symbol;
 if(event.instrument.market==="futures")return event.instrument.root.toUpperCase();
 return refuse("legacy-market-unsupported","Only stock and futures executions are supported.");
}
function sourceIdentities(events:readonly CanonicalExecutionEvent[]):Map<string,SourceEventIdentity>{
 const ordered=[...events].sort((a,b)=>{const left=BigInt(a.timestamp.epochNanoseconds),right=BigInt(b.timestamp.epochNanoseconds);return left<right?-1:left>right?1:a.ordering.sequence-b.ordering.sequence;});
 const values=ordered.map(e=>{if(e.instrument.market!=="stocks"&&e.instrument.market!=="futures")return refuse("legacy-market-unsupported","Only stock and futures executions are supported.");const symbol=e.instrument.market==="stocks"?e.instrument.symbol:`${e.instrument.root}:${e.instrument.contractMonth}`;const family=digest([e.instrument.market,symbol.toUpperCase(),new Date(e.timestamp.instant).toISOString(),e.action.side]);return {family,event:digest([family,decimal(e.quantity),decimal(e.price.value),null])};});
 const stream=digest(values),counts=new Map<string,number>(),seen=new Map<string,number>();for(const v of values)counts.set(v.family,(counts.get(v.family)??0)+1);
 return new Map(ordered.map((e,i)=>{const v=values[i],occurrence=seen.get(v.family)??0;seen.set(v.family,occurrence+1);return [e.eventRef,{version:1,...v,stream,occurrence,multiplicity:counts.get(v.family)!}];}));
}
export function buildFinancialEvidenceEnvelope(evidence:GenericImportEvidence,source:RetainedImportSource,events:readonly CanonicalExecutionEvent[],currency:string,precision:SourcePrecision,interpretation:FinancialInterpretation,excludeObservations:ReadonlySet<string>=new Set()):FinancialEvidenceEnvelope {
 const eventsByRef=new Set(events.map(e=>e.eventRef));
 const observations=evidence.observations.filter(o=>o.scope.kind==="execution"&&eventsByRef.has(o.scope.eventRef)&&!excludeObservations.has(o.observationRef));
 const excludedProvenance=new Set(evidence.observations.filter(o=>excludeObservations.has(o.observationRef)).flatMap(o=>o.provenanceRefs).filter(ref=>evidence.provenance.find(p=>p.provenanceRef===ref)?.target.startsWith("financial.")));
 const nodes=evidence.provenance.filter(p=>events.some(e=>e.ordering.sourceOrdinal===p.location.sourceOrdinal)&&!excludedProvenance.has(p.provenanceRef));
 const envelope:FinancialEvidenceEnvelope={interpretation:structuredClone(interpretation),version:1,artifactDigest:evidence.artifactDigest,structuralSchemaFingerprint:evidence.structuralSchemaFingerprint,mappingDigest:evidence.mappingDigest,confirmationDigest:evidence.confirmationDigest,workflowContextDigest:evidence.workflowContextDigest,sourceCurrency:currency,accountCurrency:currency,sourcePrecision:precision,rowGranularity:"execution",observations:structuredClone(observations),provenance:structuredClone(nodes),sourceRows:events.map(e=>{const row=source.rows.find(r=>r.sourceOrdinal===e.ordering.sourceOrdinal);if(!row)return refuse("invalid-plan","Source financial row is missing.");return {artifactDigest:evidence.artifactDigest,canonicalRowIndex:row.sourceOrdinal,sourceLine:row.line,eventRef:e.eventRef,financialCells:observations.filter(o=>o.scope.kind==="execution"&&o.scope.eventRef===e.eventRef).flatMap(o=>o.provenanceRefs.flatMap(ref=>{const node=nodes.find(p=>p.provenanceRef===ref);return node?.target.startsWith("financial.")?node.location.columns.map((columnIndex,index)=>({columnIndex,raw:node.sourceLexemes[index]??row.cells[columnIndex],observationRef:o.observationRef})):[];}))};}),events:structuredClone(events.map(e=>({...e,financialObservationRefs:e.financialObservationRefs.filter(ref=>!excludeObservations.has(ref))})))};
 if(!isFinancialEvidenceEnvelope(envelope)||!validateHistoricalFinancialEvidence(envelope))refuse("financial-evidence-resource-limit","Financial source evidence is invalid or exceeds its immutable snapshot limits.");return envelope;
}
function aggregateMetric(events:readonly CanonicalExecutionEvent[],observations:readonly FinancialObservation[],metric:FinancialMetric,currency:string):FinancialAmount {
 let sum=0;const refs:string[]=[];let missing=0,partial=false,unresolved=false;let basis:Extract<FinancialAmount,{state:"known"}>["basis"]|null=null;
 for(const event of events){const raw=observations.filter(o=>o.scope.kind==="execution"&&o.scope.eventRef===event.eventRef&&o.metric===metric);const local=event.instrument.market==="futures"?futuresCostComponentEvidence(raw):raw;const resolved=resolveCompleteAuthoritativeObservation({observations:local,scope:{kind:"execution",eventRef:event.eventRef},metric});
  if(!resolved.ok){missing++;partial ||= local.some(o=>o.completeness==="partial");unresolved ||= local.some(o=>o.amount.state==="unresolved" || o.authority!=="authoritative");refs.push(...local.map(o=>o.observationRef));continue;}
  if(basis!==null&&basis!==resolved.observation.basis)refuse("financial-conflict","Financial authorities have incompatible bases.");basis=resolved.observation.basis;
  const amount=observationMinor(resolved.observation,currency);if(amount===null)refuse("financial-conflict","Resolved financial amount is unavailable.");sum+=amount;if(!Number.isSafeInteger(sum))refuse("unsafe-money","Financial sum is outside safe minor units.");refs.push(resolved.observation.observationRef);
 }
 if(missing)return unavailableFinancial(partial||missing<events.length?"partial":unresolved?"unresolved":"not-provided",refs);
 return knownFinancial(sum,basis??"source-reported",refs);
}
/** Identity-connected execution units use the accepted split and fingerprint algorithms. Financial reports do not participate in discovery. */
export function reconstructFinancialSourceUnits(events:readonly CanonicalExecutionEvent[],observations:readonly FinancialObservation[],account:Pick<TradingAccount,"id"|"currency">):Omit<FinancialReconstructedTrade,"input">[] {
 for(const event of events)importInstrument(event,account.currency);
 if(events.some(event=>validateCanonicalExecutionEvent(event).status!=="valid"||event.externalIdentifiers.length>0)||validateFinancialObservations(observations).length||!additiveFinancialObservations(observations).ok)refuse("financial-conflict","Canonical execution-unit evidence is invalid.");
 const identities=sourceIdentities(events),buckets=new Map<string,CanonicalExecutionEvent[]>();
 for(const e of events){const symbol=sourceSymbol(e),key=e.instrument.market==="futures"?`futures:${symbol}:${e.instrument.contractMonth}`:`stocks:${symbol}`;const list=buckets.get(key)??[];list.push(e);buckets.set(key,list);}
 const provisional:{tradeId:string;symbol:string;executions:FinancialExecution[];events:CanonicalExecutionEvent[];identities:SourceEventIdentity[]}[]=[],occurrences=new Map<string,number>();
 for(const local of buckets.values()){
  const symbol=sourceSymbol(local[0]),instrument=importInstrument(local[0],account.currency);
  // Keep the display root while including the contract month in futures fill identity.
  const identitySymbol=instrument.market==="futures"?`${symbol}:${instrument.contractMonth}`:symbol;
  const bySequence=new Map(local.map(e=>[e.ordering.sequence,e]));
  const fills=local.map(e=>{const fee=aggregateMetric([e],observations,"total-execution-cost",account.currency);let feeMinor=financialNumber(fee);if(e.instrument.market==="futures"){const resolved=bridgeFee(e,observations.filter(o=>o.scope.kind==="execution"&&o.scope.eventRef===e.eventRef),account.currency);if(!resolved.ok&&resolved.issue.code!=="legacy-fee-unavailable")refuse(resolved.issue.code,resolved.issue.message);feeMinor=resolved.ok?resolved.feeMinor:null;}return {sequence:e.ordering.sequence,side:e.action.side,quantity:e.quantity,price:e.price.value,at:new Date(Number(BigInt(e.timestamp.epochNanoseconds)/1_000_000n)).toISOString(),feeMinor,externalId:null,fingerprint:null};});
  const split=splitFinancialExecutionsOnFlip(fills,instrument.market);if(!split.ok)refuse("invalid-executions","Execution reconstruction is invalid.");
  for(const group of split.groups){const prints=executionFingerprints(account.id,identitySymbol,group),base=tradeIdForImportedTrade(prints),occurrence=occurrences.get(base)??0;occurrences.set(base,occurrence+1);const selected=group.map(e=>bySequence.get(e.sequence)!);provisional.push({tradeId:tradeIdForImportedTrade(prints,occurrence),symbol,executions:group.map((e,i)=>({...e,fingerprint:prints[i]})),events:selected,identities:selected.map(e=>structuredClone(identities.get(e.eventRef)!))});}
 }
 provisional.sort((a,b)=>Date.parse(a.executions[0].at)-Date.parse(b.executions[0].at));
 const allocations=new Map<string,string[]>();for(const t of provisional)for(const e of t.events)allocations.set(e.eventRef,[...new Set([...(allocations.get(e.eventRef)??[]),t.tradeId])]);
 for(const t of provisional)t.identities.forEach((id,i)=>id.allocationIds=allocations.get(t.events[i].eventRef)!);
 return provisional;
}
export function reconstructFinancialImport(args:{events:readonly CanonicalExecutionEvent[];evidence:GenericImportEvidence;source:RetainedImportSource;account:TradingAccount;precision:SourcePrecision;specification:GenericMappingSpecification;confirmations:readonly MappingConfirmation[];workflowContext:ImportWorkflowContext}):{trades:FinancialReconstructedTrade[];work:ImportWorkItem[];groups:FinancialGroupDescriptor[]} {
 const {events,evidence,source,account,precision}=args;
 const interpretation=buildFinancialInterpretation({schema:{version:1,delimiter:source.delimiter,columns:source.headers.map((header,ordinal)=>({header,ordinal}))},specification:args.specification,confirmations:[...args.confirmations],mappingRevision:evidence.mappingRevision,workflowContext:args.workflowContext,accountContext:{version:1,accountId:account.id,status:account.status,currency:account.currency,markets:account.markets,category:account.category,capitalKind:account.capitalKind,timezone:account.timezone,dayBoundaryMinutes:account.dayBoundaryMinutes}});
 for(const event of events)importInstrument(event,account.currency);
 if(!events.length || events.length!==source.rows.length || events.some(e=>validateCanonicalExecutionEvent(e).status!=="valid") || validateFinancialObservations(evidence.observations).length || !additiveFinancialObservations(evidence.observations).ok)refuse("financial-conflict","Canonical financial evidence is invalid.");
 const bridge=bridgeCanonicalExecutionsToLegacy({events,observations:evidence.observations,financialGroups:[],context:{accountCurrency:account.currency}});
 if(!bridge.ok && bridge.issues.some(i=>i.code!=="legacy-fee-unavailable"))refuse(bridge.issues.find(i=>i.code!=="legacy-fee-unavailable")!.code,"Execution evidence is outside the accepted persistence domain.");
 // The strict legacy bridge can exit a row at its unavailable fee. Check later identity facts independently.
 if(events.some(e=>e.externalIdentifiers.length>0))refuse("legacy-external-id-unsupported","External identifier namespaces cannot be discarded.");
 for(const observation of evidence.observations)if(observation.amount.state==="known")observationMinor(observation,account.currency);
 const provisional=reconstructFinancialSourceUnits(events,evidence.observations,account);
 const allocations=new Map<string,string[]>();for(const trade of provisional)for(const event of trade.events)allocations.set(event.eventRef,[...new Set([...(allocations.get(event.eventRef)??[]),trade.tradeId])]);
 const components:string[][]=[];const unseen=new Set(provisional.map(t=>t.tradeId));
 while(unseen.size){const held=[unseen.values().next().value!];unseen.delete(held[0]);for(let index=0;index<held.length;index++){const t=provisional.find(t=>t.tradeId===held[index])!;for(const e of t.events)for(const id of allocations.get(e.eventRef)!)if(unseen.delete(id))held.push(id);}if(held.length>1)components.push(held.sort());}
 const groups:FinancialGroupDescriptor[]=[],byTrade=new Map<string,FinancialGroupDescriptor>();
 for(const memberTradeIds of components){const members=provisional.filter(t=>memberTradeIds.includes(t.tradeId));const groupEvents=[...new Map(members.flatMap(t=>t.events).map(e=>[e.eventRef,e])).values()].sort((a,b)=>a.ordering.sequence-b.ordering.sequence);
  const total=aggregateMetric(groupEvents,evidence.observations,"total-execution-cost",account.currency);
  if(total.state==="known" || !groupEvents.some(e=>e.financialObservationRefs.some(ref=>evidence.observations.find(o=>o.observationRef===ref)?.metric==="reported-net-pnl")))continue;
  const sourceIdentityRefs=[...new Map(members.flatMap(t=>t.identities).map(id=>[`${id.family}:${id.occurrence}`,id])).values()].sort((a,b)=>digest(a).localeCompare(digest(b)));
  const memberTradingDays=memberTradeIds.map(tradeId=>{const t=members.find(t=>t.tradeId===tradeId)!,instrument=importInstrument(t.events[0],account.currency),d=deriveFinancialTrade(t.executions,{market:instrument.market,instrument,currency:account.currency});if(!d.ok)return refuse("invalid-executions","Trade calculation failed.");return {tradeId,day:computeTradingDay(d.trade.closedAt??d.trade.openedAt,account.timezone,account.dayBoundaryMinutes)};});
  const sourceTradingDays=[...new Set(groupEvents.map(e=>computeTradingDay(new Date(e.timestamp.instant).toISOString(),account.timezone,account.dayBoundaryMinutes)))].sort();
  const days=new Set([...sourceTradingDays,...memberTradingDays.map(p=>p.day)]),groupId=financialGroupId(account.id,memberTradeIds,sourceIdentityRefs);
  const descriptor:FinancialGroupDescriptor={version:1,groupId,accountId:account.id,currency:account.currency,memberTradeIds,sourceIdentityRefs,membership:"complete",memberTradingDays,sourceTradingDays,accountingDay:days.size===1?{state:"known",day:[...days][0]}:{state:"unattributed"},allocation:"group-only",reportedNet:aggregateMetric(groupEvents,evidence.observations,"reported-net-pnl",account.currency),evidence:buildFinancialEvidenceEnvelope(evidence,source,groupEvents,account.currency,precision,interpretation),financialSignature:"",descriptorDigest:""};
  descriptor.financialSignature=financialGroupSignature(descriptor);descriptor.descriptorDigest=financialGroupDescriptorDigest(descriptor);if(!isFinancialGroupDescriptor(descriptor))refuse("financial-group-resource-limit","Complete group exceeds its membership/day/evidence limits.");groups.push(descriptor);for(const id of memberTradeIds)byTrade.set(id,descriptor);
 }
 const trades:FinancialReconstructedTrade[]=provisional.map(t=>{
  const instrument=importInstrument(t.events[0],account.currency);
  const derived=deriveFinancialTrade(t.executions,{market:instrument.market,instrument,currency:account.currency});if(!derived.ok)return refuse("invalid-executions","Trade calculation failed.");
  const group=byTrade.get(t.tradeId),excluded=new Set(group?.evidence.observations.map(o=>o.observationRef)??[]);
  const sourceEvidence=buildFinancialEvidenceEnvelope(evidence,source,t.events,account.currency,precision,interpretation,excluded);
  const metric=(m:FinancialMetric)=>aggregateMetric(t.events,evidence.observations,m,account.currency);
  let totalCost=group?unavailableFinancial("group-only"):metric("total-execution-cost");
  if(!group&&instrument.market==="futures"&&totalCost.state==="unavailable"&&t.executions.some(e=>e.feeMinor!==null)){const refs=evidence.observations.filter(o=>t.events.some(e=>o.scope.kind==="execution"&&o.scope.eventRef===e.eventRef)&&["commission","execution-fee","other-fee"].includes(o.metric)&&o.authority==="authoritative"&&o.amount.state==="known").map(o=>o.observationRef);totalCost=unavailableFinancial("partial",[...new Set([...totalCost.observationRefs,...refs])]);}
  const reportedNet=group?unavailableFinancial("group-only"):metric("reported-net-pnl"),computedGross=knownFinancial(derived.trade.grossPnlMinor,"calculated");
  let effectiveNet:FinancialAmount=group?unavailableFinancial("group-only"):unavailableFinancial(reportedNet.state==="unavailable"?reportedNet.reason:"not-provided");
  if(!group && totalCost.state==="known"){
   const calculated=derived.trade.grossPnlMinor-totalCost.amountMinor,reconciliation=reconcilePnl({derivedNetMinor:calculated,reportedNetMinor:financialNumber(reportedNet),closed:derived.trade.status==="closed",quantity:derived.trade.quantity,instrument,currency:account.currency,precision});
   if(reconciliation.reason==="beyond-precision-bound" || reconciliation.reason==="prices-exact" && reconciliation.gapMinor!==null && Math.abs(reconciliation.gapMinor)>1)refuse("reconstruction-blocked","Reported net disagrees outside accepted reconciliation authority.");
   effectiveNet=knownFinancial(calculated+reconciliation.adjustmentMinor,reconciliation.source==="reported"?"source-reported":"calculated",reconciliation.source==="reported"?reportedNet.observationRefs:totalCost.observationRefs);
  } else if(!group && reportedNet.state==="known")effectiveNet=structuredClone(reportedNet);
  const financial:TradeFinancialKnowledge={version:2,currency:account.currency,computedGross,reportedGross:group?unavailableFinancial("group-only"):metric("reported-gross-pnl"),commission:group?unavailableFinancial("group-only"):metric("commission"),executionFees:group?unavailableFinancial("group-only"):metric("execution-fee"),otherFees:group?unavailableFinancial("group-only"):metric("other-fee"),totalCost,reportedNet,effectiveNet,pricePrecision:precision,rowGranularity:"execution",calculationMethod:"weighted-average",basisState:"source-valid",groupRef:group?.groupId??null,groupSignature:group?.financialSignature??null,sourceEvidence,originalSourceEvidence:null,originalGroupRef:null,originalGroupSignature:null,signature:""};
  financial.signature=tradeFinancialSignature(financial);
  const input:FinancialTradeInput={accountId:account.id,market:instrument.market,symbol:t.symbol,instrument,executions:t.executions,otherFeesMinor:financialNumber(financial.otherFees),reportedNetPnlMinor:financialNumber(reportedNet),sourcePrecision:precision,source:"import",grouping:{strategy:"flat-to-flat",version:1},financial};
  const built=buildFinancialTrade(input,account,new Date("2026-01-01T00:00:00Z"),group);if(!built.ok)refuse("financial-conflict","The financial snapshot cannot be constructed consistently.");
  return {...t,input};
 });
 const work=trades.map(t=>{const group=byTrade.get(t.tradeId);return {tradeId:t.tradeId,input:t.input,identities:t.identities,...(group?.memberTradeIds[0]===t.tradeId?{financialGroup:group}:{})};});
 return {trades,work,groups};
}
