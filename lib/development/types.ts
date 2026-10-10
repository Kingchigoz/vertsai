/**
 * What a Development focus is, as data.
 *
 * Development is Vertsai's improvement loop: the trader works on one observable behaviour at a
 * time, Vertsai records where they started (the baseline) and then follows every later situation
 * in which they had the chance to show it. It is its own system, separate from Insights (which
 * discovers) and Coach (which converses). Insights can hand it a finding; Coach can be handed a
 * focus. Neither computes anything for it, and it computes nothing for them.
 *
 *   directive     what qualifies as a focus, and the thresholds progress is judged by (directive.ts)
 *   evaluators    the deterministic rules that turn trades into qualifying situations (evaluators/)
 *   orchestrator  proposing a focus, and deciding when and how its progress changed (orchestrator.ts)
 *   store         the one document per focus, and the pointer to the current one (store.ts)
 *
 * Every figure below is computed by Vertsai from the trader's own trades. No language model is
 * involved anywhere in Development: its wording is deterministic, and interpretation is Coach's.
 */

export const FOCUS_FAMILIES = ["post-loss-reset", "session-limit", "time-window"] as const;
export type FocusFamily = (typeof FOCUS_FAMILIES)[number];

/**
 * The behaviour being worked on, with the parameters it is measured by. Each family has exactly
 * the parameters its evaluator reads; nothing about a rule is free text.
 */
export type FocusRule =
  /** After a losing trade closes, no new trade on that account opens within `minutes`. */
  | { family: "post-loss-reset"; minutes: number }
  /** A session (one account, one trading day) ends with at most `maxTrades` trades. */
  | { family: "session-limit"; maxTrades: number }
  /** On a day the trader trades, no trade opens from `hour`:00 to `hour + 1`:00 on the account's clock. */
  | { family: "time-window"; hour: number };

/**
 * Which accounts a focus follows. The ids are fixed when the focus starts, so its evidence never
 * changes underneath it because an account was added later. `kind` says how it was chosen: one
 * account, the accounts an Insight saw a pattern in, or the trader's accounts as a whole.
 */
export interface FocusScope {
  kind: "account" | "accounts" | "trader";
  accountIds: string[];
}

/** Where a focus came from. An Insight's own words are kept as they were, so "Based on" never drifts. */
export type FocusSource =
  | { kind: "manual" }
  | {
      kind: "insight";
      /** The Insight's id in its report, and the report's scope key (lib/insights/version scopeKey). */
      insightId: string;
      scopeKey: string;
      /** Its stable key (detector, subject, polarity) — what "already working on this" is matched by. */
      key: string;
      detector: string;
      title: string;
      observation: string;
      /** When Insights published it. */
      generatedAt: string;
    };

/** One qualifying situation: a moment the trader had the chance to show the behaviour. */
export interface Situation {
  /** Stable across evaluations while the trades it rests on are unchanged. */
  key: string;
  accountId: string;
  /** The instant the situation begins: a loss closing, or a session's first trade opening. */
  anchor: string;
  /** The trading day it belongs to, on its account's clock. */
  day: string;
  status: "followed" | "missed" | "pending";
  /** The trades it rests on, oldest first. Bounded by the rule (a session's trades, a loss and the next trade). */
  tradeIds: string[];
  /** Family-specific facts, all computed: the minutes until the next trade, a session's trade count. */
  detail: SituationDetail;
}

export type SituationDetail =
  | { family: "post-loss-reset"; lossTradeId: string; nextTradeId: string | null; gapMinutes: number | null }
  | { family: "session-limit"; trades: number }
  | { family: "time-window"; trades: number; inWindow: number };

/** How many of a set of situations followed the focus. `rate` is null when there are none. */
export interface Tally {
  situations: number;
  followed: number;
  rate: number | null;
}

/**
 * Where the trader started: the most recent resolved situations before the focus began, recorded
 * once at activation and never recomputed silently. `keys` lets a later evaluation see exactly
 * which of them have changed if older history is edited, deleted or imported.
 */
export interface Baseline extends Tally {
  status: "set" | "insufficient";
  /** The first and last situation's trading day, or null with none. */
  from: string | null;
  to: string | null;
  computedAt: string;
  /** Each baseline situation's key and whether it followed: at most DIRECTIVE.baselineWindow. */
  keys: { k: string; f: boolean }[];
  /** Situations still unresolved at activation (a session in progress): counted on neither side. */
  excluded: string[];
  /** Set when the trader chose to re-record their starting point after history changed. */
  resetAt?: string;
}

/** A tracked situation as stored: enough to redraw the strip and carry it past the read window. */
export interface StoredOutcome {
  k: string;
  a: string;
  acc: string;
  day: string;
  f: boolean;
}

