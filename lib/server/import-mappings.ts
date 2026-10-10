import "server-only";
import { saveImportMapping,readImportMapping,listImportMappings,removeImportMapping,applyImportMapping } from "@/lib/firestore/import-mappings";
import type { ImportSessionView } from "@/lib/trading/import/session-contract";
import { PHASE_3_WORKFLOW_LIMITS as L } from "@/lib/trading/import/workflow-contract";
import type { ImportSessionRecord } from "@/lib/trading/import/workflow-contract";
function view(session:ImportSessionRecord):ImportSessionView{return {version:1,sessionId:session.sessionId,accountId:session.accountId,state:session.state as ImportSessionView["state"],mode:"generic",createdAt:session.createdAt,updatedAt:session.updatedAt,draftRevision:session.draftRevision,reservationExpiresAt:null,filename:session.source?.filename??null,originalBytes:session.source?.originalBytes??null,rowCount:session.source?session.source.metrics.records-1:null,columnCount:session.source?.schema.columns.length??null,artifactDigest:session.source?.artifactDigest??null,structuralSchemaFingerprint:session.source?.fingerprint.structural??null};}
export async function saveImportMappingForUser(uid:string,input:unknown){return saveImportMapping(uid,input);}
export async function readImportMappingForUser(uid:string,input:unknown){return readImportMapping(uid,input);}
export async function listImportMappingsForUser(uid:string,input:unknown){return listImportMappings(uid,input);}
export async function removeImportMappingForUser(uid:string,input:unknown){return removeImportMapping(uid,input);}
export async function applyImportMappingForUser(uid:string,input:unknown){const result=await applyImportMapping(uid,input);if(!result.ok)return result;const value={version:1 as const,session:view(result.value.session),report:result.value.report,selectedTemplate:result.value.selectedTemplate};return new TextEncoder().encode(JSON.stringify(value)).length>L.jobReviewBytes?{ok:false as const,code:"session-resource-limit" as const}:{ok:true as const,value:structuredClone(value)};}
