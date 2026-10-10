import {hasOnlyKeys,inspectBoundedJson,isPlainRecord} from "./contract-runtime.ts";
import type {FinancialMetricKey,FinancialAmount} from "../financial-knowledge.ts";
export const ENRICHMENT_LIMITS={units:2000,pageSize:50,pages:40,responseBytes:256_000,members:128,identities:100,days:32,ancestry:8,joinReceipts:256,joinBytes:2_000_000,joinBatch:16,joinConcurrency:2,proofBytes:1_800_000,shardBytes:600_000,shards:3,rootBytes:16_000,financialBytes:48_000,writes:250,transactionBytes:8_000_000,proofNodes:30_000} as const;
export const ENRICHMENT_CODES=["enrichment-request-invalid","enrichment-disabled","enrichment-source-unavailable","enrichment-not-reviewing","enrichment-stale","enrichment-identity-ambiguous","enrichment-conflict","enrichment-no-change","enrichment-resource-limit","enrichment-proof-invalid","enrichment-account-unavailable","enrichment-storage-unavailable"] as const;
export type EnrichmentFailureCode=typeof ENRICHMENT_CODES[number];
export type EnrichmentResult<T>={ok:true;value:T}|{ok:false;code:EnrichmentFailureCode};
export const ENRICHMENT_DIGEST=/^[a-f0-9]{64}$/;
export const ENRICHMENT_RECEIPT=/^enrich-[a-f0-9]{64}$/;
export function enrichmentId(value:unknown):value is string{return typeof value==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(value);}
export function enrichmentBytes(value:unknown):number{return new TextEncoder().encode(JSON.stringify(value)).length;}
export function enrichmentExact(input:unknown,keys:readonly string[]):input is Record<string,unknown>{return isPlainRecord(input)&&hasOnlyKeys(input,keys)&&Object.keys(input).length===keys.length;}
export interface EnrichmentSessionRequest {version:1;accountId:string;sessionId:string}
export interface EnrichmentRevisionRequest extends EnrichmentSessionRequest {expectedRevision:number}
export interface ListEnrichmentUnitsRequest extends EnrichmentRevisionRequest {pageIndex:number}
export type EnrichmentAllocationRule="realised-net-of-row-fee";
export interface PreviewEnrichmentUnitRequest extends EnrichmentRevisionRequest {unitId:string;allocationRule:EnrichmentAllocationRule|null}
export interface EnrichmentAllocationAcknowledgment {version:1;rule:EnrichmentAllocationRule;unitDigest:string;sourceDigest:string;confirmed:true}
export interface ApplyEnrichmentUnitRequest extends EnrichmentRevisionRequest {unitId:string;previewDigest:string;acknowledgeFinancialChange:true;allocationAcknowledgment:EnrichmentAllocationAcknowledgment|null}
export interface ReadEnrichmentReceiptRequest {version:1;accountId:string;receiptId:string}
export type EnrichmentClassification="eligible"|"allocation-available"|"no-change"|"conflict"|"unsupported"|"resource-limit";
export interface EnrichmentUnitSummary {unitId:string;memberCount:number;classification:EnrichmentClassification;reason:string;oldKnownCount:number;newKnownCount:number;currency:string;changedMetrics:FinancialMetricKey[]}
export interface EnrichmentUnitPage {version:1;accountId:string;sessionId:string;draftRevision:number;pageIndex:number;pageCount:number;totalUnits:number;classificationCounts:Record<EnrichmentClassification,number>;units:EnrichmentUnitSummary[]}
function base(value:Record<string,unknown>):boolean{return value.version===1&&enrichmentId(value.accountId)&&enrichmentId(value.sessionId);}
function revision(value:Record<string,unknown>):boolean{return base(value)&&Number.isSafeInteger(value.expectedRevision)&&Number(value.expectedRevision)>0;}
export function decodeEnrichmentAllocationAcknowledgment(value:unknown):EnrichmentAllocationAcknowledgment|null{
 if(!enrichmentExact(value,["version","rule","unitDigest","sourceDigest","confirmed"])||value.version!==1||value.rule!=="realised-net-of-row-fee"||typeof value.unitDigest!=="string"||!ENRICHMENT_DIGEST.test(value.unitDigest)||typeof value.sourceDigest!=="string"||!ENRICHMENT_DIGEST.test(value.sourceDigest)||value.confirmed!==true)return null;
 return {version:1,rule:"realised-net-of-row-fee",unitDigest:value.unitDigest,sourceDigest:value.sourceDigest,confirmed:true};
}
export function decodeEnrichmentRequest(input:unknown,kind:"list"):ListEnrichmentUnitsRequest|null;
export function decodeEnrichmentRequest(input:unknown,kind:"preview"):PreviewEnrichmentUnitRequest|null;
export function decodeEnrichmentRequest(input:unknown,kind:"read-preview"):EnrichmentSessionRequest|null;
export function decodeEnrichmentRequest(input:unknown,kind:"apply"):ApplyEnrichmentUnitRequest|null;
export function decodeEnrichmentRequest(input:unknown,kind:"receipt"):ReadEnrichmentReceiptRequest|null;
export function decodeEnrichmentRequest(input:unknown,kind:"list"|"preview"|"read-preview"|"apply"|"receipt"):ListEnrichmentUnitsRequest|PreviewEnrichmentUnitRequest|EnrichmentSessionRequest|ApplyEnrichmentUnitRequest|ReadEnrichmentReceiptRequest|null {
 try{
  if(inspectBoundedJson(input)||enrichmentBytes(input)>4096)return null;
  const keys=kind==="receipt"?["version","accountId","receiptId"]:["version","accountId","sessionId",...(kind==="read-preview"?[]:["expectedRevision"]),...(kind==="list"?["pageIndex"]:kind==="preview"?["unitId","allocationRule"]:kind==="apply"?["unitId","previewDigest","acknowledgeFinancialChange","allocationAcknowledgment"]:[])];
  if(!enrichmentExact(input,keys))return null;
  if(kind==="receipt")return input.version===1&&enrichmentId(input.accountId)&&typeof input.receiptId==="string"&&ENRICHMENT_RECEIPT.test(input.receiptId)?{version:1,accountId:input.accountId,receiptId:input.receiptId}:null;
  if(!base(input))return null;
  const common={version:1 as const,accountId:String(input.accountId),sessionId:String(input.sessionId)};
  if(kind==="read-preview")return common;
  if(!revision(input))return null;
  const held={...common,expectedRevision:Number(input.expectedRevision)};
  if(kind==="list")return Number.isSafeInteger(input.pageIndex)&&Number(input.pageIndex)>=0&&Number(input.pageIndex)<ENRICHMENT_LIMITS.pages?{...held,pageIndex:Number(input.pageIndex)}:null;
  if(typeof input.unitId!=="string"||!ENRICHMENT_DIGEST.test(input.unitId))return null;
  if(kind==="preview")return input.allocationRule===null||input.allocationRule==="realised-net-of-row-fee"?{...held,unitId:input.unitId,allocationRule:input.allocationRule}:null;
  if(input.acknowledgeFinancialChange!==true||typeof input.previewDigest!=="string"||!ENRICHMENT_DIGEST.test(input.previewDigest))return null;
  const allocationAcknowledgment=input.allocationAcknowledgment===null?null:decodeEnrichmentAllocationAcknowledgment(input.allocationAcknowledgment);if(input.allocationAcknowledgment!==null&&!allocationAcknowledgment)return null;
  return {...held,unitId:input.unitId,previewDigest:input.previewDigest,acknowledgeFinancialChange:true,allocationAcknowledgment};
 }catch{return null;}
}

