import {currencyExponent} from "../money.ts";
import {parseDecimal,normalizeDecimal,decimalToString} from "../decimal.ts";
import type {FinancialExecution} from "../executions.ts";
import {digest,sameObservation,type SourceEventIdentity} from "./event-identity.ts";
import {validateFinancialGroups,financialGroupIdentity,financialAllocationDigest,type CanonicalFinancialGroup,type FinancialGroupMemberContext} from "./financial-groups.ts";
import type {MappingConfirmation} from "./provenance.ts";
import {reconstructFinancialSourceUnits} from "./financial-reconstruction.ts";
import {deriveFinancialTrade} from "../trade-derivation.ts";
import {reconstruct} from "./reconstruct.ts";
import {bridgeCanonicalExecutionsToLegacy} from "./legacy-bridge.ts";
import {resolveCompleteAuthoritativeObservation,type FinancialMetric} from "./financial-observations.ts";
import {financialNumber,knownFinancial,unavailableFinancial,observationMinor,FINANCIAL_METRICS,financialGroupSignature,financialGroupDescriptorDigest,type FinancialAmount,type FinancialEvidenceEnvelope,type FinancialGroupRecord} from "../financial-knowledge.ts";
import {buildFinancialTrade} from "../trades.ts";
import type {TradingAccount} from "../accounts.ts";
import {validateHistoricalFinancialEvidence} from "./financial-plan.ts";
import {computeTradingDay} from "../trading-day.ts";
import {ENRICHMENT_LIMITS as L,type EnrichmentAllocationRule,type EnrichmentUnitSummary} from "./enrichment-contract.ts";
import {projectEnrichmentMember,enrichedFinancial,decodeEnrichmentProof,type EnrichmentProof,type EnrichmentMember,type EnrichmentAfterMember,type EnrichmentFinancialBody,type EnrichmentAllocation} from "./enrichment-proof.ts";
/** A unit digest binds member IDs and canonical event occurrence evidence. The full
 * source stream is checked against claims, but is not a unit-local replay input. */
