import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  BASELINE_TRADES,
  DEVELOPMENT_EVIDENCE,
  FROZEN_WHILE_ACTIVE,
  MEASURABLE_FACTORS,
  MEASURE_KINDS,
  applyDelta,
  boundaryDay,
  buildBaseline,
  countsToward,
  developmentDelta,
  directionOf,
  emptyCounters,
  frozenFieldsTouched,
  isHit,
  isMeasurableFactor,
  isNoDelta,
  parseMeasure,
  parseScope,
  readDevelopment,
  scopeAdmits,
  staleCounters,
  validateDevelopmentDraft,
  type BaselineCandidate,
  type Development,
  type DevelopmentScope,
  type Measure,
  type PlacedReview,
  type ReviewFacts,
} from "../lib/trading/development.ts";
import { INSIGHTS_LIMITS } from "../lib/trading/insights.ts";
import { NO_FACTORS, REVIEW_FACTORS } from "../lib/trading/review.ts";

/*
 * Phase 5A — what a trader is working on, and whether the record since says it moved.
 *
 * Four things are under test here, and the second is the one that matters.
 *
 * That the delta is exact: one function decides what every write path does to the
 * counters, so a create, an edit, a deletion and a trade moved onto another day cannot
 * disagree about what counted.
 *
 * That the boundary is read from the trade's own trading day and never from when a review
 * was written — which is the whole of why a historical import cannot become evidence
 * about a period the trader was not practising in.
 *
 * That a frozen baseline is frozen, and that "not enough to say" is an outcome rather than
 * an absence.
 *
 * And that no money, no currency and no verdict about a person can reach any of it.
 */

const facts = (over: Partial<ReviewFacts> = {}): ReviewFacts => ({
  accountId: "acc-1",
  tradingDay: "2026-09-25",
  adherence: "yes",
  execution: "clean",
  factors: ["hesitation"],
  ...over,
});

const placed = (over: Partial<ReviewFacts> = {}, day = "2026-09-20"): PlacedReview => ({
  facts: facts(over),
  boundaryDay: day,
});

const ALL: DevelopmentScope = { kind: "all" };
const HESITATION: Measure = { kind: "factor", factor: "hesitation" };

/* ────────────────────────────────────────────────────────────── the measures ───── */

describe("what Vertsai will count", () => {
  it("supports three measures and no fourth", () => {
    assert.deepEqual([...MEASURE_KINDS], ["factor", "adherence", "execution"]);
  });

  /*
   * Setup-scoped measurement is deferred rather than rejected. It runs through
   * setupProvenance, where a review with no recorded context resolves against the trade's
   * current link — so reassigning a trade could move a historical hit. Until that is
   * handled to the same standard as the rest, there is no such measure to build on.
   */
  it("offers no setup-scoped measure to bind to", () => {
    assert.equal(parseMeasure({ kind: "setup-adherence", setupId: "s1" }), undefined);
    assert.equal(parseMeasure({ kind: "setup" }), undefined);
  });

  /*
   * "None" is the assertion that no other factor applied, not a behaviour. A trader cannot
   * practise having more of it, and its direction would run opposite to every other
   * factor's — which is what would stop directionOf being a total function of the kind.
   */
  it("excludes None from the factors a Development may be built on", () => {
    assert.equal(MEASURABLE_FACTORS.length, REVIEW_FACTORS.length - 1);
    assert.equal(MEASURABLE_FACTORS.includes(NO_FACTORS), false);
    assert.equal(isMeasurableFactor(NO_FACTORS), false);
    assert.equal(parseMeasure({ kind: "factor", factor: NO_FACTORS }), undefined);
    assert.deepEqual(parseMeasure({ kind: "factor", factor: "hesitation" }), HESITATION);
  });

  /* Derived from the kind, so a stored field can never disagree with the measure. */
  it("reads direction from the measure rather than from a field", () => {
    assert.equal(directionOf(HESITATION), "less");
    assert.equal(directionOf({ kind: "adherence" }), "more");
    assert.equal(directionOf({ kind: "execution" }), "more");
  });

  it("knows what satisfies each measure", () => {
    assert.equal(isHit(HESITATION, facts({ factors: ["hesitation", "fomo"] })), true);
    assert.equal(isHit(HESITATION, facts({ factors: ["fomo"] })), false);
    assert.equal(isHit({ kind: "adherence" }, facts({ adherence: "yes" })), true);
    for (const answer of ["partly", "no"] as const) {
      assert.equal(isHit({ kind: "adherence" }, facts({ adherence: answer })), false, answer);
    }
    assert.equal(isHit({ kind: "execution" }, facts({ execution: "clean" })), true);
    for (const answer of ["okay", "poor"] as const) {
      assert.equal(isHit({ kind: "execution" }, facts({ execution: answer })), false, answer);
    }
  });

  /*
   * A contradictory stored answer names nothing rather than contributing the half that
   * happens to parse — the same posture qualityFacts takes, for the same reason.
   */
  it("counts an unreadable factor answer as naming nothing", () => {
    assert.equal(isHit(HESITATION, facts({ factors: null })), false);
    assert.equal(isHit({ kind: "adherence" }, facts({ factors: null, adherence: "yes" })), true);
  });
});

