import { INSIGHTS_LIMITS, rate, type Rate } from "./insights.ts";
import { NO_FACTORS, REVIEW_FACTORS, isReviewFactor } from "./review.ts";
import { computeTradingDay } from "./trading-day.ts";
import type { Adherence, ExecutionQuality, ReviewFactor } from "./review.ts";

/**
 * What a trader is deliberately working on, and whether the record since says it moved.
 *
 * ─── Why this exists at all, given Insights ────────────────────────────────────────
 *
 * Insights is stateless. It recomputes from a bounded window on every load and it
 * deliberately refuses to compare two periods — `activityPeriods` says so outright: a
 * difference between two census figures is noise wearing a shape, and Vertsai would need
 * "its own eligibility rules, its own vetoes and its own tests" before it could call one
 * a change.
 *
 * This is that. The reason a before-and-after becomes legitimate here and nowhere else is
 * that the trader supplies the boundary. A commitment made at a moment in time is not an
 * arbitrary split of the record; it is a real event with a stated hypothesis, and it is
 * the only thing in this product that licenses the comparison.
 *
 * ─── What this module may not do ───────────────────────────────────────────────────
 *
 * No money. Not a P&L, not a currency, not a win rate — not in a type, not in a measure,
 * not in a stored field. Every measure here is a ratio of counts, which is the one kind
 * of figure that stays coherent across accounts of different currencies and capital
 * kinds. That is also the whole reason a Development may be trader-wide when Insights
 * cannot be.
 *
 * It also decides nothing about a person. It counts answers the trader gave and reports
 * the counts with their denominators. Whether a behaviour has changed is a reading of
 * those counts; whether it matters is the trader's.
 */

/* ──────────────────────────────────────────────────────────────── the record ───── */

export const DEVELOPMENT_STATES = ["active", "completed", "retired"] as const;
export type DevelopmentState = (typeof DEVELOPMENT_STATES)[number];

/**
 * What Vertsai counts, when it counts anything.
 *
 * ─── Three, and deliberately no fourth ─────────────────────────────────────────────
 *
 * Adherence and execution are the two questions every review answers, and a factor is
 * the trader's own word for what was going on. All three are readable from one review
 * document with nothing else in hand, which is what makes the delta below exact.
 *
 * A setup-scoped measure is the obvious fourth and is deliberately absent. Attribution to
 * a setup runs through `setupProvenance`, where a review with no recorded context
 * resolves against the trade's *current* link — so reassigning a trade could move a
 * historical hit. That is solvable, and it is not solved here; a measure that is
 * occasionally wrong about the past would undermine the one thing this module is for.
 *
 * ─── Direction is derived, never stored ────────────────────────────────────────────
 *
 * A stored "desired" field is a field that can disagree with the kind beside it. It is
 * computed from the kind instead, which cannot drift.
 */
export type Measure =
  | { kind: "factor"; factor: ReviewFactor }
  | { kind: "adherence" }
  | { kind: "execution" };

export const MEASURE_KINDS = ["factor", "adherence", "execution"] as const;
export type MeasureKind = (typeof MEASURE_KINDS)[number];

/** Which way a trader is trying to move a measure. Read from the kind, not from a field. */
export type Direction = "more" | "less";

export function directionOf(measure: Measure): Direction {
  return measure.kind === "factor" ? "less" : "more";
}

/**
 * The factors a Development may be built on.
 *
 * "None" is excluded. It is not a behaviour — it is the assertion that no other factor
 * applied — so "work on having more of it" is not a thing a trader can practise, and its
 * direction would be the opposite of every other factor's. Leaving it out is what keeps
 * `directionOf` a total function of the kind.
 */
export const MEASURABLE_FACTORS: readonly ReviewFactor[] = REVIEW_FACTORS.map(
  (factor) => factor.id,
).filter((factor) => factor !== NO_FACTORS);

export function isMeasurableFactor(value: unknown): value is ReviewFactor {
  return isReviewFactor(value) && value !== NO_FACTORS;
}

/**
 * Which accounts a Development counts.
 *
 * Trader-wide by default, because a behaviour belongs to the person rather than to one of
 * their accounts. That is only coherent because every measure here is a rate: Phase 4A
 * makes the same argument for its own unitless counts, and refuses it for money.
 */
export type DevelopmentScope =
  | { kind: "all" }
  | { kind: "account"; accountId: string };

