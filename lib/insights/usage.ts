import "server-only";

import { getAdminDb } from "@/lib/firestore/admin";
import { INSIGHTS_DAILY_LIMIT } from "@/lib/insights/model";

/**
 * The trader's daily wording allowance, at users/{uid}/insightsUsage/{YYYY-MM-DD} (UTC day). The
 * wording action counts against it inside its reservation transaction; this is the same document.
 */
export const insightsUsageDoc = (uid: string, day: string) => getAdminDb().collection("users").doc(uid).collection("insightsUsage").doc(day);

/**
 * Whether today's allowance is already spent. Read by the page only when it is about to ask for
 * wording, so a request the action would refuse ("limit") is never announced: "What Vertsai
 * sees" does not stand in its place and then fold away on every visit. The action still decides.
 */
export async function wordingAllowanceSpent(uid: string, now: Date = new Date()): Promise<boolean> {
  const used = (await insightsUsageDoc(uid, now.toISOString().slice(0, 10)).get()).get("count");
  return typeof used === "number" && used >= INSIGHTS_DAILY_LIMIT;
}
