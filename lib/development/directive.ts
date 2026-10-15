/**
 * The Development directive: what qualifies as a development focus, and how progress on one is
 * judged, as rules Vertsai can check.
 *
 * A focus must be:
 *
 *   observable    a behaviour visible in the trade records themselves (when a trade opened, how
 *                 many a session held), never a state of mind: no fear, greed, revenge or
 *                 discipline, because nothing Vertsai records could support those words
 *   measurable    one of the families below, with fixed parameters an evaluator reads
 *   situational   judged per qualifying situation (a loss, a session), never per calendar day, so
 *                 a day with no loss is not counted as a day the trader "reset well"
 *   baselined     compared with where the trader started, recorded once and never moved quietly
 *   honest        no target Vertsai cannot defend: progress is the change from the trader's own
 *                 start, and a verdict needs enough situations and a difference unlikely to be noise
 *   behavioural   results are context only; short-term P&L never decides whether behaviour changed
 *
 * Prop-firm rules are deliberately absent. Development works the same for personal, funded,
 * evaluation and any future account type, because it follows how the trader trades.
 *
 * ─── Why only three families ─────────────────────────────────────────────────────────
 *
 * Each is a behaviour the records show directly and the trader can choose to do differently:
 * waiting after a loss (open and close times), stopping a session (trades per account per trading
 * day) and keeping an hour clear (opening time on the account's own clock). Weekday, symbol and
 * direction findings say where results differ, not what to do differently. Setup links measure
 * journalling as much as adherence. Day and loss-size focuses would need a money threshold Vertsai
 * would have to invent. Those stay out until there is evidence that can carry them.
 */

import type { FocusFamily, FocusRule } from "./types.ts";

/** Bumped whenever an evaluator, threshold or classification changes what an evaluation would say. */
export const DEVELOPMENT_ENGINE_VERSION = 1;

export const DIRECTIVE = {
  /** The baseline: at most this many resolved situations before the focus began, the latest ones. */
  baselineWindow: 30,
  /** Fewer than this and there is no starting point to compare against. */
  minBaseline: 8,
  /** Tracked situations a verdict (improving, steady, below) needs. */
  minTracked: 6,
  /** The latest situations "recently" covers, and that a review's change must also hold over. */
  recentWindow: 10,
  /** Smallest change from the starting rate that counts as a change at all (fraction). */
  minChange: 0.15,
  /** Two-proportion test: below this, the change is unlikely to be chance. */
  pChange: 0.1,
  /** Tracked situations before a review is suggested, by reason. */
  reviewImproved: 15,
  reviewHeld: 15,
  reviewBelow: 15,
  reviewNoChange: 30,
  /** "Held": a starting rate this high has little room to improve; holding it is the work. */
  heldFrom: 0.8,
  /** After "keep going", no review is suggested again until this many more situations. */
  reviewSnooze: 10,
  /** Tracked outcomes stored per focus; older ones are carried as a count. */
  outcomesKept: 400,
  /** Status changes kept for "how it has gone". */
  checkpointsKept: 24,
  /** Pause periods kept. A focus paused more often than this is better set aside. */
  pausesKept: 20,
  /** Trades read per account per evaluation: the latest ones. Bounded, whatever the history holds. */
  maxTradesPerAccount: 1000,
  /** Accounts a trader-wide focus follows at most. */
  maxAccounts: 20,
  /** A baseline whose situations changed by more than this share, or whose rate moved by minChange, no longer holds. */
  maxBaselineDrift: 0.2,
  /** While a session may still be in progress, re-evaluate at most this often. */
  pendingRecheckMs: 60 * 60_000,
} as const;

/** The reset after a loss: the same ten minutes Insights reports ("opened within 10 minutes of the loss"). */
export const RESET_MINUTES = 10;

/** Session limits a trader may choose when starting one by hand. */
export const SESSION_LIMITS = [2, 3, 4, 5] as const;

/** A rule exactly as an evaluator can read it, or null. Untrusted input (a form, a stored document) goes through here. */
export function readRule(raw: unknown): FocusRule | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  switch (data.family) {
    case "post-loss-reset":
      return data.minutes === RESET_MINUTES ? { family: "post-loss-reset", minutes: RESET_MINUTES } : null;
    case "session-limit":
      return typeof data.maxTrades === "number" && Number.isInteger(data.maxTrades) && data.maxTrades >= 1 && data.maxTrades <= 10
        ? { family: "session-limit", maxTrades: data.maxTrades }
        : null;
    case "time-window":
      return typeof data.hour === "number" && Number.isInteger(data.hour) && data.hour >= 0 && data.hour <= 23 ? { family: "time-window", hour: data.hour } : null;
    default:
      return null;
  }
}

/**
 * Families a trader may start without an Insight. Since King's decision (2026-10-14, Development
 * brief section 9) the hour habit is choosable by hand too; the start page offers Insights'
 * suggested hour first when there is one.
 */
export const MANUAL_FAMILIES: readonly FocusFamily[] = ["post-loss-reset", "session-limit", "time-window"];
/** The hours the start page offers for keeping an hour clear by hand (an Insight may suggest any). */
export const MANUAL_HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16] as const;

export const ruleKey = (rule: FocusRule): string =>
  rule.family === "post-loss-reset" ? `reset-${rule.minutes}` : rule.family === "session-limit" ? `limit-${rule.maxTrades}` : `hour-${rule.hour}`;