/**
 * Where a Development came from, and what stood behind it at the time.
 *
 * ─── Why the evidence is frozen onto the record ────────────────────────────────────
 *
 * A trader looking at a finished Development a year from now should be able to tell
 * whether they chose it or Vertsai raised it, and if Vertsai raised it, what the record
 * was saying at the moment it did. Insights is a live reading of a moving window: by then
 * it will say something else, and re-deriving the justification would answer a different
 * question than the one that was actually asked.
 *
 * ─── Why there is no money in it ───────────────────────────────────────────────────
 *
 * Counts and shares only. A Development is about process, and a figure in currency stored
 * on one would be the first crack in that — the place a later feature would reach for when
 * it wanted to rank a trader's commitments by what they were worth.
 */
export type DevelopmentOrigin =
  | { kind: "declared" }
  | { kind: "proposed"; evidence: ProposalEvidence };

/**
 * What the record said when Vertsai raised it, kept exactly as it was.
 *
 * Every figure here is a count or a share of counts. `policyVersion` is stored so a record
 * stays legible after the thresholds move: without it, a Development proposed under one
 * policy would be read years later against another and appear to have been raised on
 * evidence that would not qualify today.
 */
export interface ProposalEvidence {
  /** The measure this became, as the proposal was identified. */
  measureKey: string;
  /** Where the evidence was read. Kept whatever scope the trader then chose. */
  originAccountId: string;
  observations: number;
  occurrences: number;
  tradingDays: number;
  weeks: number;
  occurrenceWeeks: number;
  oldestTradingDay: string | null;
  newestTradingDay: string | null;
  /** True where the account held more trades than the reading was allowed to read. */
  truncated: boolean;
  proposedAt: string;
  acceptedAt: string;
  policyVersion: number;
}

/**
 * What the baseline was drawn from, kept with the baseline itself.
 *
 * A frozen figure with no account of what produced it is a number nobody can argue with
 * later. This is the same instinct as `scopeSentence` in Insights — a bounded answer has
 * to be able to say that it is bounded — except that here it is frozen alongside the
 * figure, because the window it describes will not exist again.
 */
export interface BaselineWindow {
  tradesRead: number;
  reviewsRead: number;
  /** True when more trades sat before the boundary than the bound allowed. */
  truncated: boolean;
  oldestTradingDay: string | null;
  newestTradingDay: string | null;
  /** The per-account cut the read actually used, so it can be reproduced. */
  boundaries: readonly { accountId: string; boundaryDay: string }[];
}

/**
 * What the record said at the moment the trader committed.
 *
 * ─── Frozen, and never recomputed ──────────────────────────────────────────────────
 *
 * Insights answers "what does my record say now". This answers "what did the record say
 * when I committed". Both are true; they are different questions, and they are allowed to
 * disagree. A review edited today for a trade dated before the boundary moves the first
 * and must never move the second — the precedent is `freezeSetup`, frozen for the same
 * reason: the one question the relationship exists to answer is what was true at the time.
 *
 * `insufficient` is a first-class outcome rather than an absence. A trader may commit to
 * something with almost no measurable history behind it, and that is a legitimate place
 * to start rather than a failure to qualify.
 */
export type Baseline =
  | {
      state: "measured";
      hits: number;
      of: number;
      window: BaselineWindow;
      capturedAt: string;
    }
  | { state: "insufficient"; of: number; window: BaselineWindow; capturedAt: string };

/**
 * The running count since the boundary.
 *
 * ─── Why a counter and not a query ─────────────────────────────────────────────────
 *
 * A windowed query — the shape Insights uses — cannot honestly measure a window that
 * outgrows its own cap. Six months in, a four-hundred-trade limit would silently truncate
 * the "since" figure and the comparison would quietly stop meaning what it says. A counter
 * is exact at any age and costs one document read instead of eight hundred.
 *
 * `seq` is what a rebuild checks before it publishes. The generation alone cannot serve:
 * an ordinary delta leaves it untouched, so a rebuild that watched only the generation
 * would overwrite work that landed while it was scanning.
 */
export interface DevelopmentCounters {
  generation: string;
  /** Monotonic. Every applied delta increments it. */
  seq: number;
  reviewsSince: number;
  hitsSince: number;
  /**
   * Set when a delta could not be applied without producing something that is not a
   * count. It is a record that this aggregate is not to be believed until a rebuild has
   * put it right — the reading vetoes on it rather than showing the figures anyway.
   */
  stale: boolean;
}

