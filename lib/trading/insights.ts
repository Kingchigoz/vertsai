import { ADHERENCE_VALUES, EXECUTION_VALUES, NO_FACTORS, REVIEW_FACTORS } from "./review.ts";
import { addMoney, money } from "./money.ts";
import { isTradingDay } from "./trading-day.ts";
import type { Adherence, ExecutionQuality, ReviewFactor } from "./review.ts";

/**
 * What is actually happening in the way a trader trades.
 *
 * ─── Facts, not findings ───────────────────────────────────────────────────────────
 *
 * Everything here is arithmetic over evidence the trader supplied. It produces counts,
 * sums and comparisons with their sample sizes attached, and it decides — deterministically
 * — which of those are strong enough to be worth showing. It does not phrase anything,
 * and nothing downstream is permitted to compute a statistic of its own.
 *
 * That separation is the point. A number that came from here can be reproduced, tested
 * and argued with; a number a language model arrived at cannot.
 *
 * ─── What it refuses to say ────────────────────────────────────────────────────────
 *
 * Two trades are not a pattern, a forty-to-three split is not a comparison, and a single
 * outsized trade is not a tendency. Each of those has a veto below, because the failure
 * this engine must avoid is not being uninformative — it is telling a trader something
 * confident and wrong about their own discipline.
 */

/* ────────────────────────────────────────────────────────────── the window ───── */

/**
 * How much history one calculation reads.
 *
 * Operational, never semantic: no metric here is defined in terms of it, and changing it
 * changes how much evidence a fact rests on rather than what the fact means. Injected
 * everywhere so a test can set it to three.
 */
export const INSIGHTS_LIMITS = {
  /** Most recent trades read per account. The ceiling, not merely the default. */
  maxTrades: 400,
} as const;

/**
 * The number of trades a read is actually allowed to fetch.
 *
 * A caller may ask for less — a test wanting three, a caller that knows it needs a
 * shorter window — but not for more. The cap exists to bound what one page costs a
 * trader in Firestore reads, and a bound that any caller can raise by passing a bigger
 * number is not a bound at all.
 *
 * Anything that is not a positive whole number resolves to the ceiling rather than
 * throwing. Nothing here is a validated user input: a zero, a negative or a NaN reaching
 * this is a programming mistake, and failing a trader's Insights page over it would be
 * the worse of the two outcomes.
 */
export function resolveTradeLimit(requested?: number): number {
  if (requested === undefined) return INSIGHTS_LIMITS.maxTrades;
  if (!Number.isInteger(requested) || requested < 1) return INSIGHTS_LIMITS.maxTrades;
  return Math.min(requested, INSIGHTS_LIMITS.maxTrades);
}

/** What the evidence was drawn from, so a bounded answer can say that it is bounded. */
export interface EvidenceWindow {
  tradesRead: number;
  /** Every trade the account holds, counted separately and cheaply. */
  tradesTotal: number;
  /** True when the account holds more trades than were read. */
  truncated: boolean;
  oldestTradingDay: string | null;
  newestTradingDay: string | null;
}

export function evidenceWindow(
  tradingDays: readonly string[],
  tradesTotal: number,
): EvidenceWindow {
  const sorted = tradingDays.filter(isTradingDay).sort();
  return {
    tradesRead: tradingDays.length,
    tradesTotal,
    truncated: tradesTotal > tradingDays.length,
    oldestTradingDay: sorted[0] ?? null,
    newestTradingDay: sorted[sorted.length - 1] ?? null,
  };
}

/* ────────────────────────────────────────────────────────── the record's shape ───── */

/**
 * One calendar month of the window, counted.
 *
 * ─── A census, and deliberately nothing more ───────────────────────────────────────
 *
 * This says how much trading the window holds and how much of it was reviewed, month by
 * month. It says nothing whatever about whether the trader is improving. That distinction
 * is the whole reason this is allowed to exist without an evidence tier behind it: a
 * count of rows is not a claim about a person, in exactly the way "the most recent 400 of
 * 1,204 trades" is not a claim about a person.
 *
 * Nothing downstream may compare two of these and call the difference a trend. Twenty
 * reviewed trades in March against twenty-six in April is noise wearing a shape, and the
 * floors in EVIDENCE exist precisely because differences that size mean nothing. If
 * Vertsai is ever to say a trader's discipline is changing, it needs its own eligibility
 * rules, its own vetoes and its own tests — not a line drawn between two census figures.
 */
