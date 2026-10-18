"use server";

import { revalidatePath } from "next/cache";

import { requireSupportAdmin } from "@/lib/support/admin-gate";
import { supportAdminEmails } from "@/lib/support/admin-config";
import { firestoreTombstoneLog } from "@/lib/deletion/tombstone-log";
import { supportContext } from "@/lib/support/firestore-store";
import { SupportTransitionError } from "@/lib/support/lifecycle";
import { requireAvailableHoldLog } from "@/lib/support/hold-status";
import { applyAdminOp, liftIssueHold, liftOutOfSyncHold, placeIssueHold, reapplyIssueHold, type AdminOp } from "@/lib/support/service";

/**
 * SUP-001: support admin actions. Every one checks the admin role on the server first
 * (requireSupportAdmin: SupportForbidden, 403, for anyone else) before reading its input; the
 * check is never taken from the client. tests/support-admin enumerates every export here.
 */
const str = (formData: FormData, name: string): string => {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
};

async function apply(admin: Awaited<ReturnType<typeof requireSupportAdmin>>, formData: FormData, op: AdminOp): Promise<void> {
  const issueId = str(formData, "issueId");
  if (!issueId) throw new SupportTransitionError("no issue");
  await applyAdminOp(supportContext(), admin, issueId, op);
  revalidateIssue(issueId);
}

export async function acceptIssueAction(formData: FormData): Promise<void> {
  const admin = await requireSupportAdmin();
  await apply(admin, formData, { op: "accept" });
}

/** Only to another configured support admin. */
export async function reassignIssueAction(formData: FormData): Promise<void> {
  const admin = await requireSupportAdmin();
  const toEmail = str(formData, "toEmail").toLowerCase();
  if (!supportAdminEmails().has(toEmail)) throw new SupportTransitionError("reassign only to a support admin");
  await apply(admin, formData, { op: "reassign", toEmail });
}

export async function replyToTraderAction(formData: FormData): Promise<void> {
  const admin = await requireSupportAdmin();
  await apply(admin, formData, { op: "reply", message: formData.get("message"), waitForTrader: formData.get("waitForTrader") === "on" });
}

export async function handOffToEngineeringAction(formData: FormData): Promise<void> {
  const admin = await requireSupportAdmin();
  await apply(admin, formData, { op: "handOff", evidence: formData.get("evidence") });
}

/** "fixed" only with King's approval recorded: the confirmation box and where King approved. */
export async function markFixedAction(formData: FormData): Promise<void> {
  const admin = await requireSupportAdmin();
  await apply(admin, formData, { op: "markFixed", kingApproved: formData.get("kingApproved") === "on", reference: formData.get("approvalReference") });
}

export async function reopenIssueAction(formData: FormData): Promise<void> {
  const admin = await requireSupportAdmin();
  await apply(admin, formData, { op: "reopen" });
}

export async function linkDuplicateAction(formData: FormData): Promise<void> {
  const admin = await requireSupportAdmin();
  await apply(admin, formData, { op: "linkDuplicate", otherId: formData.get("otherId") });
}

export async function addInternalNoteAction(formData: FormData): Promise<void> {
  const admin = await requireSupportAdmin();
  await apply(admin, formData, { op: "note", text: formData.get("note") });
}

function issueIdOf(formData: FormData): string {
  const issueId = str(formData, "issueId");
  if (!issueId) throw new SupportTransitionError("no issue");
  return issueId;
}

function revalidateIssue(issueId: string): void {
  revalidatePath("/app/admin/support");
  revalidatePath(`/app/admin/support/${issueId}`);
}

/**
 * A reason outside the four listed is refused with SupportBadRequest (400). The hold copy in the
 * deletion-log database is written first, then the record (undone if the record write fails).
 */
export async function placeHoldAction(formData: FormData): Promise<void> {
  const admin = await requireSupportAdmin();
  const issueId = issueIdOf(formData);
  const log = await requireAvailableHoldLog(firestoreTombstoneLog, issueId);
  await placeIssueHold(supportContext(), log, admin, issueId, formData.get("reason"));
  revalidateIssue(issueId);
}

export async function markHoldReviewedAction(formData: FormData): Promise<void> {
  const admin = await requireSupportAdmin();
  await requireAvailableHoldLog(firestoreTombstoneLog, issueIdOf(formData));
  await apply(admin, formData, { op: "markHoldReviewed" });
}

/** Record first, then liftedAt on the hold copy. On an issue kept through account deletion, lifting deletes it (with a tombstone). */
export async function liftHoldAction(formData: FormData): Promise<void> {
  const admin = await requireSupportAdmin();
  const issueId = issueIdOf(formData);
  const log = await requireAvailableHoldLog(firestoreTombstoneLog, issueId);
  await liftIssueHold(supportContext(), log, admin, issueId);
  revalidateIssue(issueId);
}

/** "Hold out of sync": hold both the record and its copy again. Audit entry. */
export async function reapplyHoldAction(formData: FormData): Promise<void> {
  const admin = await requireSupportAdmin();
  const issueId = issueIdOf(formData);
  const log = await requireAvailableHoldLog(firestoreTombstoneLog, issueId);
  await reapplyIssueHold(supportContext(), log, admin, issueId);
  revalidateIssue(issueId);
}

/** "Hold out of sync": lift both the record and its copy. Audit entry. */
export async function liftOutOfSyncHoldAction(formData: FormData): Promise<void> {
  const admin = await requireSupportAdmin();
  const issueId = issueIdOf(formData);
  const log = await requireAvailableHoldLog(firestoreTombstoneLog, issueId);
  await liftOutOfSyncHold(supportContext(), log, admin, issueId);
  revalidateIssue(issueId);
}
