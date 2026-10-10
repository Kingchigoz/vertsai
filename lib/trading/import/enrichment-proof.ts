import {isExactInstant} from "../executions.ts";
import {parseDecimal} from "../decimal.ts";
import {isInstrument} from "../instruments.ts";
import {isCurrency} from "../money.ts";
import {digest} from "./event-identity.ts";
import {inspectBoundedJson,isPlainRecord,hasOnlyKeys} from "./contract-runtime.ts";
import {decodeImportAccountContext,importAccountContextDigest,type ImportAccountContext} from "./workflow-contract.ts";
import {validateHistoricalFinancialEvidence,validateHistoricalFinancialGroup,validateSourceFinancialMetrics} from "./financial-plan.ts";
import {FINANCIAL_METRICS,isFinancialAmount,isTradeFinancialKnowledge,isEnrichedFinancialKnowledge,isFinancialGroupRecord,tradeFinancialSignature,type TradeFinancialKnowledge,type EnrichedFinancialKnowledge,type FinancialEvidenceEnvelope,type FinancialGroupRecord} from "../financial-knowledge.ts";
import type {Trade} from "../trades.ts";
import {ENRICHMENT_LIMITS as L,ENRICHMENT_DIGEST as HEX,ENRICHMENT_RECEIPT as RECEIPT,enrichmentId,enrichmentExact,enrichmentBytes,type ApplyEnrichmentUnitRequest,type EnrichmentAllocationAcknowledgment} from "./enrichment-contract.ts";

