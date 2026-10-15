"use server";

import { getSessionUser } from "@/lib/auth/session";
import { requirePaidAccess } from "@/lib/billing/access";
import { beginImportSessionForUser, acceptImportUploadForUser, applyImportSessionReviewForUser, getImportSessionForUser, getImportSessionReviewForUser, listImportSessionsForUser, removeImportSessionForUser } from "@/lib/server/import-workflow";
import type { ImportSessionReviewActionMutation, ImportSessionReviewActionResult, ImportSessionReviewActionView } from "@/lib/trading/import/session-review-action-contract";
import type { ImportSessionResult, ImportSessionView, RemovedImportSession } from "@/lib/trading/import/session-contract";

export async function beginImportSessionAction(accountId: unknown, requestId: unknown): Promise<ImportSessionResult<ImportSessionView>> {
  const user = await getSessionUser();
  if (user) await requirePaidAccess(user.uid);
  return user ? beginImportSessionForUser(user.uid, { accountId, requestId }) : { ok: false, code: "unauthenticated" };
}
export async function acceptImportUploadAction(accountId: unknown, sessionId: unknown, formData: FormData): Promise<ImportSessionResult<ImportSessionView>> {
  const user = await getSessionUser();
  if (user) await requirePaidAccess(user.uid);
  return user ? acceptImportUploadForUser(user.uid, { accountId, sessionId }, formData) : { ok: false, code: "unauthenticated" };
}
export async function getImportSessionAction(accountId: unknown, sessionId: unknown): Promise<ImportSessionResult<ImportSessionView>> {
  const user = await getSessionUser();
  return user ? getImportSessionForUser(user.uid, { accountId, sessionId }) : { ok: false, code: "unauthenticated" };
}
export async function listImportSessionsAction(accountId: unknown): Promise<ImportSessionResult<readonly ImportSessionView[]>> {
  const user = await getSessionUser();
  return user ? listImportSessionsForUser(user.uid, { accountId }) : { ok: false, code: "unauthenticated" };
}
export async function removeImportSessionAction(accountId: unknown, sessionId: unknown, expectedRevision: unknown): Promise<ImportSessionResult<RemovedImportSession>> {
  const user = await getSessionUser();
  return user ? removeImportSessionForUser(user.uid, { accountId, sessionId, expectedRevision }) : { ok: false, code: "unauthenticated" };
}
export async function getImportSessionReviewAction(accountId: unknown, sessionId: unknown): Promise<ImportSessionReviewActionResult<ImportSessionReviewActionView>> {
  const user = await getSessionUser();
  return user ? getImportSessionReviewForUser(user.uid, { accountId, sessionId }) : { ok: false, code: "unauthenticated" };
}
export async function applyImportSessionReviewAction(accountId: unknown, sessionId: unknown, command: unknown): Promise<ImportSessionReviewActionResult<ImportSessionReviewActionMutation>> {
  const user = await getSessionUser();
  if (user) await requirePaidAccess(user.uid);
  return user ? applyImportSessionReviewForUser(user.uid, { accountId, sessionId, command }) : { ok: false, code: "unauthenticated" };
}