export interface ActivityPeriod {
  /** "2026-03", from the trading day the account keeps in its own timezone. */
  month: string;
  /** Trades from the window that fall in this month. */
  trades: number;
  /** How many of those carry a review. Never more than `trades`. */
  reviewed: number;
}

/** The month a trading day belongs to, or null where the day is not a day. */
function monthOf(tradingDay: string): string | null {
  return isTradingDay(tradingDay) ? tradingDay.slice(0, 7) : null;
}

/** The month after this one, so a gap in the record can be drawn as a gap. */
function nextMonth(month: string): string {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7));
  return index === 12
    ? `${year + 1}-01`
    : `${year}-${String(index + 1).padStart(2, "0")}`;
}

/**
 * The window's months, oldest first, with the quiet ones kept.
 *
 * ─── Why empty months are filled in ────────────────────────────────────────────────
 *
 * A trader who traded in January and again in June did not trade for four months, and
 * that is a fact about their record worth seeing. Listing only the months that hold
 * trades would put January and June side by side and draw a continuous run, which is a
 * shape the record does not have — the one way a census can end up lying.
 *
 * ─── Trades with no readable day ───────────────────────────────────────────────────
 *
 * Placed nowhere. A trade whose stored trading day is not a day cannot be put in time,
 * and putting it in the nearest month would invent the one fact this function is for.
 * It still counts everywhere else it counts; only its position is unknown, so only its
 * position is withheld.
 */
export function activityPeriods(
  reviewed: readonly ReviewedTrade[],
  counted: readonly CountedTrade[],
): ActivityPeriod[] {
  const months = new Map<string, { trades: number; reviewed: number }>();

  const place = (tradingDay: string, wasReviewed: boolean) => {
    const month = monthOf(tradingDay);
    if (month === null) return;
    const entry = months.get(month) ?? { trades: 0, reviewed: 0 };
    entry.trades += 1;
    if (wasReviewed) entry.reviewed += 1;
    months.set(month, entry);
  };

  for (const trade of reviewed) place(trade.tradingDay, true);
  for (const trade of counted) place(trade.tradingDay, false);

  if (months.size === 0) return [];

  const present = [...months.keys()].sort();
  const last = present[present.length - 1]!;

  const periods: ActivityPeriod[] = [];
  for (let month = present[0]!; ; month = nextMonth(month)) {
    const entry = months.get(month) ?? { trades: 0, reviewed: 0 };
    periods.push({ month, trades: entry.trades, reviewed: entry.reviewed });
    if (month === last) break;
  }

  return periods;
}

/* ───────────────────────────────────────────────────────────── the evidence ───── */

/**
 * One reviewed trade, reduced to what an insight can be built from.
 *
 * Three pieces of evidence, each readable or not on its own. A trade whose stored money
 * cannot be trusted still carries what the trader said about their execution, and a
 * review whose factor answer contradicts itself still carries its adherence. Corruption
 * in one answer is not a reason to discard the others, and it is never a reason to read
 * an answer as something the trader did not say.
 */
export interface ReviewedTrade {
  tradeId: string;
  accountId: string;
  /** Null where the stored currency is not a currency. No money may be read from it. */
  currency: string | null;
  /** Null where the stored result is not a safe integer number of minor units. */
  netPnlMinor: number | null;
  tradingDay: string;
  adherence: Adherence;
  execution: ExecutionQuality;
  /**
   * Null where the stored answer contradicts itself — "none" alongside a named factor —
   * or otherwise cannot be read. Distinct from an empty list, which is a trader who
   * named nothing.
   */
  factors: readonly ReviewFactor[] | null;
  /**
   * The setup this answer may be attributed to, or null where it may not be.
   * Resolved by setupProvenance(); this module never guesses it.
   */
  attributableSetupId: string | null;
}

/** A trade with no review, which counts for coverage and nothing else. */
export interface CountedTrade {
  tradeId: string;
  tradingDay: string;
}

/* ──────────────────────────────────────────────────────────────── counting ───── */

export type Tally<K extends string> = Record<K, number>;

function tally<K extends string>(keys: readonly K[]): Tally<K> {
  return Object.fromEntries(keys.map((key) => [key, 0])) as Tally<K>;
}

export interface Rate {
  /** The numerator's share of the denominator, or null when nothing was counted. */
  value: number | null;
  of: number;
  count: number;
}

export function rate(count: number, of: number): Rate {
  return { value: of === 0 ? null : count / of, of, count };
}

/* ────────────────────────────────────────────────────────── unitless facts ───── */