export const ENRICHMENT_PROJECTION_KEYS=["id","revision","accountId","capitalKind","currency","market","source","importId","symbol","instrument","direction","status","quantity","quantityUnit","remainingQuantity","avgEntry","avgExit","openedAt","closedAt","tradingDay","openTradingDay","grossPnlMinor","commissionMinor","otherFeesMinor","feesTotalMinor","netPnlMinor","reportedNetPnlMinor","pnlSource","pnlAdjustmentMinor","pnlBoundMinor","pnlMethod","executions","grouping","financial"] as const;
export type MemberEconomicProjection=Omit<Pick<Trade,typeof ENRICHMENT_PROJECTION_KEYS[number]>,"financial">&{financial:TradeFinancialKnowledge|null};
export interface EnrichmentMember {tradeId:string;revision:number;legacyKnown:boolean;projection:MemberEconomicProjection}
export type EnrichmentFinancialBody=Omit<EnrichedFinancialKnowledge,"enrichment"|"signature">;
export type EnrichmentAfterProjection=Omit<MemberEconomicProjection,"financial">&{financial:EnrichmentFinancialBody};
export interface EnrichmentAfterMember {tradeId:string;revision:number;legacyKnown:false;projection:EnrichmentAfterProjection}
export interface EnrichmentSourceBinding {artifactDigest:string;retainedSourceDigest:string;structuralSchemaFingerprint:string;mappingDigest:string;confirmationDigest:string;workflowContextDigest:string;draftRevision:number}
export interface EnrichmentAllocation {observationRef:string;tradeId:string;amountMinor:number;feeMinor:number;tradingDay:string}
export interface EnrichmentProof {
 version:1;ownerUid:string;accountId:string;accountContext:ImportAccountContext;accountContextDigest:string;sessionId:string;sourceBinding:EnrichmentSourceBinding;unitId:string;
 oldGroup:FinancialGroupRecord|null;newGroup:FinancialGroupRecord|null;previousReceipts:{receiptId:string;proofDigest:string}[];
 before:EnrichmentMember[];sourceEvidence:FinancialEvidenceEnvelope;allocationAuthority:EnrichmentAllocationAcknowledgment|null;allocations:EnrichmentAllocation[];after:EnrichmentAfterMember[];
}
export interface EnrichmentReceipt {version:1;receiptId:string;ownerUid:string;accountId:string;sessionId:string;unitId:string;previewDigest:string;approvalDigest:string;proofDigest:string;shardDigests:string[];shardCount:number;memberTradeIds:string[];appliedAt:string}
export interface EnrichmentProofShard {version:1;receiptId:string;index:number;total:number;proofDigest:string;chunk:string;chunkDigest:string}
export function canonicalEnrichmentJson(value:unknown):string {return JSON.stringify(value,(_key,held)=>isPlainRecord(held)?Object.fromEntries(Object.keys(held).sort().map(key=>[key,held[key]])):held);}
export function enrichmentProofDigest(proof:EnrichmentProof):string{return digest(["vertsai.enrichment-proof",1,proof]);}
export function enrichmentReceiptId(uid:string,accountId:string,sessionId:string,unitId:string,previewDigest:string):string{return `enrich-${digest(["vertsai.enrichment-receipt",1,uid,accountId,sessionId,unitId,previewDigest])}`;}
export function enrichmentApprovalDigest(request:ApplyEnrichmentUnitRequest,receiptId:string):string{return digest(["vertsai.enrichment-approval",1,request,receiptId]);}
export function enrichmentChunkDigest(index:number,chunk:string):string{return digest(["vertsai.enrichment-proof-chunk",1,index,chunk]);}
export function projectEnrichmentMember(trade:Trade):EnrichmentMember {
 const projection={...Object.fromEntries(ENRICHMENT_PROJECTION_KEYS.filter(key=>Object.hasOwn(trade,key)).map(key=>[key,structuredClone(trade[key])])),financial:trade.financial?structuredClone(trade.financial):null} as MemberEconomicProjection;
 return {tradeId:trade.id,revision:trade.revision,legacyKnown:trade.financial===undefined,projection};
}
export function enrichmentEconomicDigest(trade:Trade):string{return digest(projectEnrichmentMember(trade).projection);}
export function enrichedFinancial(body:EnrichmentFinancialBody,receiptId:string,proofDigest:string,memberTradeId:string):EnrichedFinancialKnowledge {
 const financial:EnrichedFinancialKnowledge={...structuredClone(body),enrichment:{version:1,receiptId,proofDigest,memberTradeId},signature:""};financial.signature=tradeFinancialSignature(financial);return financial;
}
function financialBody(value:unknown):value is EnrichmentFinancialBody {
 if(!enrichmentExact(value,["version","currency",...FINANCIAL_METRICS,"pricePrecision","rowGranularity","calculationMethod","basisState","groupRef","groupSignature","sourceEvidence","originalSourceEvidence","originalGroupRef","originalGroupSignature"])||value.version!==3||value.sourceEvidence!==null||value.originalSourceEvidence!==null||value.basisState!=="source-valid")return false;
 const body=value as unknown as EnrichmentFinancialBody;
 return isEnrichedFinancialKnowledge(enrichedFinancial(body,"enrich-"+"0".repeat(64),"0".repeat(64),"import-"+"0".repeat(40)))&&FINANCIAL_METRICS.every(key=>isFinancialAmount(body[key]));
}
function sourceBinding(value:unknown):value is EnrichmentSourceBinding {
 return enrichmentExact(value,["artifactDigest","retainedSourceDigest","structuralSchemaFingerprint","mappingDigest","confirmationDigest","workflowContextDigest","draftRevision"])&&[value.artifactDigest,value.retainedSourceDigest,value.structuralSchemaFingerprint,value.mappingDigest,value.confirmationDigest,value.workflowContextDigest].every(v=>typeof v==="string"&&HEX.test(v))&&Number.isSafeInteger(value.draftRevision)&&Number(value.draftRevision)>0;
}
function projection(value:unknown,id:string,revision:number,after:boolean):boolean {
 if(!isPlainRecord(value)||!hasOnlyKeys(value,ENRICHMENT_PROJECTION_KEYS)||ENRICHMENT_PROJECTION_KEYS.some(key=>!Object.hasOwn(value,key))||value.id!==id||value.revision!==revision||!enrichmentId(value.accountId)||value.market!=="stocks"||value.source!=="import"||typeof value.currency!=="string"||!Array.isArray(value.executions)||value.executions.length===0||value.executions.length>100)return false;
 if(!isCurrency(value.currency)||!["cash","funded","evaluation"].includes(String(value.capitalKind))||typeof value.symbol!=="string"||!value.symbol.length||value.symbol.length>64||!isInstrument(value.instrument)||value.instrument.market!=="stocks"||value.instrument.settlementCurrency!==value.currency||!["long","short"].includes(String(value.direction))||!["open","closed"].includes(String(value.status))||value.quantityUnit!=="shares"||!["weighted-average"].includes(String(value.pnlMethod))||!["derived","reported","reported-independent","unavailable"].includes(String(value.pnlSource))||value.importId!==null&&!enrichmentId(value.importId)||!enrichmentExact(value.grouping,["strategy","version"])||value.grouping.version!==1||value.grouping.strategy!=="flat-to-flat")return false;
 for(const key of ["quantity","remainingQuantity","avgEntry","avgExit"]){const held=value[key];if(key==="avgExit"&&held===null)continue;if(typeof held!=="string"||held.length>128||!parseDecimal(held)||parseDecimal(held)!.units<0n)return false;}
 if(!isExactInstant(value.openedAt)||value.closedAt!==null&&!isExactInstant(value.closedAt))return false;
 for(const key of ["tradingDay","openTradingDay"]){const held=value[key];if(typeof held!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(held)||!isExactInstant(held+"T00:00:00Z"))return false;}
 const sequences=new Set<number>();for(const execution of value.executions){if(!enrichmentExact(execution,["sequence","side","quantity","price","at","feeMinor","externalId","fingerprint"])||!Number.isSafeInteger(execution.sequence)||Number(execution.sequence)<0||sequences.has(Number(execution.sequence))||!["buy","sell"].includes(String(execution.side))||!isExactInstant(execution.at)||execution.feeMinor!==null&&(!Number.isSafeInteger(execution.feeMinor)||Number(execution.feeMinor)<0)||execution.externalId!==null||execution.fingerprint!==null&&(typeof execution.fingerprint!=="string"||execution.fingerprint.length>1024||/[\p{Cc}]/u.test(execution.fingerprint)))return false;sequences.add(Number(execution.sequence));for(const key of ["quantity","price"]){const held=execution[key];if(typeof held!=="string"||held.length>128||!parseDecimal(held)||parseDecimal(held)!.units<=0n)return false;}}
 for(const key of ["grossPnlMinor","commissionMinor","otherFeesMinor","feesTotalMinor","netPnlMinor","reportedNetPnlMinor","pnlAdjustmentMinor","pnlBoundMinor"])if(value[key]!==null&&!Number.isSafeInteger(value[key]))return false;
 if(after)return financialBody(value.financial);
 if(value.financial!==null&&!isTradeFinancialKnowledge(value.financial))return false;
 return true;
}
/** Structural closure is checked before semantic replay and before any stored authority is exposed. */
export function decodeEnrichmentProof(input:unknown):EnrichmentProof|null {
 try {
  if(inspectBoundedJson(input)||!enrichmentExact(input,["version","ownerUid","accountId","accountContext","accountContextDigest","sessionId","sourceBinding","unitId","oldGroup","newGroup","previousReceipts","before","sourceEvidence","allocationAuthority","allocations","after"])||input.version!==1||!enrichmentId(input.ownerUid)||!enrichmentId(input.accountId)||!enrichmentId(input.sessionId)||typeof input.unitId!=="string"||!HEX.test(input.unitId)||!sourceBinding(input.sourceBinding)||enrichmentBytes(input)>L.proofBytes)return null;
  const context=decodeImportAccountContext(input.accountContext),contextDigest=importAccountContextDigest(input.accountContext);
  if(!context.ok||!contextDigest.ok||context.value.accountId!==input.accountId||contextDigest.value!==input.accountContextDigest||!validateHistoricalFinancialEvidence(input.sourceEvidence)||input.sourceEvidence.accountCurrency!==context.value.currency||digest(input.sourceEvidence.interpretation.accountContext)!==digest(context.value))return null;
  const e=input.sourceEvidence,b=input.sourceBinding;if(e.artifactDigest!==b.artifactDigest||e.structuralSchemaFingerprint!==b.structuralSchemaFingerprint||e.mappingDigest!==b.mappingDigest||e.confirmationDigest!==b.confirmationDigest||e.workflowContextDigest!==b.workflowContextDigest||e.events.length>L.identities)return null;
  for(const group of [input.oldGroup,input.newGroup])if(group!==null&&(!isFinancialGroupRecord(group)||!validateHistoricalFinancialGroup(group.descriptor)||group.accountId!==input.accountId))return null;
  if(!Array.isArray(input.previousReceipts)||input.previousReceipts.length>L.ancestry||input.previousReceipts.some(value=>!enrichmentExact(value,["receiptId","proofDigest"])||typeof value.receiptId!=="string"||!RECEIPT.test(value.receiptId)||typeof value.proofDigest!=="string"||!HEX.test(value.proofDigest))||new Set(input.previousReceipts.map(value=>value.receiptId)).size!==input.previousReceipts.length||input.previousReceipts.map(v=>v.receiptId).join()!==[...input.previousReceipts].map(v=>v.receiptId).sort().join())return null;
  if(!Array.isArray(input.before)||!Array.isArray(input.after)||input.before.length===0||input.before.length>L.members||input.after.length!==input.before.length)return null;
  const ids:string[]=[];
  for(let index=0;index<input.before.length;index++){
   const before=input.before[index],after=input.after[index];
   if(!enrichmentExact(before,["tradeId","revision","legacyKnown","projection"])||!enrichmentExact(after,["tradeId","revision","legacyKnown","projection"])||typeof before.tradeId!=="string"||!/^import-[a-f0-9]{40}$/.test(before.tradeId)||!Number.isSafeInteger(before.revision)||Number(before.revision)<1||after.tradeId!==before.tradeId||after.revision!==Number(before.revision)+1||after.legacyKnown!==false||typeof before.legacyKnown!=="boolean"||!projection(before.projection,before.tradeId,Number(before.revision),false)||!projection(after.projection,before.tradeId,Number(after.revision),true))return null;
   const old=before.projection as unknown as MemberEconomicProjection;
   if(before.legacyKnown!==(old.financial===null)||old.accountId!==input.accountId||old.currency!==context.value.currency||old.financial&&old.financial.basisState!=="source-valid"||old.financial?.version===2&&(!validateSourceFinancialMetrics(old.financial)||old.financial.sourceEvidence!==null&&(!validateHistoricalFinancialEvidence(old.financial.sourceEvidence)||digest(old.financial.sourceEvidence.interpretation.accountContext)!==digest(context.value))))return null;
   ids.push(before.tradeId);
  }
  if(new Set(ids).size!==ids.length||ids.join()!==[...ids].sort().join())return null;
  if(input.allocationAuthority!==null&&(!enrichmentExact(input.allocationAuthority,["version","rule","unitDigest","sourceDigest","confirmed"])||input.allocationAuthority.version!==1||input.allocationAuthority.rule!=="realised-net-of-row-fee"||input.allocationAuthority.unitDigest!==input.unitId||input.allocationAuthority.sourceDigest!==b.artifactDigest||input.allocationAuthority.confirmed!==true))return null;
  if(!Array.isArray(input.allocations)||input.allocations.length>512||input.allocations.some(value=>!enrichmentExact(value,["observationRef","tradeId","amountMinor","feeMinor","tradingDay"])||typeof value.observationRef!=="string"||!/^obs:[a-f0-9]{48}$/.test(value.observationRef)||!ids.includes(String(value.tradeId))||!Number.isSafeInteger(value.amountMinor)||!Number.isSafeInteger(value.feeMinor)||Number(value.feeMinor)<0||typeof value.tradingDay!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value.tradingDay)))return null;
  let nodes=0;const stack:unknown[]=[input];while(stack.length){const value=stack.pop();if(value!==null&&typeof value==="object"){const children=Object.values(value);nodes+=children.length;if(nodes>L.proofNodes)return null;stack.push(...children);}}
  return structuredClone(input) as unknown as EnrichmentProof;
 }catch{return null;}
}
export function shardEnrichmentProof(proof:EnrichmentProof,receiptId:string):EnrichmentProofShard[]|null {
 if(!decodeEnrichmentProof(proof)||!RECEIPT.test(receiptId))return null;
 const serialized=canonicalEnrichmentJson(proof),proofDigest=enrichmentProofDigest(proof),chunks:string[]=[];let chunk="",bytes=0;
 // Reserve wrapper bytes rather than counting just chunk payload. JSON escaping is checked below.
 for(const point of serialized){const size=enrichmentBytes(point)-2;if(bytes+size>570_000){chunks.push(chunk);chunk="";bytes=0;}chunk+=point;bytes+=size;}
 if(chunk)chunks.push(chunk);if(chunks.length>L.shards)return null;
 const shards=chunks.map((chunk,index)=>({version:1 as const,receiptId,index,total:chunks.length,proofDigest,chunk,chunkDigest:enrichmentChunkDigest(index,chunk)}));
 return shards.every(shard=>enrichmentBytes(shard)<=L.shardBytes)?shards:null;
}
export function decodeEnrichmentReceipt(input:unknown):EnrichmentReceipt|null {
 try{
  if(inspectBoundedJson(input)||!enrichmentExact(input,["version","receiptId","ownerUid","accountId","sessionId","unitId","previewDigest","approvalDigest","proofDigest","shardDigests","shardCount","memberTradeIds","appliedAt"])||input.version!==1||typeof input.receiptId!=="string"||!RECEIPT.test(input.receiptId)||!enrichmentId(input.ownerUid)||!enrichmentId(input.accountId)||!enrichmentId(input.sessionId)||![input.unitId,input.previewDigest,input.approvalDigest,input.proofDigest].every(value=>typeof value==="string"&&HEX.test(value))||!Array.isArray(input.shardDigests)||input.shardDigests.length<1||input.shardDigests.length>L.shards||input.shardCount!==input.shardDigests.length||input.shardDigests.some(value=>typeof value!=="string"||!HEX.test(value))||!Array.isArray(input.memberTradeIds)||input.memberTradeIds.length===0||input.memberTradeIds.length>L.members||input.memberTradeIds.some(value=>typeof value!=="string"||!/^import-[a-f0-9]{40}$/.test(value))||new Set(input.memberTradeIds).size!==input.memberTradeIds.length||input.memberTradeIds.join()!==[...input.memberTradeIds].sort().join()||typeof input.appliedAt!=="string"||new Date(input.appliedAt).toISOString()!==input.appliedAt||enrichmentBytes(input)>L.rootBytes)return null;
  const receipt=input as unknown as EnrichmentReceipt;if(receipt.receiptId!==enrichmentReceiptId(receipt.ownerUid,receipt.accountId,receipt.sessionId,receipt.unitId,receipt.previewDigest))return null;return structuredClone(receipt);
 }catch{return null;}
}
export function joinEnrichmentProof(receipt:EnrichmentReceipt,inputs:readonly unknown[]):EnrichmentProof|null {
 try {
  if(!decodeEnrichmentReceipt(receipt)||inputs.length!==receipt.shardCount)return null;
  let serialized="";
  for(let index=0;index<inputs.length;index++){
   const shard=inputs[index];if(inspectBoundedJson(shard)||!enrichmentExact(shard,["version","receiptId","index","total","proofDigest","chunk","chunkDigest"])||shard.version!==1||shard.receiptId!==receipt.receiptId||shard.index!==index||shard.total!==inputs.length||shard.proofDigest!==receipt.proofDigest||typeof shard.chunk!=="string"||shard.chunkDigest!==receipt.shardDigests[index]||shard.chunkDigest!==enrichmentChunkDigest(index,shard.chunk)||enrichmentBytes(shard)>L.shardBytes)return null;
   serialized+=shard.chunk;if(new TextEncoder().encode(serialized).length>L.proofBytes)return null;
  }
  const proof=decodeEnrichmentProof(JSON.parse(serialized));if(!proof||canonicalEnrichmentJson(proof)!==serialized||enrichmentProofDigest(proof)!==receipt.proofDigest||proof.ownerUid!==receipt.ownerUid||proof.accountId!==receipt.accountId||proof.sessionId!==receipt.sessionId||proof.unitId!==receipt.unitId||proof.after.map(member=>member.tradeId).join()!==receipt.memberTradeIds.join())return null;
  return proof;
 }catch{return null;}
}