export interface Development {
  /** Stable for the life of the record, and referenced by field rather than by path. */
  id: string;
  /** The trader's own words. The one field that stays editable while active. */
  title: string;
  origin: DevelopmentOrigin;
  /** Null for a Development Vertsai cannot honestly measure. Never a proxy. */
  measure: Measure | null;
  scope: DevelopmentScope;
  /**
   * The exact instant of the commitment.
   *
   * Not a trading day. A trading day is only definable against an account's timezone and
   * boundary, and a Development may span accounts that disagree about which day it is —
   * a futures desk rolling at 17:00 Chicago and a London book at midnight genuinely do.
   * The instant is frozen and each account's cut is derived from it.
   */
  startedAt: string;
  baseline: Baseline | null;
  counters: DevelopmentCounters | null;
  state: DevelopmentState;
  closedAt: string | null;
  closingNote: string | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
}

/** What a Development is claimed to be measuring, or that it is not measured at all. */
export function isMeasured(development: Pick<Development, "measure">): boolean {
  return development.measure !== null;
}

/**
 * The fields that stop being editable the moment a Development begins.
 *
 * Every one of them defines what the counters *mean*. Changing any would silently
 * reinterpret an aggregate that has already been accumulated — which is exactly the
 * failure `FROZEN_AFTER_FIRST_TRADE` exists to prevent on an account, for exactly the
 * same reason: it does not update history, it reinterprets it.
 *
 * `title` is absent on purpose. It is the trader's own words about the same commitment
 * and carries no arithmetic.
 */
export const FROZEN_WHILE_ACTIVE = [
  "startedAt",
  "measure",
  "scope",
  "baseline",
] as const satisfies readonly (keyof Development)[];

/* ──────────────────────────────────────────────────────────── the boundary ───── */

/** An account, reduced to what deciding a boundary needs. */
export interface BoundaryAccount {
  id: string;
  timezone: string;
  dayBoundaryMinutes: number;
}

/**
 * The trading day a Development's boundary falls on, for one account.
 *
 * Derived rather than stored, and stable because it is: `FROZEN_AFTER_FIRST_TRADE`
 * already freezes an account's timezone and boundary once it owns a trade, so for every
 * account that can contribute evidence the answer cannot change. Deriving also covers an
 * account created after the Development began, which a frozen map could not.
 */
export function boundaryDay(startedAt: string, account: BoundaryAccount): string {
  return computeTradingDay(startedAt, account.timezone, account.dayBoundaryMinutes);
}

/** Whether a scope admits an account at all. */
export function scopeAdmits(scope: DevelopmentScope, accountId: string): boolean {
  return scope.kind === "all" || scope.accountId === accountId;
}

/* ─────────────────────────────────────────────────────────────── the delta ───── */

/** A review, reduced to what a measure can read, plus the trade facts that place it. */
export interface ReviewFacts {
  accountId: string;
  tradingDay: string;
  adherence: Adherence;
  execution: ExecutionQuality;
  /** Null where the stored answer contradicts itself. Counted as naming nothing. */
  factors: readonly ReviewFactor[] | null;
}

/** A review as it stood, with the cut that applies to its own account. */
export interface PlacedReview {
  facts: ReviewFacts;
  boundaryDay: string;
}

/**
 * Whether a measure is satisfied by one review.
 *
 * A factor answer that could not be read names nothing — the same posture `qualityFacts`
 * takes, and for the same reason: half of a contradictory answer is a data fault, not a
 * weaker version of what the trader said.
 */
export function isHit(measure: Measure, facts: ReviewFacts): boolean {
  switch (measure.kind) {
    case "factor":
      return facts.factors !== null && facts.factors.includes(measure.factor);
    case "adherence":
      return facts.adherence === "yes";
    case "execution":
      return facts.execution === "clean";
  }
}

/**
 * Whether a review counts toward a Development at all.
 *
 * The boundary is compared against the trade's own trading day, never against when the
 * review happened to be written. That is what makes a historical import invisible: a
 * trade dated before the commitment is evidence about a period the trader was not
 * practising in, however recently somebody typed it up.
 */
export function countsToward(
  scope: DevelopmentScope,
  placed: PlacedReview,
): boolean {
  return (
    scopeAdmits(scope, placed.facts.accountId) &&
    placed.facts.tradingDay >= placed.boundaryDay
  );
}

export interface CounterDelta {
  reviews: number;
  hits: number;
}

export const NO_DELTA: CounterDelta = { reviews: 0, hits: 0 };

export function isNoDelta(delta: CounterDelta): boolean {
  return delta.reviews === 0 && delta.hits === 0;
}

