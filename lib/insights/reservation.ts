/**
 * Whether a request for wording may start a generation: the reservation rule, pure so it can be
 * tested on its own. The server action (app/app/insights/actions) applies it inside a Firestore
 * transaction, so two tabs, a double mount or a retry can never pay for the same wording twice.
 *
 *   stale        the page was drawn from a report that has since been replaced: nothing to word
 *   nothing      the report published no findings
 *   cached       already worded for this exact report and prompt: returned, nothing generated
 *   in-progress  another request holds the lease: nothing generated
 *   failed       a generation for this report failed or never settled: not retried on its own;
 *                the next change to the history gets a fresh attempt
 *   limit        the trader's daily allowance is spent
 *   reserve      none of the above: this request may generate, once
 */

import { interpretationVersion } from "./interpret.ts";
import { INSIGHTS_DAILY_LIMIT } from "./model.ts";
import type { StoredInsights } from "./stored.ts";
import type { InsightSummary, InsightWording } from "./types.ts";

export type WordingDecision =
  | { kind: "stale" }
  | { kind: "nothing" }
  | { kind: "cached"; items: Record<string, InsightWording>; summary: InsightSummary | null }
  | { kind: "in-progress" }
  | { kind: "failed" }
  | { kind: "limit" }
  | { kind: "reserve"; version: string };

export function decideWording(stored: StoredInsights | null, datasetVersion: string, usedToday: number, now: Date): WordingDecision {
  if (!stored || stored.report.datasetVersion !== datasetVersion) return { kind: "stale" };
  if (stored.report.insights.length === 0) return { kind: "nothing" };
  const version = interpretationVersion(stored.report);
  const current = stored.interpretation?.version === version ? stored.interpretation : null;
  if (current?.status === "ready") return { kind: "cached", items: current.items, summary: current.summary ?? null };
  if (current?.status === "pending") {
    return current.leaseUntil && Date.parse(current.leaseUntil) > now.getTime() ? { kind: "in-progress" } : { kind: "failed" };
  }
  if (current?.status === "failed") return { kind: "failed" };
  if (usedToday >= INSIGHTS_DAILY_LIMIT) return { kind: "limit" };
  return { kind: "reserve", version };
}
