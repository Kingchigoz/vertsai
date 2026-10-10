import { hasOnlyKeys, inspectBoundedJson } from "./contract-runtime.ts";
import { digest } from "./event-identity.ts";
import { decodeImportMappingDraft, type ImportMappingDraft } from "./mapping-draft.ts";
import { fingerprintSourceSchema, type SourceSchema } from "./schema-fingerprint.ts";
import { decodeImportSessionRequest, decodeListImportSessionsRequest, type ImportSessionFailure } from "./session-contract.ts";
import type { ImportSessionPreviewResult } from "./session-preview-contract.ts";
import { PHASE_3_WORKFLOW_LIMITS as L } from "./workflow-contract.ts";

export const SAVED_MAPPING_LIMITS = { recordBytes: 200_000, listBytes: 256_000 } as const;
export function savedMappingListWithinBudget(v:readonly unknown[]):boolean{return !inspectBoundedJson(v)&&encodedBytes(v)<=SAVED_MAPPING_LIMITS.listBytes;}
export type MappingFailureCode = "mapping-request-invalid" | "mapping-version-unsupported" | "mapping-record-invalid" | "mapping-not-found" | "mapping-schema-mismatch" | "mapping-quota-exceeded" | "mapping-not-executable";
export type MappingResult<T> = { ok: true; value: T } | ImportSessionFailure | Exclude<ImportSessionPreviewResult<never>, {ok:true}> | { ok:false; code:MappingFailureCode };
export interface SavedMappingReference { kind:"saved-mapping"; mappingId:string; mappingRevision:1 }
export interface SavedMappingSummary { version:1; mappingId:string; revision:1; label:string; structuralSchemaFingerprint:string; createdAt:string }
export interface SavedMappingView extends SavedMappingSummary { schema:SourceSchema; draft:ImportMappingDraft }
export interface SavedMappingRecord extends SavedMappingView { ownerUid:string }
export interface SaveMappingRequest { version:1; accountId:string; sessionId:string; expectedRevision:number; label:string }
export interface ReadMappingRequest { version:1; mappingId:string }
export interface ApplyMappingRequest extends ReadMappingRequest { accountId:string; sessionId:string; expectedRevision:number; expectedMappingRevision:1 }
export interface RemoveMappingRequest extends ReadMappingRequest { expectedMappingRevision:1 }
export const isMappingId = (v:unknown):v is string => typeof v==="string" && /^mapping-[a-f0-9]{64}$/.test(v);
export const isDigest = (v:unknown):v is string => typeof v==="string" && /^[a-f0-9]{64}$/.test(v);
export const isCanonicalIso = (v:unknown):v is string => typeof v==="string" && v.length===24 && Number.isFinite(Date.parse(v)) && new Date(v).toISOString()===v;
export const encodedBytes = (v:unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
export function exactObject(v:unknown,keys:readonly string[]):v is Record<string,unknown> { return !inspectBoundedJson(v) && hasOnlyKeys(v,keys) && keys.every(k=>Object.hasOwn(v as object,k)); }
export function mappingLabel(v:unknown):v is string { return typeof v==="string" && !!v.length && v===v.trim() && v.length<=L.mappingLabelChars && v.isWellFormed() && !/[\p{Cc}]/u.test(v); }
export function validSavedReference(v:unknown):v is SavedMappingReference|null { return v===null || exactObject(v,["kind","mappingId","mappingRevision"]) && v.kind==="saved-mapping" && isMappingId(v.mappingId) && v.mappingRevision===1; }
export function savedMappingIdentity(v:Pick<SavedMappingRecord,"ownerUid"|"label"|"schema"|"structuralSchemaFingerprint"|"draft">):string { const {ownerUid,label,schema,structuralSchemaFingerprint,draft}=v; return `mapping-${digest(["vertsai.import.saved-draft",1,{ownerUid,label,schema,structuralSchemaFingerprint,draft}])}`; }
function request<T>(v:unknown,keys:readonly string[]):MappingResult<T> {
  try {
    const issue=inspectBoundedJson(v); if(issue)return {ok:false,code:issue.code==="resource-limit"?"session-resource-limit":"mapping-request-invalid"};
    if(!exactObject(v,keys))return {ok:false,code:"mapping-request-invalid"};
    if(v.version!==1)return {ok:false,code:Number.isSafeInteger(v.version)?"mapping-version-unsupported":"mapping-request-invalid"};
    if(keys.includes("mappingId")&&!isMappingId(v.mappingId) || keys.includes("expectedMappingRevision")&&v.expectedMappingRevision!==1 || keys.includes("expectedRevision")&&(!Number.isSafeInteger(v.expectedRevision)||(v.expectedRevision as number)<1) || keys.includes("label")&&!mappingLabel(v.label))return {ok:false,code:"mapping-request-invalid"};
    if(keys.includes("accountId")&&!decodeImportSessionRequest({accountId:v.accountId,sessionId:v.sessionId}).ok)return {ok:false,code:"mapping-request-invalid"};
    return {ok:true,value:structuredClone(v) as T};
  }catch{return {ok:false,code:"mapping-request-invalid"};}
}
export const decodeSaveImportMappingRequest=(v:unknown)=>request<SaveMappingRequest>(v,["version","accountId","sessionId","expectedRevision","label"]);
export const decodeReadImportMappingRequest=(v:unknown)=>request<ReadMappingRequest>(v,["version","mappingId"]);
export const decodeListImportMappingsRequest=(v:unknown)=>request<{version:1}>(v,["version"]);
export const decodeRemoveImportMappingRequest=(v:unknown)=>request<RemoveMappingRequest>(v,["version","mappingId","expectedMappingRevision"]);
export const decodeApplyImportMappingRequest=(v:unknown)=>request<ApplyMappingRequest>(v,["version","accountId","sessionId","expectedRevision","mappingId","expectedMappingRevision"]);
export function decodeSavedMappingSummary(v:unknown,ownerUid:string,mappingId?:string):MappingResult<SavedMappingSummary & {ownerUid:string}> {
  try {
    if(!exactObject(v,["version","ownerUid","mappingId","revision","label","structuralSchemaFingerprint","createdAt"]) || v.version!==1 || v.ownerUid!==ownerUid || typeof ownerUid!=="string" || ownerUid.length>128 || !decodeListImportSessionsRequest({accountId:ownerUid}).ok || !isMappingId(v.mappingId) || mappingId!==undefined&&v.mappingId!==mappingId || v.revision!==1 || !mappingLabel(v.label) || !isDigest(v.structuralSchemaFingerprint) || !isCanonicalIso(v.createdAt))return {ok:false,code:"mapping-record-invalid"};
    return {ok:true,value:structuredClone(v) as unknown as SavedMappingSummary & {ownerUid:string}};
  }catch{return {ok:false,code:"mapping-record-invalid"};}
}
export function decodeSavedMappingRecord(v:unknown,ownerUid:string,mappingId?:string):MappingResult<SavedMappingRecord> {
  try {
    const issue=inspectBoundedJson(v);if(issue)return {ok:false,code:issue.code==="resource-limit"?"session-resource-limit":"mapping-record-invalid"};
    if(encodedBytes(v)>SAVED_MAPPING_LIMITS.recordBytes)return {ok:false,code:"session-resource-limit"};
    if(!exactObject(v,["version","ownerUid","mappingId","revision","label","structuralSchemaFingerprint","createdAt","schema","draft"]))return {ok:false,code:"mapping-record-invalid"};
    const {schema,draft,...summary}=v; const checked=decodeSavedMappingSummary(summary,ownerUid,mappingId); if(!checked.ok)return checked;
    if(fingerprintSourceSchema(schema as SourceSchema).structural!==v.structuralSchemaFingerprint)return {ok:false,code:"mapping-record-invalid"};
    const decoded=decodeImportMappingDraft(draft); if(!decoded.ok)return {ok:false,code:decoded.code==="workflow-resource-limit"?"session-resource-limit":"mapping-record-invalid"};
    const record={...checked.value,schema:structuredClone(schema) as SourceSchema,draft:decoded.value};
    if(savedMappingIdentity(record)!==v.mappingId)return {ok:false,code:"mapping-record-invalid"};
    return {ok:true,value:record};
  }catch{return {ok:false,code:"mapping-record-invalid"};}
}
