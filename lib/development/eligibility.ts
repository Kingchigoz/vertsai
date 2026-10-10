/**
 * Which Insights can become a development focus, and exactly which one.
 *
 * Not every Insight is something to work on. One can become a focus only when Development can say
 * precisely what behaviour it would follow, what counts as a situation, and how progress would be
 * measured from the records. Today that is three findings, each in its "worth a look" form:
 *
 *   the trade after a loss is where results slip   → reset after a loss (the ten minutes Insights reports)
 *   results fade after the third trade of the day  → keep sessions to that many trades
 *   an hour that is the hardest of the day         → keep that hour clear
 *
 * Everything else (weekdays, symbols, setups, direction, streaks, loss concentration, recent
 * shifts, and every strength) says where results differ, not a behaviour to change, so it gets no
 * "Work on this" rather than a misleading one.
 *
 * Pure and dependency-free, so the Insights page can ask it what to draw without knowing anything
 * else about Development.
 */

import { RESET_MINUTES } from "./directive.ts";
import type { FocusRule } from "./types.ts";

/** The fields of a published Insight this reads: a structural subset of lib/insights/types Insight. */
export interface InsightLike {
  id: string;
  key: string;
  detector: string;
  polarity: string;
  origin?: { kind: "trader" } | { kind: "account"; accountId: string } | { kind: "accounts"; accountIds: string[]; of?: number };
}

export type InsightEligibility =
  | {
      eligible: true;
      rule: FocusRule;
      /** Where the focus would apply: the Insight's own account(s), or the trader as a whole (resolved by the caller). */
      scope: { kind: "account"; accountIds: [string] } | { kind: "accounts"; accountIds: string[] } | { kind: "trader" };
    }
  | { eligible: false };

const NO: InsightEligibility = { eligible: false };

function ruleOf(insight: InsightLike): FocusRule | null {
  if (insight.polarity !== "opportunity") return null;
  const subject = insight.key.split(":")[1] ?? "";
  switch (insight.detector) {
    case "behaviour.after-loss":
      return subject === "next-trade" ? { family: "post-loss-reset", minutes: RESET_MINUTES } : null;
    case "behaviour.session-depth": {
      const depth = Number(subject);
      return Number.isInteger(depth) && depth >= 1 && depth <= 10 ? { family: "session-limit", maxTrades: depth } : null;
    }
    case "timing.hour": {
      const hour = Number(subject);
      return /^\d{1,2}$/u.test(subject) && hour >= 0 && hour <= 23 ? { family: "time-window", hour } : null;
    }
    default:
      return null;
  }
}

/**
 * `reportScope` is the scope of the report the Insight was published in: in one account's view
 * every finding is about that account, whatever its origin says.
 */
export function insightEligibility(insight: InsightLike, reportScope: { kind: "all" } | { kind: "account"; accountId: string }): InsightEligibility {
  const rule = ruleOf(insight);
  if (!rule) return NO;
  if (reportScope.kind === "account") return { eligible: true, rule, scope: { kind: "account", accountIds: [reportScope.accountId] } };
  const origin = insight.origin ?? { kind: "trader" as const };
  if (origin.kind === "account") return { eligible: true, rule, scope: { kind: "account", accountIds: [origin.accountId] } };
  if (origin.kind === "accounts") return origin.accountIds.length ? { eligible: true, rule, scope: { kind: "accounts", accountIds: [...origin.accountIds] } } : NO;
  return { eligible: true, rule, scope: { kind: "trader" } };
}
