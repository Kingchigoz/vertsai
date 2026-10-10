import type { OutcomeCoverage } from "../trading/financial-coverage.ts";

/**
 * What an Insight is, as data.
 *
 * Insights is Vertsai's proactive discovery system: it looks through a trader's own closed trades
 * for what they should know about (strengths, weaknesses, changes, patterns) and shows each one
 * with the evidence for it. It is separate from Coach: Coach converses, Insights discovers. They
 * share nothing but the trade records and generic utilities.
 *
 *   directive     what qualifies as an Insight (lib/insights/directive)
 *   orchestrator  which investigations run, and which findings survive (lib/insights/orchestrator)
 *   execution     the deterministic detectors that produce candidates (lib/insights/detectors)
 *   interpret     the optional language-model wording of findings that survived (lib/insights/interpret)
 *
 * Every figure below is computed by Vertsai. Prose fields are deterministic templates filled from
 * those figures; the model may later reword a title or a "why it matters", never a figure.
 */

export const INSIGHT_FAMILIES = ["performance-shift", "setup", "timing", "behaviour", "instrument", "consistency"] as const;
export type InsightFamily = (typeof INSIGHT_FAMILIES)[number];

export const FAMILY_LABELS: Record<InsightFamily, string> = {
  "performance-shift": "Performance shift",
  setup: "Setups",
  timing: "Timing",
  behaviour: "Behaviour",
  instrument: "Instruments",
  consistency: "Consistency",
};

/** A strength is something working; an opportunity is something that could. Never "weakness" on screen. */
export type Polarity = "strength" | "opportunity";
/** Whether a finding is about what is happening lately, or about the history as a whole. */
export type Horizon = "recent" | "history";
export type Confidence = "strong" | "moderate";

/** The money a scope's results may be stated in: one capital kind, one currency, or none at all. */
export interface MoneyBasis {
  capitalKind: "cash" | "funded" | "evaluation";
  currency: string;
}

export interface DateScope {
  /** Inclusive trading days, "YYYY-MM-DD". */
  from: string;
  to: string;
}

/** A group of trades as Vertsai measured it. Money fields are null when the scope has no money basis. */
export interface InsightGroup {
  label: string;
  trades: number;
  wins: number;
  losses: number;
  winRate: number | null;
  netMinor: number | null;
  avgMinor: number | null;
}

/** One display-ready fact, computed by Vertsai. */
export interface InsightFact {
  label: string;
  value: string;
}

export interface InsightEvidence {
  subject: InsightGroup;
  /** What the subject is measured against; null for findings that are not a comparison (a streak). */
  baseline: InsightGroup | null;
  facts: InsightFact[];
}

export interface InsightStatistics {
  metric: "win-rate" | "average-result" | "loss-share" | "streak";
  /** The difference or share the finding rests on, in the metric's own unit (fraction or minor units). */
  effect: number;
  /** Bonferroni-corrected p-value; null for findings that are counted rather than tested. */
  p: number | null;
  /** How many groups were examined to find this one. */
  tests: number;
  /** Whether the finding survives without the single largest trade. */
  robust: boolean;
}

export interface DayReference {
  accountId: string;
  tradingDay: string;
}

/**
 * The future "Work on this" path: an Insight can propose a Development focus. Only the proposal
 * exists today; nothing creates a focus from it until the Development system is built.
 */
export interface DevelopmentFocusProposal {
  kind: "development-focus";
  status: "not-available";
  insightKey: string;
  family: InsightFamily;
  /** Short, deterministic: what the trader would be working on ("Trades after your third of the day"). */
  focus: string;
  /** How progress would be measured, by the same metric the Insight was found with. */
  measure: InsightStatistics["metric"];
}

/**
 * A small, bounded series a finding can be drawn from, computed by the detector alongside its
 * figures. Only where a picture shows the finding better than numbers do: a shift is a curve that
 * bends, a run is a row of days, a concentration is a few bars taller than the rest. Comparisons
 * are drawn from their two groups and need none.
 */
export type InsightVisual =
  /** Cumulative result trade by trade (minor units, or wins minus losses), with the recent window starting at `split`. */
  | { kind: "curve"; points: number[]; split: number; unit: "money" | "count" }
  /** The latest trading days, oldest first, and whether each finished green. */
  | { kind: "days"; days: { day: string; green: boolean }[] }
  /** Losing days, largest first, as positive minor units; the first `emphasised` are the finding. */
  | { kind: "bars"; bars: { day: string; minor: number }[]; emphasised: number }
  /**
   * A comparison's two groups, trade by trade: each trade's result (minor units), or with no money
   * basis +1, 0 or -1 for won, flat or lost. At most SPREAD_MAX per group, sampled evenly.
   */
  | { kind: "spread"; subject: number[]; baseline: number[]; unit: "money" | "count" }
  /**
   * One pattern found separately in several accounts: each account's own two groups, on the
   * measure that account was judged on, in its own currency. Never added together.
   */
  | { kind: "accounts"; rows: AccountRow[] };

/** One account's side of a cross-account finding, exactly as that account's own run measured it. */
export interface AccountRow {
  accountId: string;
  metric: "win-rate" | "average-result";
  /** The currency of `subject` and `baseline` when the metric is money; null for a win rate. */
  currency: string | null;
  /** Average result in minor units, or a win rate 0..1. */
  subject: number;
  baseline: number;
  subjectTrades: number;
  baselineTrades: number;
}

