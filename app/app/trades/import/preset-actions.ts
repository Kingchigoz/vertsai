"use server";
import {getSessionUser} from "@/lib/auth/session";
import {requirePaidAccess} from "@/lib/billing/access";
import {listImportSessionProviderPresets,applyImportSessionProviderPreset} from "@/lib/firestore/import-provider-presets";
import type {ImportSessionRecord} from "@/lib/trading/import/workflow-contract";
import type {ImportSessionView} from "@/lib/trading/import/session-contract";
function view(session:ImportSessionRecord):ImportSessionView {return {version:1,sessionId:session.sessionId,accountId:session.accountId,state:session.state as ImportSessionView["state"],mode:"generic",createdAt:session.createdAt,updatedAt:session.updatedAt,draftRevision:session.draftRevision,reservationExpiresAt:null,filename:session.source?.filename??null,originalBytes:session.source?.originalBytes??null,rowCount:session.source?session.source.metrics.records-1:null,columnCount:session.source?.schema.columns.length??null,artifactDigest:session.source?.artifactDigest??null,structuralSchemaFingerprint:session.source?.fingerprint.structural??null};}
export async function listImportProviderPresetsAction(input:unknown) {const user=await getSessionUser();return user?listImportSessionProviderPresets(user.uid,input):{ok:false as const,code:"unauthenticated" as const};}
export async function applyImportProviderPresetAction(input:unknown) {const user=await getSessionUser();if(user)await requirePaidAccess(user.uid);if(!user)return {ok:false as const,code:"unauthenticated" as const};const result=await applyImportSessionProviderPreset(user.uid,input);return result.ok?{ok:true as const,value:{...result.value,session:view(result.value.session)}}:result;}
