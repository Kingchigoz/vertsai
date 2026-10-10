"use server";
import {getSessionUser} from "@/lib/auth/session";
import {getImportJobProgressForUser,listImportJobPageForUser,controlImportJobForUser} from "@/lib/server/import-job-progress";
import {archiveImportSessionSourceForUser,getArchivedImportSessionForUser} from "@/lib/server/import-source-retention";
export async function getImportJobProgressAction(input:unknown){const user=await getSessionUser();return user?getImportJobProgressForUser(user.uid,input):{ok:false as const,code:"unauthenticated" as const};}
export async function listImportJobPageAction(input:unknown){const user=await getSessionUser();return user?listImportJobPageForUser(user.uid,input):{ok:false as const,code:"unauthenticated" as const};}
export async function controlImportJobAction(input:unknown){const user=await getSessionUser();return user?controlImportJobForUser(user.uid,input):{ok:false as const,code:"unauthenticated" as const};}
export async function archiveImportSessionSourceAction(input:unknown){const user=await getSessionUser();return user?archiveImportSessionSourceForUser(user.uid,input):{ok:false as const,code:"unauthenticated" as const};}
export async function getArchivedImportSessionAction(input:unknown){const user=await getSessionUser();return user?getArchivedImportSessionForUser(user.uid,input):{ok:false as const,code:"unauthenticated" as const};}