/* ────────────────────────────────────────────────────────────── the boundary ───── */

describe("where a Development begins", () => {
  /*
   * A trading day is only definable against an account. A Development may span accounts
   * that genuinely disagree about which day it is, so the instant is frozen and each
   * account's cut is derived from it.
   */
  it("derives a different cut for accounts that keep different days", () => {
    const at = "2026-09-20T22:30:00.000Z";
    const london = boundaryDay(at, { id: "a", timezone: "Europe/London", dayBoundaryMinutes: 0 });
    const chicago = boundaryDay(at, { id: "b", timezone: "America/Chicago", dayBoundaryMinutes: 0 });
    const futures = boundaryDay(at, { id: "c", timezone: "America/Chicago", dayBoundaryMinutes: 17 * 60 });

    assert.equal(london, "2026-09-20", "23:30 London is still the 20th");
    assert.equal(chicago, "2026-09-20", "17:30 Chicago is still the 20th");
    assert.equal(futures, "2026-09-21", "past a 17:00 roll the session belongs to the 21st");
  });

  it("holds across a daylight-saving change", () => {
    const before = boundaryDay("2026-03-08T06:30:00.000Z", {
      id: "a", timezone: "America/New_York", dayBoundaryMinutes: 0,
    });
    const after = boundaryDay("2026-03-08T07:30:00.000Z", {
      id: "a", timezone: "America/New_York", dayBoundaryMinutes: 0,
    });
    assert.equal(before, "2026-03-08");
    assert.equal(after, "2026-03-08");
  });

  it("admits only the accounts its scope covers", () => {
    assert.equal(scopeAdmits(ALL, "anything"), true);
    assert.equal(scopeAdmits({ kind: "account", accountId: "acc-1" }, "acc-1"), true);
    assert.equal(scopeAdmits({ kind: "account", accountId: "acc-1" }, "acc-2"), false);
  });

  /* Inclusive: a trade on the boundary day is the first day of practising. */
  it("counts the boundary day itself as since", () => {
    assert.equal(countsToward(ALL, placed({ tradingDay: "2026-09-20" }, "2026-09-20")), true);
    assert.equal(countsToward(ALL, placed({ tradingDay: "2026-09-19" }, "2026-09-20")), false);
    assert.equal(countsToward(ALL, placed({ tradingDay: "2026-09-21" }, "2026-09-20")), true);
  });
});

/* ─────────────────────────────────────────────────────────────── the delta ───── */