export interface EnrichmentMetricView {state:"known"|"unavailable";amountMinor:number|null;basis:string|null;reason:Extract<FinancialAmount,{state:"unavailable"}>["reason"]|null}
export type EnrichmentFinancialMetricViews=Record<FinancialMetricKey,EnrichmentMetricView>;
export interface EnrichmentMemberView {tradeId:string;symbol:string;current:{gross:EnrichmentMetricView;fees:EnrichmentMetricView;net:EnrichmentMetricView};proposed:{gross:EnrichmentMetricView;fees:EnrichmentMetricView;net:EnrichmentMetricView};financialMetrics:{current:EnrichmentFinancialMetricViews;proposed:EnrichmentFinancialMetricViews}}
export interface EnrichmentPreviewView {version:1;accountId:string;sessionId:string;draftRevision:number;unitId:string;previewDigest:string;receiptId:string;currency:string;memberCount:number;activeAccount:boolean;writeEnabled:boolean;allocationAvailable:boolean;originalSourceDigests:string[];allocationRule:EnrichmentAllocationRule|null;allocationAcknowledgment:EnrichmentAllocationAcknowledgment|null;source:{filename:string|null;artifactDigest:string};members:EnrichmentMemberView[];combinedBeforeMinor:number|null;combinedAfterMinor:number|null;groupFinancialMetrics:null|{current:EnrichmentFinancialMetricViews;proposed:EnrichmentFinancialMetricViews};changedMetrics:FinancialMetricKey[]}
export interface EnrichmentReceiptView {version:1;accountId:string;receiptId:string;sessionId:string;unitId:string;proofDigest:string;appliedAt:string;memberCount:number;memberTradeIds:string[];currency:string;allocationRule:EnrichmentAllocationRule|null;members:EnrichmentMemberView[];combinedBeforeMinor:number|null;combinedAfterMinor:number|null;groupFinancialMetrics:null|{current:EnrichmentFinancialMetricViews;proposed:EnrichmentFinancialMetricViews}}