/**
 * Where a published finding came from. In one account's view everything comes from that account.
 * In All accounts a finding is about the trader's trading as a whole, one account, or the same
 * pattern seen separately in several.
 */
export type InsightOrigin =
  | { kind: "trader" }
  | { kind: "account"; accountId: string }
  /** `of` is how many accounts had enough history for this check to run. */
  | { kind: "accounts"; accountIds: string[]; of: number };

/** What a detector returns: a finding with its evidence, before the directive has judged it. */
export interface InsightCandidate {
  /** Stable across dataset versions: same detector, same subject, same polarity, same key. */
  key: string;
  family: InsightFamily;
  detector: string;
  polarity: Polarity;
  horizon: Horizon;
  title: string;
  observation: string;
  whyItMatters: string;
  evidence: InsightEvidence;
  sample: { trades: number; baselineTrades: number; days: number };
  /** What the subject was compared with, in words, and over which dates when that differs. */
  comparison: { label: string; dates: DateScope | null } | null;
  statistics: InsightStatistics;
  /** 0..1, how large the effect is relative to what would matter; detectors decide the scale. */
  effectScore: number;
  dateScope: DateScope;
  references: { tradeIds: string[]; days: DayReference[] };
  /** Short subject phrase for a Development focus. */
  focus: string;
  /** What the finding can be drawn from, if anything beyond its two groups. */
  visual: InsightVisual | null;
}

/** A candidate the directive accepted and the orchestrator published. */
export interface Insight extends InsightCandidate {
  id: string;
  confidence: Confidence;
  importance: number;
  generatedAt: string;
  /** When this key was first published for this scope; earlier than generatedAt if it persisted. */
  firstSeenAt: string;
  workOn: DevelopmentFocusProposal;
  /** Where it was found. */
  origin: InsightOrigin;
  /** The money its own figures are stated in: its account's, the scope's, or none. */
  basis: MoneyBasis | null;
}

export type InsightScope = { kind: "all" } | { kind: "account"; accountId: string };

export type RejectionReason = "small-sample" | "not-significant" | "small-effect" | "outlier-driven" | "overlap" | "family-limit" | "capacity" | "account-limit" | "represented" | "one-account";

export interface Investigation {
  detector: string;
  family: InsightFamily;
  ran: boolean;
  /** Why it did not run, in plain words, when it did not. */
  skipped?: string;
  /**
   * Why, as a kind: the history is too short or thin for it, the money in view cannot be combined,
   * or ("financial") some analysed closed trades are still missing a result and it measures results.
   */
  need?: "history" | "money" | "financial";
  candidates: number;
}

/*
 * There is no report-wide "unavailable" for missing results: each check that measures results is
 * withheld on its own (Investigation.need "financial"), and the rest of Insights stays available.
 */
export type ReportStatus = "no-trades" | "insufficient-history" | "no-findings" | "ready";

export interface InsightsReport {
  engineVersion: number;
  /** Fingerprint of the records the report was computed from (lib/insights/version). */
  datasetVersion: string;
  scope: InsightScope;
  status: ReportStatus;
  generatedAt: string;
  /** The latest trading day analysed. Windows are anchored here, not to the clock. */
  asOf: string | null;
  coverage: {
    financialOutcomes?: OutcomeCoverage;
    trades: number;
    /** True when only the most recent INSIGHTS_TRADES_MAX closed trades were read. */
    truncated: boolean;
    accounts: number;
    days: number;
    from: string | null;
    to: string | null;
    money: MoneyBasis | null;
    /** Trades still open, which have no result and are not analysed. */
    openTrades: number;
    /** All accounts only: each account whose checks that measure results waited, and how many of its closed trades are missing one. */
    missingResults?: { accountId: string; trades: number }[];
  };
  /** How many more closed trades would let Insights begin; 0 once it can. */
  tradesNeeded: number;
  investigations: Investigation[];
  rejected: Partial<Record<RejectionReason, number>>;
  insights: Insight[];
}

/** One Insight's wording from the language model: why it matters, validated against its evidence. Never a title. */
export interface InsightWording {
  why: string;
}

/**
 * "What Vertsai sees": the model's few sentences connecting published findings, checked before it
 * is kept (lib/insights/interpret readSummary). Accounts appear in `text` only as {A}, {B}; their
 * ids are in `accounts`, and their names are put back on screen.
 */
export interface InsightSummary {
  text: string;
  /** The published findings it draws on, by id. */
  uses: string[];
  accounts: Record<string, string>;
}

export interface InsightsInterpretation {
  /** `${datasetVersion}:${engineVersion}:${promptVersion}` it was written for. */
  version: string;
  status: "ready" | "pending" | "failed";
  items: Record<string, InsightWording>;
  /** Null when not asked for (fewer than two findings), refused, or the generation failed. */
  summary?: InsightSummary | null;
  model: string | null;
  at: string;
  /** While pending: until when another request must not start a generation. */
  leaseUntil?: string;
  /** Which request reserved it, so only that request may settle it. */
  attempt?: string;
}
