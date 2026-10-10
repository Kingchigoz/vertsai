import {CSV_LIMITS} from "./csv.ts";
import { digest } from "./event-identity.ts";
import { decodeImportSessionHandoffRecord,type ImportSessionHandoffRecord,isJobId } from "./session-handoff-contract.ts";
import { exactObject,isCanonicalIso,isDigest } from "./saved-mapping-contract.ts";
import { decodeWorkerRequest,workerBound,workerFail,workerId,workerUid,workerInteger } from "./worker-contract.ts";
import type {ImportJobProgress} from "./job-progress-contract.ts";
export interface ArchiveSource {filename:string;originalBytes:number;rowCount:number;columnCount:number;artifactDigest:string;retainedDigest:string;structuralSchemaFingerprint:string}
export interface ImportSessionArchive {version:1;ownerUid:string;accountId:string;sessionId:string;jobId:string;source:ArchiveSource;handoff:ImportSessionHandoffRecord;archivedAt:string;reason:"user"|"retention";archiveDigest:string}
export interface ArchiveSessionRequest {version:1;accountId:string;sessionId:string;expectedRevision:number;acknowledgeSourceRemoval:true}
export interface ArchivedSessionRequest {version:1;accountId:string;sessionId:string}
export interface ImportSessionArchiveView {version:1;accountId:string;sessionId:string;state:"source-archived";jobId:string;draftRevision:number;previewDigest:string;approvedAt:string;archivedAt:string;reason:"user"|"retention";source:Omit<ArchiveSource,"retainedDigest">;progress:ImportJobProgress}
export const importSessionArchiveDigest=(v:Omit<ImportSessionArchive,"archiveDigest">)=>digest(["vertsai.import.session-archive",1,v]);
export function decodeArchiveSessionRequest(v:unknown){const r=decodeWorkerRequest<ArchiveSessionRequest>(v,["version","accountId","sessionId","expectedRevision","acknowledgeSourceRemoval"]);if(!isDigest(r.sessionId)||!workerInteger(r.expectedRevision,1)||r.acknowledgeSourceRemoval!==true)workerFail("worker-request-invalid");return r;}
export function decodeArchivedSessionRequest(v:unknown){const r=decodeWorkerRequest<ArchivedSessionRequest>(v,["version","accountId","sessionId"]);if(!isDigest(r.sessionId))workerFail("worker-request-invalid");return r;}
export function decodeSessionArchive(v:unknown,uid:string,accountId:string,sessionId:string):ImportSessionArchive {
 workerBound(v,700*1024,"source-archive-invalid");
 if(!exactObject(v,["version","ownerUid","accountId","sessionId","jobId","source","handoff","archivedAt","reason","archiveDigest"])||v.version!==1||!workerUid(uid)||!workerId(accountId)||v.ownerUid!==uid||v.accountId!==accountId||v.sessionId!==sessionId||!isDigest(sessionId)||!isJobId(v.jobId)||!isCanonicalIso(v.archivedAt)||!["user","retention"].includes(v.reason as string)||!isDigest(v.archiveDigest)||!exactObject(v.source,["filename","originalBytes","rowCount","columnCount","artifactDigest","retainedDigest","structuralSchemaFingerprint"]))workerFail("source-archive-invalid");
 const s=v.source;if(typeof s.filename!=="string"||s.filename.length<1||s.filename.length>255||!s.filename.isWellFormed()||(!workerInteger(s.originalBytes,1,CSV_LIMITS.bytes)||!workerInteger(s.rowCount,1,CSV_LIMITS.records-1)||!workerInteger(s.columnCount,1,CSV_LIMITS.columns))||![s.artifactDigest,s.retainedDigest,s.structuralSchemaFingerprint].every(isDigest))workerFail("source-archive-invalid");
 const h=decodeImportSessionHandoffRecord(v.handoff);if(!h.ok||h.value.candidate.ownerUid!==uid||h.value.candidate.accountId!==accountId||h.value.candidate.sessionId!==sessionId||h.value.jobId!==v.jobId||h.value.candidate.artifactDigest!==s.artifactDigest||h.value.candidate.retainedDigest!==s.retainedDigest||h.value.candidate.structuralSchemaFingerprint!==s.structuralSchemaFingerprint||v.archivedAt<h.value.approvedAt)workerFail("source-archive-invalid");
 const {archiveDigest,...binding}=v;if(importSessionArchiveDigest(binding as unknown as Omit<ImportSessionArchive,"archiveDigest">)!==archiveDigest)workerFail("source-archive-invalid");return structuredClone(v) as unknown as ImportSessionArchive;
}