/**
 * What one write does to the counters.
 *
 * ─── One function, every case ──────────────────────────────────────────────────────
 *
 * Create, edit and delete are the same arithmetic on different arguments, and so are
 * every variation underneath them: a factor added or removed, an adherence or execution
 * answer changed, a trade edited onto a different day, a trade moved between accounts, a
 * trade deleted from under its review. Each is a `before` and an `after`, either of which
 * may be absent, and the difference between what they contributed is the delta.
 *
 * Writing it once is the point. Three write paths that each decided for themselves what
 * counted would eventually disagree, and a counter that disagrees with itself is worse
 * than no counter — it is a wrong figure a trader has no way to check.
 */
export function developmentDelta(
  measure: Measure,
  scope: DevelopmentScope,
  before: PlacedReview | null,
  after: PlacedReview | null,
): CounterDelta {
  const wasIn = before !== null && countsToward(scope, before);
  const isIn = after !== null && countsToward(scope, after);

  const wasHit = wasIn && isHit(measure, before!.facts);
  const nowHit = isIn && isHit(measure, after!.facts);

  return {
    reviews: (isIn ? 1 : 0) - (wasIn ? 1 : 0),
    hits: (nowHit ? 1 : 0) - (wasHit ? 1 : 0),
  };
}

/** The counters a delta produces, or null where the result would not be a count. */
export function applyDelta(
  counters: DevelopmentCounters,
  delta: CounterDelta,
): DevelopmentCounters | null {
  const reviewsSince = counters.reviewsSince + delta.reviews;
  const hitsSince = counters.hitsSince + delta.hits;
  const seq = counters.seq + 1;

  /*
   * A counter that has gone negative, or where hits exceed the reviews they are drawn
   * from, is not a smaller truth — it is a broken aggregate, and continuing to add to it
   * would bury the fault under later writes. Refusing returns the caller to the rebuild,
   * which is the only thing that can put it right.
   */
  if (
    !Number.isSafeInteger(reviewsSince) ||
    !Number.isSafeInteger(hitsSince) ||
    !Number.isSafeInteger(seq) ||
    reviewsSince < 0 ||
    hitsSince < 0 ||
    hitsSince > reviewsSince
  ) {
    return null;
  }

  /*
   * The mark is carried, never cleared. A delta that happens to apply cleanly says nothing
   * about the counts it is being added to: an aggregate already known to disagree with the
   * reviews beneath it is just as wrong one review later. Clearing it here would mean the
   * next ordinary save quietly restored a broken figure to full confidence, which is worse
   * than never having marked it. Only a rebuild, which recounts from the reviews
   * themselves, is entitled to say the count is sound.
   */
  return { generation: counters.generation, seq, reviewsSince, hitsSince, stale: counters.stale };
}

/**
 * The same counters, marked as not to be believed.
 *
 * A refused delta is a fault that has already happened: the aggregate disagrees with the
 * reviews it claims to summarise, and no further arithmetic can discover by how much. The
 * figures are left exactly as they were rather than zeroed, because a rebuild will replace
 * them wholesale and a trader who looks in the meantime should see the record's own
 * account of itself, not a number this code invented to fill the gap.
 *
 * `seq` still advances, so a rebuild that was already scanning when this landed can tell
 * that something moved beneath it and will not publish over the top.
 */
export function staleCounters(counters: DevelopmentCounters): DevelopmentCounters {
  return { ...counters, seq: counters.seq + 1, stale: true };
}

export function emptyCounters(generation: string): DevelopmentCounters {
  return { generation, seq: 0, reviewsSince: 0, hitsSince: 0, stale: false };
}

/* ────────────────────────────────────────────────────────── what may be said ───── */

/**
 * The floors a before-and-after has to clear before Vertsai will remark on it.
 *
 * Development's own, not Insights'. They govern a different comparison — the same
 * population at two times, rather than two populations at one time — and borrowing
 * constants would tie two thresholds together that have no reason to move together.
 *
 * Deliberately round numbers. This is a product guardrail, not a significance test, and
 * its job is to be boring: a trader should never be told their behaviour changed on the
 * strength of nine reviews.
 */
export const DEVELOPMENT_EVIDENCE = {
  /** Reviews since the boundary before anything at all is said about movement. */
  minSince: 20,
  /** Reviews in the baseline before it may serve as a "before". */
  minBaseline: 20,
  /** The smaller window as a share of the larger. */
  minBalance: 0.25,
  /** How far the two rates must be apart to be worth remarking on. */
  minChange: 0.1,
} as const;