describe("what one write does to the counters", () => {
  const delta = (before: PlacedReview | null, after: PlacedReview | null, scope: DevelopmentScope = ALL) =>
    developmentDelta(HESITATION, scope, before, after);

  it("counts a review created inside the window", () => {
    assert.deepEqual(delta(null, placed()), { reviews: 1, hits: 1 });
  });

  it("counts a review created that does not satisfy the measure", () => {
    assert.deepEqual(delta(null, placed({ factors: ["fomo"] })), { reviews: 1, hits: 0 });
  });

  it("removes what a deleted review contributed", () => {
    assert.deepEqual(delta(placed(), null), { reviews: -1, hits: -1 });
  });

  it("moves only the hit when a factor is added or removed", () => {
    assert.deepEqual(delta(placed({ factors: ["fomo"] }), placed()), { reviews: 0, hits: 1 });
    assert.deepEqual(delta(placed(), placed({ factors: ["fomo"] })), { reviews: 0, hits: -1 });
  });

  it("moves only the hit when adherence or execution changes", () => {
    const adherence = developmentDelta(
      { kind: "adherence" }, ALL,
      placed({ adherence: "no" }), placed({ adherence: "yes" }),
    );
    assert.deepEqual(adherence, { reviews: 0, hits: 1 });

    const execution = developmentDelta(
      { kind: "execution" }, ALL,
      placed({ execution: "clean" }), placed({ execution: "poor" }),
    );
    assert.deepEqual(execution, { reviews: 0, hits: -1 });
  });

  it("does nothing when an edit changes neither the window nor the measure", () => {
    assert.equal(isNoDelta(delta(placed(), placed())), true);
    assert.equal(
      isNoDelta(delta(placed({ execution: "okay" }), placed({ execution: "poor" }))),
      true,
      "a measure reads one answer and ignores the rest",
    );
  });

  /*
   * A trade's trading day is derived from its executions and reconciled on every read, so
   * an edit can move it across the boundary. The review path alone cannot see this.
   */
  it("takes a trade off the counters when an edit moves it before the boundary", () => {
    const inside = placed({ tradingDay: "2026-09-25" }, "2026-09-20");
    const outside = placed({ tradingDay: "2026-09-15" }, "2026-09-20");
    assert.deepEqual(delta(inside, outside), { reviews: -1, hits: -1 });
    assert.deepEqual(delta(outside, inside), { reviews: 1, hits: 1 });
  });

  it("takes a trade off the counters when an edit moves it out of scope", () => {
    const scope: DevelopmentScope = { kind: "account", accountId: "acc-1" };
    const here = placed({ accountId: "acc-1" });
    const elsewhere = placed({ accountId: "acc-2" });
    assert.deepEqual(delta(here, elsewhere, scope), { reviews: -1, hits: -1 });
    assert.deepEqual(delta(elsewhere, here, scope), { reviews: 1, hits: 1 });
    assert.equal(isNoDelta(delta(elsewhere, elsewhere, scope)), true);
  });

  /*
   * A trade dated before the commitment is evidence about a period the trader was not
   * practising in, however recently somebody typed it up. This is the whole of why a
   * historical import cannot become post-start evidence.
   */
  it("ignores a review written today about a trade dated before the boundary", () => {
    const august = placed({ tradingDay: "2026-08-04" }, "2026-09-20");
    assert.equal(isNoDelta(delta(null, august)), true);
    assert.equal(isNoDelta(delta(august, august)), true);
    assert.equal(isNoDelta(delta(august, null)), true);
  });

  it("does nothing at all when both sides are absent", () => {
    assert.equal(isNoDelta(delta(null, null)), true);
  });
});

