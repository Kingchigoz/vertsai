/**
 * What every evaluator shares: the context it runs in, what it returns, and how the outcomes of
 * the trades a focus concerns are tallied.
 *
 * An evaluator decides what a qualifying situation is for its family and whether the focus was
 * followed in it. It returns structured facts, never prose: the orchestrator judges progress from
 * them, and the view words them.
 */

import type { DevAccount, DevTrade } from "../trades.ts";
import type { FocusRule, OutcomeContext, OutcomeGroup, Situation } from "../types.ts";

export interface EvaluatorContext {
  /** Every trade of the focus's accounts that was read, oldest first by opening time. */
  trades: readonly DevTrade[];
  accounts: ReadonlyMap<string, DevAccount>;
  now: Date;
}

export interface EvaluatorResult {
  /** Every situation found in the trades read, oldest first by anchor. */
  situations: Situation[];
  /** Situations Vertsai could not judge (a loss whose result is unknown is not known to be a loss). */
  unjudged: number;
  /** The earliest moment a pending situation resolves with no new trade, or null. */
  pendingUntil: string | null;
}

export interface Evaluator<R extends FocusRule = FocusRule> {
  family: R["family"];
  situations(rule: R, ctx: EvaluatorContext): EvaluatorResult;
  /** The outcomes of the trades the given situations concern, split by followed and missed. Context only. */
  outcome(rule: R, situations: readonly Situation[], ctx: EvaluatorContext): OutcomeContext;
}

export function emptyGroup(label: string): OutcomeGroup {
  return { label, trades: 0, wins: 0, losses: 0, winRate: null, net: {} };
}

/** Adds one trade to a group. Returns false when its result is unknown (an open trade, or no result yet). */
export function addTrade(group: OutcomeGroup, trade: DevTrade): boolean {
  if (trade.status !== "closed" || trade.netPnlMinor === null) return false;
  group.trades += 1;
  if (trade.netPnlMinor > 0) group.wins += 1;
  else if (trade.netPnlMinor < 0) group.losses += 1;
  group.net[trade.currency] = (group.net[trade.currency] ?? 0) + trade.netPnlMinor;
  return true;
}

export function finish(group: OutcomeGroup): OutcomeGroup {
  const decided = group.wins + group.losses;
  return { ...group, winRate: decided > 0 ? group.wins / decided : null };
}

export const byAnchor = (a: Situation, b: Situation) => a.anchor.localeCompare(b.anchor) || a.key.localeCompare(b.key);

export function earliest(a: string | null, b: string | null): string | null {
  if (a === null) return b;
  if (b === null) return a;
  return a < b ? a : b;
}