/**
 * The counts that carry no money, and may therefore span accounts.
 *
 * A rate is a ratio of counts. It has no currency and no capital kind, so adherence
 * across an evaluation and a cash account is a coherent question in a way that adding
 * their profits is not.
 */
export interface QualityFacts {
  reviewed: number;
  trades: number;
  /** Reviewed trades over every trade counted. */
  coverage: Rate;
  adherence: Tally<Adherence>;
  /** Yes over all three. Partly is not followed. */
  adherenceRate: Rate;
  execution: Tally<ExecutionQuality>;
  cleanRate: Rate;
  /** How many reviewed trades named each factor. "none" counted like any other answer. */
  factors: Tally<ReviewFactor>;
  /**
   * How many reviews contributed a readable factor answer, which is the denominator the
   * counts above are actually over. Below `reviewed` when a stored answer contradicted
   * itself, so a factor's frequency is never quoted against a total that never answered.
   */
  factorsRead: number;
}

export function qualityFacts(
  reviewed: readonly ReviewedTrade[],
  tradesCounted: number,
): QualityFacts {
  const adherence = tally(ADHERENCE_VALUES);
  const execution = tally(EXECUTION_VALUES);
  const factors = tally(REVIEW_FACTORS.map((factor) => factor.id));

  let factorsRead = 0;

  for (const trade of reviewed) {
    adherence[trade.adherence] += 1;
    execution[trade.execution] += 1;

    /*
     * A contradictory answer contributes nothing rather than contributing its readable
     * half. "None, and also hesitation" is not weak evidence of hesitation; it is a
     * stored answer that cannot be what the trader chose, and counting the part of it
     * that happens to parse would turn a data fault into a behavioural observation.
     */
    if (trade.factors === null) continue;
    factorsRead += 1;
    for (const factor of trade.factors) factors[factor] += 1;
  }

  return {
    reviewed: reviewed.length,
    trades: tradesCounted,
    coverage: rate(reviewed.length, tradesCounted),
    adherence,
    /*
     * Strict: Partly is not followed. It stays its own count above, because "almost"
     * is a different thing from "no" and flattening them would lose the distinction
     * the question was asked to capture.
     */
    adherenceRate: rate(adherence.yes, reviewed.length),
    execution,
    cleanRate: rate(execution.clean, reviewed.length),
    factors,
    factorsRead,
  };
}

/**
 * Whether a stored factor answer is one the review domain could have produced.
 *
 * "None" means nothing else affected the trade, so it cannot sit beside something that
 * did — the same rule validateReviewInput() enforces when a trader answers, applied here
 * to what was actually persisted.
 */
export function isCoherentFactorSet(factors: readonly ReviewFactor[]): boolean {
  if (new Set(factors).size !== factors.length) return false;
  return !(factors.includes(NO_FACTORS) && factors.length > 1);
}

/* ───────────────────────────────────────────────────────────── money facts ───── */

/**
 * ─── Which trades carry money here ─────────────────────────────────────────────────
 *
 * `netPnlMinor` is the trade engine's own realized result: gross, less every fee,
 * derived from the fills that actually closed. A trade still open contributes whatever
 * it has realized so far and nothing for the part still running, because there is no
 * such figure to contribute — Vertsai never marks a position to market.
 *
 * Status is therefore deliberately not consulted. An open trade is not excluded and not
 * treated specially; it is counted on the same realized figure the account's own P&L,
 * balance and win rate are built from. Filtering it out here would make Insights
 * disagree with the number on the account page, which is the one place these figures
 * must never differ.
 */

/** One side of a money comparison. */
export interface MoneyGroup {
  label: string;
  n: number;
  /** Realized P&L for the group, in minor units. */
  netPnlMinor: number;
  /** Total absolute movement — the denominator concentration is measured against. */
  grossAbsMinor: number;
  wins: number;
  losses: number;
  /** The single largest absolute result in the group. */
  largestAbsMinor: number;
}

export interface MoneyComparison {
  id: string;
  currency: string;
  left: MoneyGroup;
  right: MoneyGroup;
}

/**
 * Why no money comparison can be offered, when none can.
 *
 * Four different situations, deliberately not one. "Nobody has reviewed anything yet" is
 * something a trader can act on; "these accounts are in different currencies" is a fact
 * about their setup; "a stored figure is corrupt" is an operational fault somebody should
 * hear about. Returning the same empty answer for all of them would leave whatever draws
 * this unable to say anything true about which it is.
 */