export type DevelopmentVeto =
  | "no-measure"
  | "too-few-since"
  | "no-baseline"
  | "baseline-too-thin"
  | "windows-imbalanced"
  | "change-too-small"
  | "counters-stale";

/**
 * What the record since the commitment supports, and every reason it supports nothing.
 *
 * Vetoes are collected rather than short-circuited, so whatever draws this can say which
 * guardrail stopped it and a test can assert that the right one fired. There is no tier
 * and no grade: the strongest thing this returns is that two rates are far enough apart
 * to be worth a trader's attention, with both denominators attached.
 *
 * Nothing here declares a trader improved, fixed or failed. Movement in a measure is a
 * fact about counts; what it means is theirs.
 */
export interface DevelopmentReading {
  /** The rate since the boundary, or null when nothing has been counted. */
  since: Rate;
  /** The frozen rate at the boundary, or null when there is no usable baseline. */
  before: Rate | null;
  /** since − before, in shares. Null unless both sides are readable. */
  change: number | null;
  direction: Direction;
  /** True only when every floor is cleared and the change is worth remarking on. */
  remarkable: boolean;
  vetoes: DevelopmentVeto[];
}

export function readDevelopment(
  development: Pick<Development, "measure" | "baseline" | "counters">,
): DevelopmentReading | null {
  const { measure, baseline, counters } = development;

  /* An unmeasured Development has no reading, and inventing one is the whole trap. */
  if (measure === null || counters === null) return null;

  const vetoes: DevelopmentVeto[] = [];
  const since = rate(counters.hitsSince, counters.reviewsSince);

  const before =
    baseline !== null && baseline.state === "measured"
      ? rate(baseline.hits, baseline.of)
      : null;

  /*
   * A known-broken aggregate is refused outright, and it is the one veto that stops the
   * rest from being collected.
   *
   * Every other veto here says "there is not yet enough to say", and saying several of
   * those at once is informative. This one says the figures on the left are wrong, and a
   * change computed from a wrong figure is not a weaker claim than a right one — it is a
   * number that looks exactly like evidence and is not. So `change` is withheld rather
   * than computed, and no other reason is offered beside a reason that supersedes them.
   *
   * `before` survives: the baseline was frozen at the boundary and no delta can have
   * touched it, so it remains the one thing here still known to be true.
   */
  if (counters.stale) {
    return {
      since,
      before,
      change: null,
      direction: directionOf(measure),
      remarkable: false,
      vetoes: ["counters-stale"],
    };
  }

  if (counters.reviewsSince < DEVELOPMENT_EVIDENCE.minSince) vetoes.push("too-few-since");

  if (baseline === null) vetoes.push("no-baseline");
  else if (baseline.state === "insufficient") vetoes.push("baseline-too-thin");

  const smaller = before === null ? 0 : Math.min(before.of, since.of);
  const larger = before === null ? 0 : Math.max(before.of, since.of);
  if (before !== null && larger > 0 && smaller / larger < DEVELOPMENT_EVIDENCE.minBalance) {
    vetoes.push("windows-imbalanced");
  }

  const change =
    before === null || before.value === null || since.value === null
      ? null
      : since.value - before.value;

  if (change === null || Math.abs(change) < DEVELOPMENT_EVIDENCE.minChange) {
    vetoes.push("change-too-small");
  }

  return {
    since,
    before,
    change,
    direction: directionOf(measure),
    remarkable: vetoes.length === 0,
    vetoes,
  };
}

/* ───────────────────────────────────────────────────────────── the baseline ───── */

/**
 * How many trades the baseline is allowed to read.
 *
 * Insights' own ceiling, reused rather than reinvented. It is already the bound a trader
 * has been shown once — "the most recent 400 of 1,240" — and a second number meaning the
 * same thing in a different place is how two ideas of "enough history" drift apart.
 */
export const BASELINE_TRADES = INSIGHTS_LIMITS.maxTrades;

/** One trade from the baseline read, with the review that may or may not exist for it. */
export interface BaselineCandidate {
  accountId: string;
  tradingDay: string;
  facts: ReviewFacts | null;
}

/**
 * The frozen baseline, from a bounded read that has already happened.
 *
 * Pure so that the cut, the counting and the floor can be argued with in a test rather
 * than through a database. `truncated` is passed in rather than inferred: only the caller
 * knows whether the query came back at its limit.
 */
