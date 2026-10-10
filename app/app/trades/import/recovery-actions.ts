"use server";
import { getSessionUser } from "@/lib/auth/session";
import { getImportSessionPreviewRecoveryForUser } from "@/lib/server/import-preview-recovery";
export async function getImportSessionPreviewRecoveryAction(input: unknown) {
  const user = await getSessionUser(); return user ? getImportSessionPreviewRecoveryForUser(user.uid, input) : { ok: false as const, code: "unauthenticated" as const };
}
