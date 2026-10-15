"use server";
import {getSessionUser} from "@/lib/auth/session";
import {requirePaidAccess} from "@/lib/billing/access";
import {saveImportMappingForUser,readImportMappingForUser,listImportMappingsForUser,removeImportMappingForUser,applyImportMappingForUser} from "@/lib/server/import-mappings";
export async function saveImportMappingAction(input:unknown){const user=await getSessionUser();if(user)await requirePaidAccess(user.uid);return user?saveImportMappingForUser(user.uid,input):{ok:false as const,code:"unauthenticated" as const};}
export async function readImportMappingAction(input:unknown){const user=await getSessionUser();return user?readImportMappingForUser(user.uid,input):{ok:false as const,code:"unauthenticated" as const};}
export async function listImportMappingsAction(input:unknown){const user=await getSessionUser();return user?listImportMappingsForUser(user.uid,input):{ok:false as const,code:"unauthenticated" as const};}
export async function removeImportMappingAction(input:unknown){const user=await getSessionUser();return user?removeImportMappingForUser(user.uid,input):{ok:false as const,code:"unauthenticated" as const};}
export async function applyImportMappingAction(input:unknown){const user=await getSessionUser();if(user)await requirePaidAccess(user.uid);return user?applyImportMappingForUser(user.uid,input):{ok:false as const,code:"unauthenticated" as const};}
