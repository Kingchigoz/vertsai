/**
 * When a focus's evaluation is still current, and what a proposal promised.
 *
 * An evaluation is a pure function of: the engine (DEVELOPMENT_ENGINE_VERSION), the focus itself
 * (its rule, scope, activation, pauses and starting point, all covered by its revision), the
 * accounts' clocks (timezone and day boundary decide sessions and hours), the trades (summarised
 * by a fingerprint cheap enough to take on every visit) and the clock, but only where a situation
 * is still pending. So an unchanged history is never re-read: the stored evaluation is shown as it
 * is until a trade changes or a pending situation's moment passes (`pendingUntil`).
 */

import { createHash } from "node:crypto";

import { DEVELOPMENT_ENGINE_VERSION } from "./directive.ts";
import type { Baseline, Focus, FocusRule, FocusScope } from "./types.ts";

export interface TradesFingerprint {
  count: number;
  /** Sum of every trade's revision: any edit bumps one. */
  revisions: number;
  /** Sum of every trade's net result: any economic change moves it. */
  net: number;
  /** The most recent updatedAt: any new trade carries a later one. */
  latest: string | null;
  /** Trades with a known result: a result arriving or going changes it. */
  known: number;
}

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 24);

export function evaluationKey(input: {
  focus: Pick<Focus, "id" | "revision">;
  fingerprint: TradesFingerprint;
  accounts: readonly { id: string; timezone: string; dayBoundaryMinutes: number }[];
}): string {
  return hash([
    DEVELOPMENT_ENGINE_VERSION,
    input.focus.id,
    input.focus.revision,
    [input.fingerprint.count, input.fingerprint.revisions, input.fingerprint.net, input.fingerprint.latest, input.fingerprint.known],
    [...input.accounts].map((a) => [a.id, a.timezone, a.dayBoundaryMinutes]).sort(),
  ]);
}

/** Whether a running focus needs evaluating now. A completed or set-aside focus keeps its last evaluation. */
export function needsEvaluation(focus: Pick<Focus, "status" | "evaluation">, key: string, now: Date): boolean {
  if (focus.status !== "active" && focus.status !== "paused") return false;
  const e = focus.evaluation;
  if (!e || e.engine !== DEVELOPMENT_ENGINE_VERSION || e.version !== key) return true;
  return e.pendingUntil !== null && now.toISOString() >= e.pendingUntil;
}

/**
 * What a proposal promised the trader: the rule, the accounts and the exact starting point. The
 * confirmation is refused if it would record anything else, so what is stored is what they saw.
 */
export function proposalBasis(input: { rule: FocusRule; scope: FocusScope; baseline: Pick<Baseline, "keys" | "status"> }): string {
  return hash([input.rule, [...input.scope.accountIds].sort(), input.baseline.status, input.baseline.keys]);
}
