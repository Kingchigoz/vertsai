"use server";

import { revalidatePath } from "next/cache";

import { getSessionUser } from "@/lib/auth/session";
import type { TrialReminder } from "@/lib/billing/entitlement";
import { dismissNotice } from "@/lib/firestore/billing";
import { billingEnabled } from "@/lib/billing/enabled";
import { getBillingAccess } from "@/lib/billing/access";

/**
 * Close a trial reminder for good. The uid comes from the session cookie, never from the
 * caller, and only the two known reminders can be written.
 */
export async function dismissTrialNotice(notice: TrialReminder): Promise<void> {
  if (notice !== "day3" && notice !== "day6") return;
  if (!billingEnabled()) return;
  const user = await getSessionUser();
  if (!user) return;
  /* Exempt traders see no trial notices, so nothing to record (BILL-EXEMPT-001). */
  if ((await getBillingAccess(user.uid)).kind === "open") return;
  await dismissNotice(user.uid, notice);
  revalidatePath("/app", "layout");
}