export type MoneyUnavailable =
  | "no-reviews"
  | "mixed-currency"
  | "out-of-safe-range"
  /** A persisted amount or currency could not be read. Not the same as having none. */
  | "unreadable-evidence";

export type MoneyComparisonsResult =
  | { state: "available"; comparisons: MoneyComparison[] }
  | { state: "unavailable"; reason: MoneyUnavailable };

/**
 * Sums a group through the money model rather than around it.
 *
 * Every addition goes through addMoney(), which refuses a total that leaves the safe
 * integer range instead of returning a number that has quietly stopped being exact. A
 * group that cannot be summed exactly returns null and takes its whole comparison with
 * it: a wrong figure about a trader's money is worse than no figure, and there is no
 * third option that is honest.
 */
function group(
  label: string,
  currency: string,
  trades: readonly ReviewedTrade[],
): MoneyGroup | null {
  try {
    let net = money(0, currency);
    let gross = money(0, currency);
    let wins = 0;
    let losses = 0;
    let largestAbsMinor = 0;

    for (const trade of trades) {
      const amount = money(trade.netPnlMinor ?? Number.NaN, currency);
      net = addMoney(net, amount);
      gross = addMoney(gross, money(Math.abs(amount.minor), currency));
      if (amount.minor > 0) wins += 1;
      if (amount.minor < 0) losses += 1;
      largestAbsMinor = Math.max(largestAbsMinor, Math.abs(amount.minor));
    }

    return {
      label,
      n: trades.length,
      netPnlMinor: net.minor,
      grossAbsMinor: gross.minor,
      wins,
      losses,
      largestAbsMinor,
    };
  } catch {
    return null;
  }
}

/**
 * Money comparisons, within one currency only.
 *
 * The caller has already scoped these to a single account, so one currency is expected —
 * but it is checked rather than assumed, because summing two currencies into one figure
 * is the kind of wrong that looks right on a page.
 *
 * Refusal is a state rather than an empty list. "There is nothing to compare" and "these
 * cannot be compared" are different answers, and a caller that cannot tell them apart
 * will eventually present one as the other.
 */
export function moneyComparisons(reviewed: readonly ReviewedTrade[]): MoneyComparisonsResult {
  if (reviewed.length === 0) return { state: "unavailable", reason: "no-reviews" };

  /*
   * One unreadable amount refuses the whole comparison rather than quietly leaving that
   * trade out. A total computed from the trades that happened to parse is not a smaller
   * true answer — it is a different, wrong one, presented with the same confidence.
   */
  if (reviewed.some((trade) => trade.netPnlMinor === null || trade.currency === null)) {
    return { state: "unavailable", reason: "unreadable-evidence" };
  }

  const currencies = new Set(reviewed.map((trade) => trade.currency));
  if (currencies.size !== 1) return { state: "unavailable", reason: "mixed-currency" };
  const currency = [...currencies][0]!;

  const sides = {
    followed: group("Followed", currency, reviewed.filter((t) => t.adherence === "yes")),
    notFollowed: group("Not followed", currency, reviewed.filter((t) => t.adherence === "no")),
    clean: group("Clean", currency, reviewed.filter((t) => t.execution === "clean")),
    notClean: group("Not clean", currency, reviewed.filter((t) => t.execution !== "clean")),
  };

  if (Object.values(sides).some((side) => side === null)) {
    return { state: "unavailable", reason: "out-of-safe-range" };
  }

  return {
    state: "available",
    comparisons: [
      {
        id: "adherence-money",
        currency,
        /*
         * Yes against No, with Partly deliberately in neither. A binary money comparison
         * needs two clean groups; putting "almost followed" on either side would answer a
         * question nobody asked.
         */
        left: sides.followed!,
        right: sides.notFollowed!,
      },
      {
        id: "execution-money",
        currency,
        left: sides.clean!,
        right: sides.notClean!,
      },
    ],
  };
}

/* ────────────────────────────────────────────────────────────── per setup ───── */

export interface SetupFacts {
  setupId: string;
  reviewed: number;
  adherence: Tally<Adherence>;
  adherenceRate: Rate;
}

/**
 * Adherence per setup, from attributable answers only.
 *
 * A trade reassigned from one setup to another keeps contributing to the setup it was
 * reviewed against and contributes nothing to the one it now names — the answer was
 * never about that. Answers whose context cannot be established contribute to neither.
 */