export function enrichmentUnitId(members:readonly string[],identities:readonly SourceEventIdentity[]):string {return digest(["vertsai.enrichment-unit",1,[...members].sort(),identities.map(id=>({family:id.family,event:id.event,occurrence:id.occurrence,multiplicity:id.multiplicity})).sort((a,b)=>digest(a).localeCompare(digest(b)))]);}
export function enrichmentIdentityEquivalent(before:readonly SourceEventIdentity[],after:readonly SourceEventIdentity[]):boolean {
 if(before.length!==after.length||before.length>L.identities)return false;const remaining=[...before];for(const identity of after){const indices=remaining.flatMap((held,index)=>sameObservation(held,identity)?[index]:[]);if(indices.length!==1)return false;remaining.splice(indices[0]!,1);}return remaining.length===0;
}
export function enrichmentSourceMetric(evidence:FinancialEvidenceEnvelope,key:FinancialMetric):FinancialAmount {
 const selected=[];let basis:string|null=null,partial=false,unresolved=false,missing=0;
 for(const event of evidence.events){const local=evidence.observations.filter(o=>o.scope.kind==="execution"&&o.scope.eventRef===event.eventRef&&o.metric===key),held=resolveCompleteAuthoritativeObservation({observations:local,scope:{kind:"execution",eventRef:event.eventRef},metric:key});if(!held.ok){missing++;partial ||= local.some(o=>o.completeness==="partial");unresolved ||= local.some(o=>o.amount.state==="unresolved"||o.amount.state==="malformed"||o.authority!=="authoritative");continue;}if(basis!==null&&basis!==held.observation.basis)throw new Error("financial-conflict");basis=held.observation.basis;selected.push(held.observation);}
 if(missing)return unavailableFinancial(partial||missing<evidence.events.length?"partial":unresolved?"unresolved":"not-provided",evidence.observations.filter(o=>o.metric===key).map(o=>o.observationRef));
 let sum=0;for(const observation of selected){const n=observationMinor(observation,evidence.accountCurrency);if(n===null)return unavailableFinancial("unresolved");sum+=n;if(!Number.isSafeInteger(sum))throw new Error("enrichment-resource-limit");}
 return knownFinancial(sum,selected[0]?.basis??"source-reported",selected.map(o=>o.observationRef));
}
/** Match retained row facts by canonical execution economics and occurrence, not source refs. */
export function enrichmentSourceFactsConflict(oldEvidence:FinancialEvidenceEnvelope,newEvidence:FinancialEvidenceEnvelope):boolean {
 const rows=(e:FinancialEvidenceEnvelope)=>{const seen=new Map<string,number>();return [...e.events].sort((a,b)=>BigInt(a.timestamp.epochNanoseconds)<BigInt(b.timestamp.epochNanoseconds)?-1:BigInt(a.timestamp.epochNanoseconds)>BigInt(b.timestamp.epochNanoseconds)?1:a.ordering.sequence-b.ordering.sequence).map(event=>{if(event.instrument.market!=="stocks")throw new Error("financial-conflict");const decimal=(v:string)=>decimalToString(normalizeDecimal(parseDecimal(v)!)),key=digest([event.instrument.market,event.instrument.symbol.toUpperCase(),new Date(event.timestamp.instant).toISOString(),event.action.side,decimal(event.quantity),decimal(event.price.value)]),occurrence=seen.get(key)??0;seen.set(key,occurrence+1);return {event,key:`${key}:${occurrence}`};});};
 const next=new Map(rows(newEvidence).map(row=>[row.key,row.event]));
 for(const row of rows(oldEvidence))for(const name of ["reported-gross-pnl","commission","execution-fee","other-fee","total-execution-cost","reported-net-pnl"] as const){
  const previous=resolveCompleteAuthoritativeObservation({observations:oldEvidence.observations,scope:{kind:"execution",eventRef:row.event.eventRef},metric:name});if(!previous.ok)continue;
  const event=next.get(row.key);if(!event)return true;const proposed=resolveCompleteAuthoritativeObservation({observations:newEvidence.observations,scope:{kind:"execution",eventRef:event.eventRef},metric:name});
  if(!proposed.ok||observationMinor(previous.observation,oldEvidence.accountCurrency)!==observationMinor(proposed.observation,newEvidence.accountCurrency))return true;
 }
 return false;
}
function identityProjection(projection:EnrichmentMember["projection"]):unknown {
 const {revision:_revision,financial:_financial,commissionMinor:_commission,otherFeesMinor:_other,feesTotalMinor:_fees,netPnlMinor:_net,reportedNetPnlMinor:_report,pnlSource:_source,pnlAdjustmentMinor:_adjustment,pnlBoundMinor:_bound,executions,...identity}=projection;void [_revision,_financial,_commission,_other,_fees,_net,_report,_source,_adjustment,_bound];return {...identity,executions:executions.map(({feeMinor:_fee,...execution})=>{void _fee;return execution;})};
}
export function compareEnrichmentMembers(before:readonly EnrichmentMember[],after:readonly EnrichmentAfterMember[],unitId:string,currency:string,oldGroup:FinancialGroupRecord|null,newGroup:FinancialGroupRecord|null,newEvidence?:FinancialEvidenceEnvelope):EnrichmentUnitSummary {
 const summary:EnrichmentUnitSummary={unitId,memberCount:before.length,classification:"eligible",reason:"financial-evidence-improved",oldKnownCount:0,newKnownCount:0,currency,changedMetrics:[]};
 if(before.length===0||before.length>L.members||after.length!==before.length)return {...summary,classification:"resource-limit",reason:"complete-unit-limit"};
 let improved=false;
 for(let index=0;index<before.length;index++){
  const old=before[index]!,next=after[index]!;if(old.tradeId!==next.tradeId||digest(identityProjection(old.projection))!==digest(identityProjection(next.projection as EnrichmentMember["projection"])))return {...summary,classification:"conflict",reason:"execution-economics-changed"};
  if(old.projection.executions.some((execution,index)=>execution.feeMinor!==null&&execution.feeMinor!==next.projection.executions[index]?.feeMinor))return {...summary,classification:"conflict",reason:"known-execution-fee-conflict"};
  if(old.legacyKnown&&(["grossPnlMinor","commissionMinor","otherFeesMinor","feesTotalMinor","netPnlMinor","reportedNetPnlMinor","pnlAdjustmentMinor","pnlBoundMinor"]as const).some(key=>old.projection[key]!==null&&old.projection[key]!==next.projection[key]))return {...summary,classification:"conflict",reason:"known-legacy-projection-conflict"};
  const knownLegacy={computedGross:old.projection.grossPnlMinor,commission:old.projection.commissionMinor,otherFees:old.projection.otherFeesMinor,totalCost:old.projection.feesTotalMinor,reportedNet:old.projection.reportedNetPnlMinor,effectiveNet:old.projection.netPnlMinor};
  for(const key of FINANCIAL_METRICS){const previous=old.projection.financial?.[key],current=next.projection.financial[key],oldValue=previous?financialNumber(previous):Object.hasOwn(knownLegacy,key)?knownLegacy[key as keyof typeof knownLegacy]:null,newValue=financialNumber(current);if(oldValue!==null)summary.oldKnownCount++;if(newValue!==null)summary.newKnownCount++;
   if(oldValue!==null&&(newValue===null||newValue!==oldValue))return {...summary,classification:"conflict",reason:"known-financial-value-conflict"};
   if(oldValue===null&&newValue!==null){improved=true;if(!summary.changedMetrics.includes(key))summary.changedMetrics.push(key);}
   if(old.legacyKnown&&newValue!==null&&current.state==="known"&&current.basis==="source-reported")improved=true;
  }
 }
 const priorEvidence=[...(oldGroup?[oldGroup.descriptor.evidence]:[]),...before.flatMap(member=>member.projection.financial?.version===2&&member.projection.financial.sourceEvidence?[member.projection.financial.sourceEvidence]:[])];
 if(newEvidence&&priorEvidence.some(evidence=>enrichmentSourceFactsConflict(evidence,newEvidence)))return {...summary,classification:"conflict",reason:"known-execution-fact-conflict"};
 const oldNet=oldGroup?financialNumber(oldGroup.descriptor.reportedNet):null;
 if(oldNet!==null){const newNet=newGroup?.state==="complete"?financialNumber(newGroup.descriptor.reportedNet):after.reduce<number|null>((sum,member)=>{const n=financialNumber(member.projection.financial.effectiveNet);return sum===null||n===null||!Number.isSafeInteger(sum+n)?null:sum+n;},0);if(newNet!==oldNet)return {...summary,classification:"conflict",reason:"combined-net-conflict"};}
 if(oldGroup){
  if(!newEvidence)return {...summary,classification:"conflict",reason:"new-group-evidence-required"};
  for(const [key,metricName]of [["reportedGross","reported-gross-pnl"],["commission","commission"],["executionFees","execution-fee"],["otherFees","other-fee"],["totalCost","total-execution-cost"],["reportedNet","reported-net-pnl"]] as const){const previous=financialNumber(enrichmentSourceMetric(oldGroup.descriptor.evidence,metricName)),next=financialNumber(enrichmentSourceMetric(newEvidence,metricName));if(previous!==null&&(next===null||next!==previous))return {...summary,classification:"conflict",reason:"known-group-value-conflict"};if(previous===null&&next!==null){improved=true;if(!summary.changedMetrics.includes(key))summary.changedMetrics.push(key);}}
 }
 return improved?summary:{...summary,classification:"no-change",reason:"no-new-complete-financial-evidence"};
}
/** Already known legacy projections are historical facts, not newly inferred source components.
 * Retain them only when the independently replayed richer source leaves that metric unavailable. */