export interface EnrichmentPreviewRecord {
 version:1;ownerUid:string;accountId:string;sessionId:string;draftRevision:number;unitId:string;
 previewDigest:string;receiptId:string;proofDigest:string;shardDigests:string[];shardCount:number;
 accountContextDigest:string;coverageDigest:string;financialMutationToken:string|null;dayGeneration:string|null;
 sourceBinding:EnrichmentSourceBinding;allocationRule:"realised-net-of-row-fee"|null;builtAt:string;
}
export function enrichmentPreviewDigest(input:Omit<EnrichmentPreviewRecord,"previewDigest"|"receiptId"|"shardDigests"|"shardCount">):string{return digest(["vertsai.enrichment-preview",1,input]);}
export function decodeEnrichmentPreviewRecord(input:unknown):EnrichmentPreviewRecord|null {
 try{
 if(inspectBoundedJson(input)||!enrichmentExact(input,["version","ownerUid","accountId","sessionId","draftRevision","unitId","previewDigest","receiptId","proofDigest","shardDigests","shardCount","accountContextDigest","coverageDigest","financialMutationToken","dayGeneration","sourceBinding","allocationRule","builtAt"])||input.version!==1||!enrichmentId(input.ownerUid)||!enrichmentId(input.accountId)||!enrichmentId(input.sessionId)||!sourceBinding(input.sourceBinding)||input.draftRevision!==input.sourceBinding.draftRevision||![input.unitId,input.previewDigest,input.proofDigest,input.accountContextDigest,input.coverageDigest].every(value=>typeof value==="string"&&HEX.test(value))||!Array.isArray(input.shardDigests)||input.shardDigests.length<1||input.shardDigests.length>L.shards||input.shardCount!==input.shardDigests.length||input.shardDigests.some(value=>typeof value!=="string"||!HEX.test(value))||![input.financialMutationToken,input.dayGeneration].every(value=>value===null||enrichmentId(value))||input.allocationRule!==null&&input.allocationRule!=="realised-net-of-row-fee"||typeof input.builtAt!=="string"||new Date(input.builtAt).toISOString()!==input.builtAt||enrichmentBytes(input)>L.shardBytes)return null;
 const record=input as unknown as EnrichmentPreviewRecord,{previewDigest:_preview,receiptId:_receipt,shardDigests:_shards,shardCount:_count,...body}=record;void [_preview,_receipt,_shards,_count];
 if(record.previewDigest!==enrichmentPreviewDigest(body)||record.receiptId!==enrichmentReceiptId(record.ownerUid,record.accountId,record.sessionId,record.unitId,record.previewDigest))return null;
 return structuredClone(record);
 }catch{return null;}
}
export function joinEnrichmentPreview(record:EnrichmentPreviewRecord,shards:readonly unknown[]):EnrichmentProof|null {
 if(!decodeEnrichmentPreviewRecord(record))return null;
 const first=shards[0];if(!enrichmentExact(first,["version","receiptId","index","total","proofDigest","chunk","chunkDigest"])||typeof first.chunk!=="string")return null;
 try{
 const proof=decodeEnrichmentProof(JSON.parse(shards.map(value=>enrichmentExact(value,["version","receiptId","index","total","proofDigest","chunk","chunkDigest"])?value.chunk:"").join("")));if(!proof)return null;
 return joinEnrichmentProof({version:1,receiptId:record.receiptId,ownerUid:record.ownerUid,accountId:record.accountId,sessionId:record.sessionId,unitId:record.unitId,previewDigest:record.previewDigest,approvalDigest:"0".repeat(64),proofDigest:record.proofDigest,shardDigests:record.shardDigests,shardCount:record.shardCount,memberTradeIds:proof.after.map(member=>member.tradeId),appliedAt:record.builtAt},shards);
 }catch{return null;}
}
