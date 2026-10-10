"use server";
import {getSessionUser} from "@/lib/auth/session";
import {approveImportSessionPreviewForUser,readImportSessionHandoffForUser} from "@/lib/server/import-handoff";
export async function approveImportSessionPreviewAction(input:unknown){const user=await getSessionUser();return user?approveImportSessionPreviewForUser(user.uid,input):{ok:false as const,code:"unauthenticated" as const};}
export async function readImportSessionHandoffAction(input:unknown){const user=await getSessionUser();return user?readImportSessionHandoffForUser(user.uid,input):{ok:false as const,code:"unauthenticated" as const};}