function retainLegacyKnowledge(member:EnrichmentMember,financial:EnrichmentFinancialBody):void{
 if(!member.legacyKnown)return;
 const old=member.projection;
 for(const [key,value]of [["commission",old.commissionMinor],["otherFees",old.otherFeesMinor],["totalCost",old.feesTotalMinor],["reportedNet",old.reportedNetPnlMinor],["effectiveNet",old.netPnlMinor]]as const)if(value!==null&&financial[key].state==="unavailable")financial[key]=knownFinancial(value,"calculated");
}
function preserveExecutionEconomics(candidate:readonly FinancialExecution[],original:readonly FinancialExecution[]):FinancialExecution[]{
 const normalize=(value:string)=>{const parsed=parseDecimal(value);if(!parsed)throw new Error("execution-decimal");return decimalToString(normalizeDecimal(parsed));};
 if(candidate.length!==original.length)throw new Error("execution-membership");
 return candidate.map((execution,index)=>{const old=original[index]!;if(execution.side!==old.side||normalize(execution.quantity)!==normalize(old.quantity)||normalize(execution.price)!==normalize(old.price)||execution.at!==old.at||execution.externalId!==old.externalId)throw new Error("execution-economics");return {...structuredClone(old),feeMinor:execution.feeMinor};});
}
/** Project the separately persisted enrichment acknowledgment into the canonical validator's
 * user-confirmed authority model. This is not a source observation or live mapping confirmation. */