export function setupFacts(reviewed: readonly ReviewedTrade[]): SetupFacts[] {
  const bySetup = new Map<string, ReviewedTrade[]>();

  for (const trade of reviewed) {
    if (!trade.attributableSetupId) continue;
    const existing = bySetup.get(trade.attributableSetupId) ?? [];
    existing.push(trade);
    bySetup.set(trade.attributableSetupId, existing);
  }

  return [...bySetup.entries()]
    .map(([setupId, trades]) => {
      const adherence = tally(ADHERENCE_VALUES);
      for (const trade of trades) adherence[trade.adherence] += 1;
      return {
        setupId,
        reviewed: trades.length,
        adherence,
        adherenceRate: rate(adherence.yes, trades.length),
      };
    })
    .sort((a, b) => b.reviewed - a.reviewed || a.setupId.localeCompare(b.setupId));
}

/* ──────────────────────────────────────────────────────────────── evidence ───── */

export const EVIDENCE_TIERS = ["insufficient", "early", "meaningful", "strong"] as const;
export type EvidenceTier = (typeof EVIDENCE_TIERS)[number];

export type VetoReason =
  | "too-few-reviewed"
  | "group-too-small"
  | "groups-imbalanced"
  | "effect-too-small"
  | "outlier-dominates";

/**
 * The thresholds that keep a coincidence from being presented as a finding.
 *
 * Not a significance test. It is a product guardrail, and its job is to be boring: a
 * trader should never read a confident claim built on four trades, and should never read
 * one that evaporates when a single outsized trade is removed.
 */
export const EVIDENCE = {
  /** Reviewed trades needed before any comparison is considered at all. */
  minReviewed: { early: 20, meaningful: 30, strong: 50 },
  /** Observations needed on each side. */
  minGroup: { early: 5, meaningful: 8, strong: 15 },
  /** The smaller group as a share of the larger. */
  minBalance: 0.25,
  /** How far apart two win rates must be to be worth remarking on. */
  minWinRateGap: 0.1,
  /**
   * The largest share of a group's total movement one trade may account for.
   *
   * A half, and the half itself counts: at exactly this share one trade moved as much
   * money as every other trade on that side put together, and whatever the comparison
   * appears to show is a description of that trade rather than of how the trader trades. Deliberately a round, explainable number: it is
   * a product guardrail, not a statistic, and pretending to more precision than "one
   * trade was most of this" would be inventing rigour that is not there.
   */
  maxConcentration: 0.5,
} as const;

export interface Evidence {
  tier: EvidenceTier;
  vetoes: VetoReason[];
  /** The win-rate gap between the two groups, left minus right. */
  effect: number | null;
}

function winRateOf(side: MoneyGroup): number | null {
  const decided = side.wins + side.losses;
  return decided === 0 ? null : side.wins / decided;
}

/**
 * The share of a group's total money movement that one trade accounts for.
 *
 * Null where the question has no meaning: a group of one is trivially all of itself, and
 * a group in which nothing moved has no share to take. Kept as a fact on its own so a
 * suppressed comparison can still say why it was suppressed, and so the figure survives
 * a veto rather than disappearing with it.
 */
export function concentrationOf(side: MoneyGroup): number | null {
  if (side.n < 2 || side.grossAbsMinor <= 0) return null;
  return side.largestAbsMinor / side.grossAbsMinor;
}

/**
 * How much a comparison may be leaned on, and every reason it may not.
 *
 * Vetoes are collected rather than short-circuited: a caller that suppresses a finding
 * should be able to say which guardrail stopped it, and a test should be able to assert
 * that the right one fired.
 */
export function assessEvidence(
  comparison: MoneyComparison,
  reviewedTotal: number,
): Evidence {
  const vetoes: VetoReason[] = [];
  const { left, right } = comparison;

  const smaller = Math.min(left.n, right.n);
  const larger = Math.max(left.n, right.n);

  if (reviewedTotal < EVIDENCE.minReviewed.early) vetoes.push("too-few-reviewed");
  if (smaller < EVIDENCE.minGroup.early) vetoes.push("group-too-small");
  if (larger > 0 && smaller / larger < EVIDENCE.minBalance) vetoes.push("groups-imbalanced");

  const leftRate = winRateOf(left);
  const rightRate = winRateOf(right);
  const effect = leftRate === null || rightRate === null ? null : leftRate - rightRate;

  if (effect === null || Math.abs(effect) < EVIDENCE.minWinRateGap) {
    vetoes.push("effect-too-small");
  }

  /*
   * One trade must not be the finding. Measured against the group's gross movement
   * rather than its net: a side holding +10,000 and -9,900 has a net of 100, and a
   * largest-over-net ratio would call that a hundredfold outlier when nothing unusual
   * happened. Gross cannot cancel, is bounded in [0, 1], and answers the question that
   * actually matters — how much of what happened here was one trade.
   */
  for (const side of [left, right]) {
    const share = concentrationOf(side);
    if (share !== null && share >= EVIDENCE.maxConcentration) {
      vetoes.push("outlier-dominates");
      break;
    }
  }

  return { tier: tierFor(reviewedTotal, smaller, vetoes), vetoes, effect };
}