describe("applying a delta", () => {
  it("advances the sequence on every application", () => {
    const applied = applyDelta(emptyCounters("g1"), { reviews: 1, hits: 1 });
    assert.deepEqual(applied, { generation: "g1", seq: 1, reviewsSince: 1, hitsSince: 1, stale: false });
  });

  it("keeps the generation, which only a rebuild may change", () => {
    assert.equal(applyDelta(emptyCounters("g1"), { reviews: 1, hits: 0 })?.generation, "g1");
  });

  /*
   * A counter that has gone negative, or where hits exceed the reviews they are drawn
   * from, is a broken aggregate rather than a smaller truth. Refusing sends the caller to
   * the rebuild instead of burying the fault under later writes.
   */
  it("refuses a result that is not a count", () => {
    assert.equal(applyDelta(emptyCounters("g1"), { reviews: -1, hits: 0 }), null);
    assert.equal(applyDelta(emptyCounters("g1"), { reviews: 0, hits: -1 }), null);
    assert.equal(applyDelta(emptyCounters("g1"), { reviews: 0, hits: 1 }), null, "hits cannot exceed reviews");
    assert.equal(
      applyDelta({ generation: "g1", seq: Number.MAX_SAFE_INTEGER, reviewsSince: 1, hitsSince: 0, stale: false }, { reviews: 0, hits: 0 }),
      null,
      "an exhausted sequence is refused rather than wrapped",
    );
  });
  /*
   * Only a rebuild may say the count is sound. A delta that applies cleanly says nothing
   * about the counts it is added to — an aggregate already known to disagree with the
   * reviews beneath it is just as wrong one review later.
   */
  it("carries a mark forward rather than clearing it by succeeding", () => {
    const marked = { generation: "g1", seq: 4, reviewsSince: 10, hitsSince: 3, stale: true };
    const applied = applyDelta(marked, { reviews: 1, hits: 1 })!;
    assert.deepEqual(applied, {
      generation: "g1", seq: 5, reviewsSince: 11, hitsSince: 4, stale: true,
    });
  });

  it("marks a broken aggregate rather than adding to it", () => {
    const counters = { generation: "g1", seq: 4, reviewsSince: 10, hitsSince: 3, stale: false };
    assert.deepEqual(staleCounters(counters), {
      generation: "g1", seq: 5, reviewsSince: 10, hitsSince: 3, stale: true,
    });
  });
});

/* ───────────────────────────────────────────────────────────── the baseline ───── */

