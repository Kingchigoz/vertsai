"use server";
import { getSessionUser } from "@/lib/auth/session";
import { buildImportSessionPreviewForUser, readImportSessionPreviewForUser, readImportSessionPreviewPageForUser, returnImportSessionToReviewForUser } from "@/lib/server/import-preview";
export async function buildImportSessionPreviewAction(input: unknown) { const user = await getSessionUser(); return user ? buildImportSessionPreviewForUser(user.uid,input) : { ok: false as const, code: "unauthenticated" as const }; }
export async function readImportSessionPreviewAction(input: unknown) { const user = await getSessionUser(); return user ? readImportSessionPreviewForUser(user.uid,input) : { ok: false as const, code: "unauthenticated" as const }; }
export async function readImportSessionPreviewPageAction(input: unknown) { const user = await getSessionUser(); return user ? readImportSessionPreviewPageForUser(user.uid,input) : { ok: false as const, code: "unauthenticated" as const }; }
export async function returnImportSessionToReviewAction(input: unknown) { const user = await getSessionUser(); return user ? returnImportSessionToReviewForUser(user.uid,input) : { ok: false as const, code: "unauthenticated" as const }; }