function tierFor(reviewed: number, smallest: number, vetoes: readonly VetoReason[]): EvidenceTier {
  if (vetoes.length > 0) return "insufficient";
  if (reviewed >= EVIDENCE.minReviewed.strong && smallest >= EVIDENCE.minGroup.strong) {
    return "strong";
  }
  if (reviewed >= EVIDENCE.minReviewed.meaningful && smallest >= EVIDENCE.minGroup.meaningful) {
    return "meaningful";
  }
  return "early";
}

/* ───────────────────────────────────────────────────────────── the result ───── */

export interface AssessedComparison {
  comparison: MoneyComparison;
  evidence: Evidence;
}

export type AssessedMoney =
  | { state: "available"; comparisons: AssessedComparison[] }
  | { state: "unavailable"; reason: MoneyUnavailable };

export interface InsightFacts {
  window: EvidenceWindow;
  quality: QualityFacts;
  setups: SetupFacts[];
  money: AssessedMoney;
  /** The window's shape over time. A census of the record, never a claim about it. */
  activity: ActivityPeriod[];
}

/** Everything 4A produces, from evidence the caller has already scoped and read. */
export function buildInsightFacts(
  reviewed: readonly ReviewedTrade[],
  counted: readonly CountedTrade[],
  tradesTotal: number,
): InsightFacts {
  const days = [
    ...reviewed.map((trade) => trade.tradingDay),
    ...counted.map((trade) => trade.tradingDay),
  ];
  const tradesRead = reviewed.length + counted.length;

  const compared = moneyComparisons(reviewed);

  return {
    window: evidenceWindow(days, Math.max(tradesTotal, tradesRead)),
    quality: qualityFacts(reviewed, tradesRead),
    setups: setupFacts(reviewed),
    activity: activityPeriods(reviewed, counted),
    money:
      compared.state === "available"
        ? {
            state: "available",
            comparisons: compared.comparisons.map((comparison) => ({
              comparison,
              evidence: assessEvidence(comparison, reviewed.length),
            })),
          }
        : compared,
  };
}

/** Factors a trader actually named, most frequent first. "None" is not a factor. */
export function namedFactors(quality: QualityFacts): { factor: ReviewFactor; n: number }[] {
  return REVIEW_FACTORS.map((factor) => ({ factor: factor.id, n: quality.factors[factor.id] }))
    .filter((entry) => entry.n > 0 && entry.factor !== NO_FACTORS)
    .sort((a, b) => b.n - a.n || a.factor.localeCompare(b.factor));
}

/* ────────────────────────────────────────────────────────── cache identity ───── */

/**
 * Bumped when the meaning of anything above changes.
 *
 * The thresholds are folded into the key automatically, so retuning one cannot serve a
 * figure computed under the old one. This covers what a fingerprint cannot: a changed
 * formula, a changed veto, a changed definition of a rate. Forgetting to bump it is the
 * one way a stale answer can survive a deployment, which is why it sits directly beneath
 * the things it describes rather than in a config file.
 */
export const INSIGHTS_CONFIG_VERSION = 2;

/**
 * The identity of one computed answer.
 *
 * Built as JSON rather than joined with colons: an id containing the separator would
 * otherwise let two different scopes agree on one key, and a cache that confuses two
 * accounts is worse than no cache. JSON escapes and delimits every part, so the encoding
 * is injective — distinct inputs cannot produce the same string.
 *
 * Every input the answer depends on is present: who asked, which account, both mutation
 * domains, how much history was read, and the semantics it was computed under.
 */
export function insightsKey(parts: {
  uid: string;
  accountId: string;
  tradeToken: string;
  reviewToken: string;
  maxTrades: number;
}): string {
  return JSON.stringify([
    "insights",
    INSIGHTS_CONFIG_VERSION,
    parts.uid,
    parts.accountId,
    parts.tradeToken,
    parts.reviewToken,
    parts.maxTrades,
    EVIDENCE,
  ]);
}