export function buildBaseline(
  measure: Measure,
  scope: DevelopmentScope,
  candidates: readonly BaselineCandidate[],
  boundaries: readonly { accountId: string; boundaryDay: string }[],
  truncated: boolean,
  capturedAt: string,
): Baseline {
  const cut = new Map(boundaries.map((entry) => [entry.accountId, entry.boundaryDay]));

  const before = candidates.filter((candidate) => {
    if (!scopeAdmits(scope, candidate.accountId)) return false;
    const day = cut.get(candidate.accountId);
    /* An account with no derivable cut contributes nothing rather than everything. */
    return day !== undefined && candidate.tradingDay < day;
  });

  const reviewed = before.filter((candidate) => candidate.facts !== null);
  const days = before.map((candidate) => candidate.tradingDay).sort();

  const window: BaselineWindow = {
    tradesRead: before.length,
    reviewsRead: reviewed.length,
    truncated,
    oldestTradingDay: days[0] ?? null,
    newestTradingDay: days[days.length - 1] ?? null,
    boundaries: [...boundaries],
  };

  if (reviewed.length < DEVELOPMENT_EVIDENCE.minBaseline) {
    return { state: "insufficient", of: reviewed.length, window, capturedAt };
  }

  return {
    state: "measured",
    hits: reviewed.filter((candidate) => isHit(measure, candidate.facts!)).length,
    of: reviewed.length,
    window,
    capturedAt,
  };
}

/* ────────────────────────────────────────────────────────────── validation ───── */

export const MAX_DEVELOPMENT_TITLE = 120;
export const MAX_CLOSING_NOTE = 1000;

export interface DevelopmentDraft {
  title: string;
  measure: Measure | null;
  scope: DevelopmentScope;
}

export type DevelopmentValidation =
  | { ok: true; draft: DevelopmentDraft }
  | { ok: false; message: string };

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/u;

/**
 * What a trader may declare.
 *
 * A title is required because the record is theirs and has to be readable a year later
 * in their own words. A measure is not: a Development Vertsai cannot honestly count is
 * still a Development, and refusing it would push traders toward whichever of the three
 * supported measures was nearest rather than the thing they actually meant to work on.
 */
export function validateDevelopmentDraft(input: {
  title: unknown;
  measure?: unknown;
  scope?: unknown;
}): DevelopmentValidation {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (title.length === 0) return { ok: false, message: "Say what you are working on." };
  if (title.length > MAX_DEVELOPMENT_TITLE) {
    return { ok: false, message: `Keep it under ${MAX_DEVELOPMENT_TITLE} characters.` };
  }

  const measure = parseMeasure(input.measure);
  if (measure === undefined) return { ok: false, message: "That is not a measure Vertsai supports." };

  const scope = parseScope(input.scope);
  if (scope === undefined) return { ok: false, message: "That is not an account Vertsai can scope to." };

  return { ok: true, draft: { title, measure, scope } };
}

/** `undefined` is a refusal; `null` is the legitimate "do not measure this". */
export function parseMeasure(value: unknown): Measure | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object") return undefined;

  const kind = (value as { kind?: unknown }).kind;
  if (kind === "adherence" || kind === "execution") return { kind };
  if (kind === "factor") {
    const factor = (value as { factor?: unknown }).factor;
    return isMeasurableFactor(factor) ? { kind: "factor", factor } : undefined;
  }
  return undefined;
}

export function parseScope(value: unknown): DevelopmentScope | undefined {
  if (value === null || value === undefined) return { kind: "all" };
  if (typeof value !== "object") return undefined;

  const kind = (value as { kind?: unknown }).kind;
  if (kind === "all") return { kind: "all" };
  if (kind === "account") {
    const accountId = (value as { accountId?: unknown }).accountId;
    return typeof accountId === "string" && SAFE_ID.test(accountId)
      ? { kind: "account", accountId }
      : undefined;
  }
  return undefined;
}

/** Whether an edit touches something that may not move while a Development is running. */
export function frozenFieldsTouched(
  existing: Development,
  next: Partial<Pick<Development, "startedAt" | "measure" | "scope" | "baseline">>,
): string[] {
  const touched: string[] = [];
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

  if (next.startedAt !== undefined && next.startedAt !== existing.startedAt) touched.push("startedAt");
  if (next.measure !== undefined && !same(next.measure, existing.measure)) touched.push("measure");
  if (next.scope !== undefined && !same(next.scope, existing.scope)) touched.push("scope");
  if (next.baseline !== undefined && !same(next.baseline, existing.baseline)) touched.push("baseline");

  return touched;
}