function validCanonicalAllocations(evidence:FinancialEvidenceEnvelope,after:readonly EnrichmentAfterMember[],allocations:readonly EnrichmentAllocation[]):boolean {
 const context=evidence.interpretation.accountContext,policy={timezone:context.timezone,dayBoundaryMinutes:context.dayBoundaryMinutes};
 for(const event of evidence.events){
  const net=resolveCompleteAuthoritativeObservation({observations:evidence.observations,scope:{kind:"execution",eventRef:event.eventRef},metric:"reported-net-pnl"}),cost=resolveCompleteAuthoritativeObservation({observations:evidence.observations,scope:{kind:"execution",eventRef:event.eventRef},metric:"total-execution-cost"});if(!net.ok||!cost.ok)return false;
  const groupRef=`allocation:${digest(event.eventRef)}`,selected=new Set([net.observation.observationRef,cost.observation.observationRef]);for(const ref of selected){const observation=evidence.observations.find(value=>value.observationRef===ref);if(!observation)return false;for(const child of observation.includesObservationRefs)selected.add(child);}
  const observations=evidence.observations.filter(value=>selected.has(value.observationRef)).map(value=>({...value,scope:{kind:"financial-group" as const,groupRef}}));
  const pieces=after.flatMap(member=>member.projection.executions.filter(execution=>execution.sequence===event.ordering.sequence).map(execution=>({member,execution})));if(!pieces.length)return false;
  const day=computeTradingDay(event.timestamp.instant,context.timezone,context.dayBoundaryMinutes),tradeMembers:FinancialGroupMemberContext[]=pieces.map(({member})=>({kind:"reconstructed-trade",ref:`allocation:${digest([member.tradeId,event.eventRef])}`,accountScope:context.accountId,timestamp:event.timestamp,tradingDay:day}));
  const members:FinancialGroupMemberContext[]=[{kind:"execution",ref:event.eventRef,accountScope:context.accountId,timestamp:event.timestamp,tradingDay:day},...tradeMembers];
  const group:CanonicalFinancialGroup={version:1,groupRef,identityDigest:"",accountScope:context.accountId,relationship:"reconstruction-sequence",memberEventRefs:[event.eventRef],memberTradeRefs:tradeMembers.map(member=>member.ref),observationRefs:observations.map(value=>value.observationRef),membership:"complete",temporalExtent:{firstInstant:event.timestamp.instant,lastInstant:event.timestamp.instant},tradingDays:[day],accountingDay:{state:"known",value:day},attribution:{state:"allocated",authority:{basis:"user-confirmed",confirmationRef:"enrichment-allocation",provenanceRefs:[...new Set([net.observation,cost.observation].flatMap(value=>value.provenanceRefs))]},allocations:pieces.flatMap(({member,execution},index)=>{const held=allocations.filter(value=>value.observationRef===net.observation.observationRef&&value.tradeId===member.tradeId);if(held.length!==1||held[0]!.tradingDay!==day||held[0]!.feeMinor!==execution.feeMinor)throw new Error("allocation-binding");return [{observationRef:net.observation.observationRef,target:{kind:"reconstructed-trade" as const,tradeRef:tradeMembers[index]!.ref},tradingDay:day,amount:decimalToString({units:BigInt(held[0]!.amountMinor),scale:currencyExponent(context.currency)})},{observationRef:cost.observation.observationRef,target:{kind:"reconstructed-trade" as const,tradeRef:tradeMembers[index]!.ref},tradingDay:day,amount:decimalToString({units:BigInt(execution.feeMinor!),scale:currencyExponent(context.currency)})}];})}};
  group.identityDigest=financialGroupIdentity(group);const allocationContext={members,executionEvents:[event],validatedTradeMembers:new Map(tradeMembers.map(value=>[value.ref,value])),tradingDayPolicy:policy},allocationDigest=financialAllocationDigest(group,observations,allocationContext);if(!allocationDigest)return false;
  const binding={schemaFingerprint:evidence.structuralSchemaFingerprint,mappingDigest:evidence.mappingDigest,mappingRevision:evidence.interpretation.mappingRevision},confirmation:MappingConfirmation={version:1,...binding,confirmationRef:"enrichment-allocation",kind:"financial-allocation",target:groupRef,context:null,acceptedValue:allocationDigest,confirmedAt:event.timestamp.instant};
  if(validateFinancialGroups({groups:[group],observations,...allocationContext,accountScope:context.accountId,provenanceRefs:new Set(evidence.provenance.map(value=>value.provenanceRef)),confirmations:new Map([[confirmation.confirmationRef,confirmation]]),confirmationContext:binding}).length)return false;
 }
 return true;
}
export interface EnrichmentReconstruction {after:EnrichmentAfterMember[];newGroup:FinancialGroupRecord|null;allocations:EnrichmentAllocation[]}
/** Replays the accepted split/fee algorithm; a rule choice is only a proposal until separately acknowledged. */
export function reconstructEnrichmentUnit(before:readonly EnrichmentMember[],evidence:FinancialEvidenceEnvelope,oldGroup:FinancialGroupRecord|null,rule:EnrichmentAllocationRule|null):EnrichmentReconstruction|null {
 try{
 if(!validateHistoricalFinancialEvidence(evidence)||before.length===0||before.length>L.members)return null;
 const context=evidence.interpretation.accountContext,account:TradingAccount={...context,id:context.accountId,name:"Historical proof context",broker:null,startingBalanceMinor:null,propFirm:null,accountSizeMinor:null,phase:context.category==="prop"?"evaluation_active":null,rules:null,externalIds:[],lineageId:context.accountId,sourceAccountId:null,createdAt:"2026-01-01T00:00:00.000Z",updatedAt:"2026-01-01T00:00:00.000Z",markets:[...context.markets]};
 if(oldGroup&&oldGroup.state!=="complete")return null;
 if(oldGroup&&rule===null){
  const descriptor={...structuredClone(oldGroup.descriptor),reportedNet:enrichmentSourceMetric(evidence,"reported-net-pnl"),evidence:structuredClone(evidence),financialSignature:"",descriptorDigest:""};descriptor.financialSignature=financialGroupSignature(descriptor);descriptor.descriptorDigest=financialGroupDescriptorDigest(descriptor);
  const newGroup:FinancialGroupRecord={...structuredClone(oldGroup),descriptor,revision:oldGroup.revision+1,activeNetMinor:financialNumber(descriptor.reportedNet),activeMemberCount:financialNumber(descriptor.reportedNet)===null?0:before.length};
  const after:EnrichmentAfterMember[]=before.map(member=>{const old=member.projection.financial;if(!old)throw new Error("group without financial body");const {signature:_signature,...held}=old;void _signature;const financial:EnrichmentFinancialBody={...held,version:3,sourceEvidence:null,originalSourceEvidence:null,groupSignature:descriptor.financialSignature};if("enrichment" in financial)Reflect.deleteProperty(financial,"enrichment");return {tradeId:member.tradeId,revision:member.revision+1,legacyKnown:false,projection:{...structuredClone(member.projection),revision:member.revision+1,financial}};});
  return {after,newGroup,allocations:[]};
 }
 const bridge=bridgeCanonicalExecutionsToLegacy({events:evidence.events,observations:evidence.observations,financialGroups:[],context:{accountCurrency:evidence.accountCurrency}});
 if(!bridge.ok){
  if(oldGroup||rule!==null||before.length!==1||bridge.issues.some(issue=>issue.code!=="legacy-fee-unavailable"))return null;
  const member=before[0]!,held=member.projection;
  if(evidence.events.length!==held.executions.length)return null;
  const ordered=[...evidence.events].sort((a,b)=>BigInt(a.timestamp.epochNanoseconds)<BigInt(b.timestamp.epochNanoseconds)?-1:BigInt(a.timestamp.epochNanoseconds)>BigInt(b.timestamp.epochNanoseconds)?1:a.ordering.sequence-b.ordering.sequence);
  const executions=preserveExecutionEconomics(ordered.map((event,index)=>({...held.executions[index]!,side:event.action.side,quantity:event.quantity,price:event.price.value,at:new Date(event.timestamp.instant).toISOString(),feeMinor:financialNumber(enrichmentSourceMetric({...evidence,events:[event]},"total-execution-cost"))})),held.executions);
  const derived=deriveFinancialTrade(executions,{market:"stocks",instrument:held.instrument,currency:context.currency});if(!derived.ok)return null;
  const totalCost=enrichmentSourceMetric(evidence,"total-execution-cost"),reportedNet=enrichmentSourceMetric(evidence,"reported-net-pnl");
  const financial:EnrichmentFinancialBody={version:3,currency:context.currency,computedGross:knownFinancial(derived.trade.grossPnlMinor,"calculated"),reportedGross:enrichmentSourceMetric(evidence,"reported-gross-pnl"),commission:enrichmentSourceMetric(evidence,"commission"),executionFees:enrichmentSourceMetric(evidence,"execution-fee"),otherFees:enrichmentSourceMetric(evidence,"other-fee"),totalCost,reportedNet,effectiveNet:reportedNet.state==="known"?structuredClone(reportedNet):unavailableFinancial(reportedNet.reason,reportedNet.observationRefs),pricePrecision:evidence.sourcePrecision,rowGranularity:"execution",calculationMethod:"weighted-average",basisState:"source-valid",groupRef:null,groupSignature:null,sourceEvidence:null,originalSourceEvidence:null,originalGroupRef:held.financial?.originalGroupRef??null,originalGroupSignature:held.financial?.originalGroupSignature??null};
  retainLegacyKnowledge(member,financial);
  const built=buildFinancialTrade({accountId:context.accountId,market:"stocks",symbol:held.symbol,instrument:held.instrument,executions,otherFeesMinor:financialNumber(financial.otherFees),reportedNetPnlMinor:financialNumber(reportedNet),sourcePrecision:evidence.sourcePrecision,source:"import",importId:held.importId,grouping:held.grouping,financial:enrichedFinancial(financial,"enrich-"+"0".repeat(64),"0".repeat(64),member.tradeId)},account);
  if(!built.ok)return null;
  const projected=projectEnrichmentMember({...built.trade,id:member.tradeId,setup:null});
  return {after:[{tradeId:member.tradeId,revision:member.revision+1,legacyKnown:false,projection:{...projected.projection,revision:member.revision+1,financial}}],newGroup:null,allocations:[]};
 }
 if(rule!==null&&(!oldGroup||evidence.events.some(event=>resolveCompleteAuthoritativeObservation({observations:evidence.observations,scope:{kind:"execution",eventRef:event.eventRef},metric:"reported-net-pnl"}).ok===false)))return null;
 const rebuilt=reconstruct(bridge.executions,context.accountId,"stocks",rule?{reportedPnlSplit:rule}:{});if(rebuilt.failures.length||rebuilt.trades.length!==before.length)return null;
 const allocations:EnrichmentAllocation[]=[];
 const after:EnrichmentAfterMember[]=before.map(member=>{
  const candidate=rebuilt.trades.find(trade=>trade.tradeId===member.tradeId);if(!candidate)throw new Error("membership");
  if(candidate.executions.length!==member.projection.executions.length)throw new Error("membership");
  const executions=preserveExecutionEconomics(candidate.executions,member.projection.executions);
  const derived=deriveFinancialTrade(executions,{market:"stocks",instrument:member.projection.instrument,currency:context.currency});if(!derived.ok)throw new Error("derive");
  const events=evidence.events.filter(event=>candidate.executions.some(execution=>execution.sequence===event.ordering.sequence)),subset={...evidence,events};
  const componentMetric=(key:FinancialMetric):FinancialAmount=>{const shared=events.some(event=>rebuilt.trades.filter(trade=>trade.executions.some(execution=>execution.sequence===event.ordering.sequence)).length>1);return shared?unavailableFinancial("group-only",evidence.observations.filter(observation=>observation.metric===key&&observation.scope.kind==="execution"&&events.some(event=>event.eventRef===(observation.scope.kind==="execution"?observation.scope.eventRef:null))).map(observation=>observation.observationRef)):enrichmentSourceMetric(subset,key);};
  const total=executions.reduce((sum,execution)=>sum+execution.feeMinor!,0),report=candidate.reportedNetPnlMinor;
  const costRefs=events.flatMap(event=>evidence.observations.filter(o=>o.scope.kind==="execution"&&o.scope.eventRef===event.eventRef&&o.metric==="total-execution-cost").map(o=>o.observationRef)),netRefs=events.flatMap(event=>evidence.observations.filter(o=>o.scope.kind==="execution"&&o.scope.eventRef===event.eventRef&&o.metric==="reported-net-pnl").map(o=>o.observationRef));
  const reportedNet=report===null?unavailableFinancial("not-provided",netRefs):knownFinancial(report,rule?"user-confirmed":"source-reported",netRefs);
  const financial:EnrichmentFinancialBody={version:3,currency:context.currency,computedGross:knownFinancial(derived.trade.grossPnlMinor,"calculated"),reportedGross:componentMetric("reported-gross-pnl"),commission:componentMetric("commission"),executionFees:componentMetric("execution-fee"),otherFees:componentMetric("other-fee"),totalCost:knownFinancial(total,"source-reported",costRefs),reportedNet,effectiveNet:knownFinancial(report??derived.trade.grossPnlMinor-total,report===null?"calculated":rule?"user-confirmed":"source-reported",report===null?costRefs:netRefs),pricePrecision:evidence.sourcePrecision,rowGranularity:"execution",calculationMethod:"weighted-average",basisState:"source-valid",groupRef:null,groupSignature:null,sourceEvidence:null,originalSourceEvidence:null,originalGroupRef:member.projection.financial?.originalGroupRef??member.projection.financial?.groupRef??null,originalGroupSignature:member.projection.financial?.originalGroupSignature??member.projection.financial?.groupSignature??null};
  retainLegacyKnowledge(member,financial);
  const fake=enrichedFinancial(financial,"enrich-"+"0".repeat(64),"0".repeat(64),member.tradeId),built=buildFinancialTrade({accountId:context.accountId,market:"stocks",symbol:member.projection.symbol,instrument:member.projection.instrument,executions,otherFeesMinor:financialNumber(financial.otherFees),reportedNetPnlMinor:report,sourcePrecision:evidence.sourcePrecision,source:"import",importId:member.projection.importId,grouping:member.projection.grouping,financial:fake},account);if(!built.ok)throw new Error("reconciliation");
  for(const event of events){const observation=evidence.observations.find(o=>o.scope.kind==="execution"&&o.scope.eventRef===event.eventRef&&o.metric==="reported-net-pnl");if(!observation)continue;const pieces=rebuilt.trades.flatMap(trade=>trade.executions.filter(execution=>execution.sequence===event.ordering.sequence).map(execution=>({trade,execution}))),held=pieces.find(piece=>piece.trade.tradeId===member.tradeId)!;const raw=observationMinor(observation,context.currency);if(raw===null)throw new Error("report");const opening=pieces.slice(1).reduce((sum,piece)=>sum+piece.execution.feeMinor,0);allocations.push({observationRef:observation.observationRef,tradeId:member.tradeId,amountMinor:pieces[0]!.trade.tradeId===member.tradeId?raw+opening:-held.execution.feeMinor,feeMinor:held.execution.feeMinor,tradingDay:computeTradingDay(event.timestamp.instant,context.timezone,context.dayBoundaryMinutes)});}
  const projected=projectEnrichmentMember({...built.trade,id:member.tradeId,setup:null});return {tradeId:member.tradeId,revision:member.revision+1,legacyKnown:false,projection:{...projected.projection,revision:member.revision+1,financial}};
 });
 if(rule!==null&&!validCanonicalAllocations(evidence,after,allocations))return null;
 const newGroup=oldGroup?{...structuredClone(oldGroup),state:"invalidated" as const,invalidationReason:"enriched-to-individual",activeNetMinor:null,activeMemberCount:0,revision:oldGroup.revision+1}:null;
 return {after,newGroup,allocations};
 }catch{return null;}
}
export function replayEnrichmentProof(input:unknown):input is EnrichmentProof {
 const proof=decodeEnrichmentProof(input);if(!proof)return false;
 try{const units=reconstructFinancialSourceUnits(proof.sourceEvidence.events,proof.sourceEvidence.observations,{id:proof.accountId,currency:proof.accountContext.currency});const ids=units.map(unit=>unit.tradeId).sort(),identities=[...new Map(units.flatMap(unit=>unit.identities).map(identity=>[`${identity.family}:${identity.event}:${identity.occurrence}`,identity])).values()];if(digest(ids)!==digest(proof.before.map(member=>member.tradeId))||enrichmentUnitId(ids,identities)!==proof.unitId)return false;}catch{return false;}
 const rebuilt=reconstructEnrichmentUnit(proof.before,proof.sourceEvidence,proof.oldGroup,proof.allocationAuthority?.rule??null);if(!rebuilt)return false;
 if(digest(rebuilt.after)!==digest(proof.after)||digest(rebuilt.allocations)!==digest(proof.allocations)||digest(rebuilt.newGroup)!==digest(proof.newGroup))return false;
 return compareEnrichmentMembers(proof.before,proof.after,proof.unitId,proof.accountContext.currency,proof.oldGroup,proof.newGroup,proof.sourceEvidence).classification==="eligible";
}