describe("the frozen baseline", () => {
  const boundaries = [{ accountId: "acc-1", boundaryDay: "2026-09-20" }];
  const candidate = (day: string, over: Partial<ReviewFacts> | null = {}): BaselineCandidate => ({
    accountId: "acc-1",
    tradingDay: day,
    facts: over === null ? null : facts({ ...over, tradingDay: day }),
  });

  const many = (n: number, over: Partial<ReviewFacts> = {}) =>
    Array.from({ length: n }, (_, i) =>
      candidate(`2026-09-${String((i % 19) + 1).padStart(2, "0")}`, over),
    );

  it("reads the same ceiling Insights reads", () => {
    assert.equal(BASELINE_TRADES, INSIGHTS_LIMITS.maxTrades);
  });

  it("counts only trades dated before the boundary", () => {
    const baseline = buildBaseline(
      HESITATION, ALL,
      [...many(25), candidate("2026-09-25"), candidate("2026-09-30")],
      boundaries, false, "2026-09-20T12:00:00.000Z",
    );
    assert.equal(baseline.state, "measured");
    if (baseline.state !== "measured") return;
    assert.equal(baseline.of, 25, "the two trades on or after the cut are not in the before");
    assert.equal(baseline.window.tradesRead, 25);
  });

  it("counts a trade with no review toward what was read, never toward the rate", () => {
    const baseline = buildBaseline(
      HESITATION, ALL,
      [...many(22), candidate("2026-09-02", null), candidate("2026-09-03", null)],
      boundaries, false, "2026-09-20T12:00:00.000Z",
    );
    assert.equal(baseline.state, "measured");
    if (baseline.state !== "measured") return;
    assert.equal(baseline.window.tradesRead, 24);
    assert.equal(baseline.window.reviewsRead, 22);
    assert.equal(baseline.of, 22);
  });

  /* Not an absence. A trader may commit with almost no measurable history behind them. */
  it("says plainly when there is not enough to be a before", () => {
    const baseline = buildBaseline(
      HESITATION, ALL, many(DEVELOPMENT_EVIDENCE.minBaseline - 1),
      boundaries, false, "2026-09-20T12:00:00.000Z",
    );
    assert.equal(baseline.state, "insufficient");
    assert.equal(baseline.of, DEVELOPMENT_EVIDENCE.minBaseline - 1);
  });

  it("is measured at exactly the floor", () => {
    const baseline = buildBaseline(
      HESITATION, ALL, many(DEVELOPMENT_EVIDENCE.minBaseline),
      boundaries, false, "2026-09-20T12:00:00.000Z",
    );
    assert.equal(baseline.state, "measured");
  });

  it("is empty rather than broken when the trader has no history at all", () => {
    const baseline = buildBaseline(HESITATION, ALL, [], [], false, "2026-09-20T12:00:00.000Z");
    assert.equal(baseline.state, "insufficient");
    assert.equal(baseline.of, 0);
    assert.equal(baseline.window.oldestTradingDay, null);
    assert.equal(baseline.window.newestTradingDay, null);
  });

  /*
   * A frozen figure with no account of what produced it is a number nobody can argue with
   * later — and a trader who imports history afterwards has no way to reconcile it.
   */
  it("keeps the record of what it read, including that it was bounded", () => {
    const baseline = buildBaseline(
      HESITATION, ALL, many(30), boundaries, true, "2026-09-20T12:00:00.000Z",
    );
    assert.equal(baseline.window.truncated, true);
    assert.deepEqual(baseline.window.boundaries, boundaries);
    assert.equal(baseline.capturedAt, "2026-09-20T12:00:00.000Z");
    assert.equal(baseline.window.oldestTradingDay, "2026-09-01");
    assert.equal(baseline.window.newestTradingDay, "2026-09-19");
  });

  it("counts only the accounts its scope covers", () => {
    const mixed: BaselineCandidate[] = [
      ...many(21),
      { accountId: "acc-2", tradingDay: "2026-09-05", facts: facts({ accountId: "acc-2" }) },
    ];
    const baseline = buildBaseline(
      HESITATION, { kind: "account", accountId: "acc-1" }, mixed,
      boundaries, false, "2026-09-20T12:00:00.000Z",
    );
    assert.equal(baseline.state === "measured" ? baseline.of : -1, 21);
  });

  /* An account whose cut cannot be derived contributes nothing rather than everything. */
  it("excludes an account it has no boundary for", () => {
    const orphan: BaselineCandidate[] = many(21).concat([
      { accountId: "acc-9", tradingDay: "2026-01-01", facts: facts({ accountId: "acc-9" }) },
    ]);
    const baseline = buildBaseline(
      HESITATION, ALL, orphan, boundaries, false, "2026-09-20T12:00:00.000Z",
    );
    assert.equal(baseline.state === "measured" ? baseline.of : -1, 21);
  });
});

/* ────────────────────────────────────────────────────── what may be said ───── */

