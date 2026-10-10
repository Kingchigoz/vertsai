"use server";
import { getSessionUser } from "@/lib/auth/session";
import { getImportSessionInspectionForUser } from "@/lib/server/import-inspection";
export async function getImportSessionInspectionAction(input: unknown) {
  const user = await getSessionUser();
  return user ? getImportSessionInspectionForUser(user.uid, input) : { ok: false as const, code: "unauthenticated" as const };
}