/**
 * The outcomes of the trades a focus concerns, split by whether the focus was followed: context
 * only, never how progress is judged. Money is kept per currency and never added across them.
 */
export interface OutcomeGroup {
  label: string;
  trades: number;
  wins: number;
  losses: number;
  winRate: number | null;
  /** Net result in minor units per currency, only for trades whose result is known. */
  net: Record<string, number>;
}

export interface OutcomeContext {
  followed: OutcomeGroup;
  missed: OutcomeGroup;
  /** Trades in these groups whose result is not known yet: counted, not guessed. */
  unknownResults: number;
}

export const LIFECYCLE = ["active", "paused", "completed", "set-aside"] as const;
export type Lifecycle = (typeof LIFECYCLE)[number];

/**
 * What the evidence says right now, derived by the orchestrator. Never stored as the trader's
 * choice; it is recomputed whenever the evidence changes.
 *
 *   building          fewer tracked situations than a verdict needs
 *   tracking          enough evidence, but no starting point to compare with
 *   improving         clearly more often than at the start
 *   steady            close to where they started
 *   below-start       clearly less often than at the start
 *   baseline-changed  older history changed enough that the comparison no longer holds
 *   scope-unavailable none of the focus's accounts is the trader's any more
 */
export type Progress = "building" | "tracking" | "improving" | "steady" | "below-start" | "baseline-changed" | "scope-unavailable";

/** Why Vertsai suggests the trader look at the focus again. It never completes one by itself. */
export type ReviewReason = "improved" | "held" | "no-change" | "below-start";

export interface Review {
  reason: ReviewReason;
  /** When it was first suggested for this reason. */
  since: string;
}

export interface BaselineCheck {
  /**
   *   same       the starting point's situations are exactly as recorded
   *   drift      a few changed; disclosed, comparison still holds
   *   changed    too many changed; progress is not compared until the trader decides
   *   unchecked  the read window does not reach back that far
   */
  status: "same" | "drift" | "changed" | "unchecked";
  differing: number;
  /** The rate those situations show now, when checked. */
  currentRate: number | null;
}

export interface Checkpoint {
  at: string;
  progress: Progress;
  situations: number;
  followed: number;
}

export interface Evaluation {
  engine: number;
  /** What it was computed from (orchestrator evaluationKey): unchanged key, unchanged evaluation. */
  version: string;
  evaluatedAt: string;
  /** Bumped only when something the trader would see changed: the stamp Coach conversations key on. */
  revision: number;
  progress: Progress;
  /** Every resolved tracked situation since the focus began, pauses excluded. */
  tracked: Tally;
  /** The latest DIRECTIVE.recentWindow of them. */
  recent: Tally;
  /** Situations that began but cannot be judged yet (a session still in progress). */
  pending: number;
  /** tracked.rate minus the baseline rate, and the two-proportion p-value; null without both. */
  change: number | null;
  p: number | null;
  review: Review | null;
  /** Tracked outcomes, oldest first, at most DIRECTIVE.outcomesKept. */
  outcomes: StoredOutcome[];
  /**
   * Tracked situations no longer in `outcomes` (older than the kept ones, or before the read
   * window of an account with a long history), per account, still counted in `tracked`.
   */
  carried: Record<string, { situations: number; followed: number; until: string }>;
  outcome: OutcomeContext | null;
  baselineCheck: BaselineCheck;
  /** When a pending situation resolves even if no trade changes; re-evaluated then. */
  pendingUntil: string | null;
  /** Accounts in the focus's scope that are no longer the trader's. */
  accountsMissing: string[];
  /** Losses whose result is unknown, or similar: situations Vertsai could not judge. */
  unjudged: number;
  /** The tracked tally before the latest change, for "what changed". */
  previous: { at: string; situations: number; followed: number } | null;
  checkpoints: Checkpoint[];
}

export interface Focus {
  id: string;
  engine: number;
  status: Lifecycle;
  rule: FocusRule;
  scope: FocusScope;
  source: FocusSource;
  createdAt: string;
  /** Tracking starts here: situations anchored before it belong to the baseline. */
  activatedAt: string;
  /** When it was completed or set aside. */
  endedAt: string | null;
  /** Periods the trader paused it: situations inside them are not counted. */
  pauses: { from: string; to: string | null }[];
  baseline: Baseline;
  evaluation: Evaluation | null;
  /** Tracked situations at which the trader chose to keep going after a review; none suggested again for a while. */
  reviewDismissedAt: number | null;
  /** Optimistic concurrency for lifecycle changes. */
  revision: number;
}