describe("what the record since supports", () => {
  const development = (over: Partial<Development> = {}): Pick<Development, "measure" | "baseline" | "counters"> => ({
    measure: HESITATION,
    baseline: {
      state: "measured", hits: 24, of: 60,
      window: { tradesRead: 60, reviewsRead: 60, truncated: false, oldestTradingDay: null, newestTradingDay: null, boundaries: [] },
      capturedAt: "2026-09-20T12:00:00.000Z",
    },
    counters: { generation: "g1", seq: 40, reviewsSince: 40, hitsSince: 4, stale: false },
    ...over,
  });

  it("has no reading at all for a Development it does not measure", () => {
    assert.equal(readDevelopment(development({ measure: null, counters: null })), null);
  });

  it("reports both rates with their own denominators", () => {
    const reading = readDevelopment(development())!;
    assert.deepEqual(reading.since, { value: 0.1, of: 40, count: 4 });
    assert.deepEqual(reading.before, { value: 0.4, of: 60, count: 24 });
    assert.equal(Math.round(reading.change! * 100), -30);
    assert.equal(reading.direction, "less");
    assert.equal(reading.remarkable, true);
    assert.deepEqual(reading.vetoes, []);
  });

  it("refuses to remark on too few reviews since the commitment", () => {
    const reading = readDevelopment(
      development({ counters: { generation: "g1", seq: 9, reviewsSince: 9, hitsSince: 0, stale: false } }),
    )!;
    assert.equal(reading.remarkable, false);
    assert.ok(reading.vetoes.includes("too-few-since"));
    assert.deepEqual(reading.since, { value: 0, of: 9, count: 0 }, "the counts are never withheld");
  });

  it("refuses to remark with no baseline, and says which kind of nothing it is", () => {
    const none = readDevelopment(development({ baseline: null }))!;
    assert.ok(none.vetoes.includes("no-baseline"));
    assert.equal(none.before, null);

    const thin = readDevelopment(development({
      baseline: {
        state: "insufficient", of: 4,
        window: { tradesRead: 4, reviewsRead: 4, truncated: false, oldestTradingDay: null, newestTradingDay: null, boundaries: [] },
        capturedAt: "2026-09-20T12:00:00.000Z",
      },
    }))!;
    assert.ok(thin.vetoes.includes("baseline-too-thin"));
    assert.equal(thin.before, null);
  });

  it("refuses to weigh two windows too far apart in size", () => {
    const reading = readDevelopment(
      development({ counters: { generation: "g1", seq: 22, reviewsSince: 22, hitsSince: 0, stale: false } }),
    )!;
    assert.equal(reading.vetoes.includes("windows-imbalanced"), false, "22 against 60 is within a quarter");

    const lopsided = readDevelopment(
      development({ counters: { generation: "g1", seq: 200, reviewsSince: 400, hitsSince: 0, stale: false } }),
    )!;
    assert.ok(lopsided.vetoes.includes("windows-imbalanced"), "60 against 400 is not");
  });

  it("refuses to remark on a change too small to be worth remarking on", () => {
    const reading = readDevelopment(
      development({ counters: { generation: "g1", seq: 40, reviewsSince: 40, hitsSince: 15, stale: false } }),
    )!;
    assert.ok(reading.vetoes.includes("change-too-small"));
    assert.equal(reading.remarkable, false);
  });

  /*
   * The figures on the left are wrong, so a change computed from them is not a weaker
   * claim than a right one — it is a number that looks exactly like evidence and is not.
   * Withholding it is the difference between "we cannot say yet" and saying something
   * false quietly.
   */
  it("computes no change at all from an aggregate known to be broken", () => {
    const reading = readDevelopment(
      development({ counters: { generation: "g1", seq: 41, reviewsSince: 40, hitsSince: 4, stale: true } }),
    )!;
    assert.deepEqual(reading.vetoes, ["counters-stale"], "no other reason is offered beside it");
    assert.equal(reading.remarkable, false);
    assert.equal(reading.change, null, "the progress claim is withheld, not merely vetoed");
    assert.deepEqual(reading.before, { value: 0.4, of: 60, count: 24 }, "the frozen half is still true");
  });

  /* The mark survives figures that would otherwise clear every guardrail. */
  it("stays silent even where the numbers would have been remarkable", () => {
    const sound = readDevelopment(development())!;
    assert.equal(sound.remarkable, true, "the same figures do clear every floor");

    const broken = readDevelopment(
      development({ counters: { generation: "g1", seq: 41, reviewsSince: 40, hitsSince: 4, stale: true } }),
    )!;
    assert.equal(broken.remarkable, false);
    assert.equal(broken.change, null);
  });

  /*
   * The strongest thing this returns is that two rates are far enough apart to be worth a
   * trader's attention. Nothing here grades a person, and nothing declares them fixed.
   */
  it("produces no score, no grade and no verdict", () => {
    const reading = readDevelopment(development())!;
    const serialised = JSON.stringify(reading);
    for (const forbidden of ["score", "grade", "improved", "fixed", "good", "bad", "rank"]) {
      assert.equal(serialised.includes(forbidden), false, forbidden);
    }
  });
});

/* ────────────────────────────────────────────────────────── what may change ───── */

describe("what a trader may declare, and what may not move afterwards", () => {
  it("requires words of their own and nothing else", () => {
    assert.equal(validateDevelopmentDraft({ title: "  " }).ok, false);
    assert.equal(validateDevelopmentDraft({ title: "x".repeat(121) }).ok, false);

    const declared = validateDevelopmentDraft({ title: "  Stop hesitating on qualified setups  " });
    assert.equal(declared.ok, true);
    if (!declared.ok) return;
    assert.equal(declared.draft.title, "Stop hesitating on qualified setups");
    assert.equal(declared.draft.measure, null, "a measure is not required");
    assert.deepEqual(declared.draft.scope, { kind: "all" }, "trader-wide by default");
  });

  /*
   * The example that has to keep working: a trader may work on something tied to one setup
   * even though Vertsai has no honest measure to bind it to. Refusing it would push them
   * toward whichever supported measure was nearest rather than the thing they meant.
   */
  it("accepts a setup-related Development as explicitly unmeasured", () => {
    const declared = validateDevelopmentDraft({
      title: "Execute my L Shape without hesitation",
      measure: null,
    });
    assert.equal(declared.ok, true);
    if (!declared.ok) return;
    assert.equal(declared.draft.measure, null, "no proxy is invented to produce a number");
  });

  it("refuses a scope it cannot resolve", () => {
    assert.equal(validateDevelopmentDraft({ title: "x", scope: { kind: "capital" } }).ok, false);
    assert.equal(validateDevelopmentDraft({ title: "x", scope: { kind: "account", accountId: "../x" } }).ok, false);
    assert.deepEqual(parseScope({ kind: "account", accountId: "acc-1" }), { kind: "account", accountId: "acc-1" });
  });

  /*
   * Each of these defines what the counters mean. Changing one would silently reinterpret
   * an aggregate already accumulated — the failure FROZEN_AFTER_FIRST_TRADE exists to
   * prevent on an account, for the same reason.
   */
  it("freezes everything the counters are counted against", () => {
    assert.deepEqual([...FROZEN_WHILE_ACTIVE], ["startedAt", "measure", "scope", "baseline"]);
    assert.equal(FROZEN_WHILE_ACTIVE.includes("title" as never), false, "the trader's own words stay theirs");
  });

  it("names every frozen field an edit tries to move", () => {
    const existing = {
      startedAt: "2026-09-20T12:00:00.000Z",
      measure: HESITATION,
      scope: ALL,
      baseline: null,
    } as Development;

    assert.deepEqual(frozenFieldsTouched(existing, {}), []);
    assert.deepEqual(frozenFieldsTouched(existing, { measure: HESITATION, scope: ALL }), []);
    assert.deepEqual(
      frozenFieldsTouched(existing, { measure: { kind: "adherence" } }),
      ["measure"],
    );
    assert.deepEqual(
      frozenFieldsTouched(existing, {
        startedAt: "2026-10-01T00:00:00.000Z",
        scope: { kind: "account", accountId: "acc-1" },
      }),
      ["startedAt", "scope"],
    );
  });
});

/* ──────────────────────────────────────────────────────────────── no money ───── */

describe("no money reaches Development", () => {
  it("names no financial concept anywhere in the domain", () => {
    const source = readFileSync(new URL("../lib/trading/development.ts", import.meta.url), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "");

    for (const forbidden of [
      "netPnl", "grossPnl", "Money", "currency", "Currency", "minor", "winRate", "profit",
    ]) {
      assert.equal(source.includes(forbidden), false, `the domain referenced ${forbidden}`);
    }
  });

  it("carries no money in anything it produces", () => {
    const baseline = buildBaseline(
      HESITATION, ALL,
      Array.from({ length: 25 }, (_, i) => ({
        accountId: "acc-1", tradingDay: `2026-09-${String((i % 19) + 1).padStart(2, "0")}`,
        facts: facts(),
      })),
      [{ accountId: "acc-1", boundaryDay: "2026-09-20" }], false, "2026-09-20T12:00:00.000Z",
    );
    assert.doesNotMatch(JSON.stringify(baseline), /\$|pnl|currency|USD/i);
  });
});
