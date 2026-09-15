import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  EVIDENCE,
  INSIGHTS_LIMITS,
  assessEvidence,
  activityPeriods,
  buildInsightFacts,
  concentrationOf,
  evidenceWindow,
  isCoherentFactorSet,
  insightsKey,
  moneyComparisons,
  namedFactors,
  qualityFacts,
  resolveTradeLimit,
  setupFacts,
  type MoneyComparison,
  type ReviewedTrade,
} from "../lib/trading/insights.ts";

const trade = (over: Partial<ReviewedTrade> = {}): ReviewedTrade => ({
  tradeId: "t1",
  accountId: "acc-1",
  currency: "USD",
  netPnlMinor: 10_000,
  tradingDay: "2026-03-10",
  adherence: "yes",
  execution: "clean",
  factors: [],
  attributableSetupId: null,
  ...over,
});

/** n trades sharing one shape, with distinct ids. */
const many = (n: number, over: Partial<ReviewedTrade> = {}) =>
  Array.from({ length: n }, (_, i) => trade({ tradeId: `t${i}`, ...over }));

/** The comparisons, insisting they were offered at all. */
const compared = (reviewed: readonly ReviewedTrade[]): MoneyComparison[] => {
  const result = moneyComparisons(reviewed);
  assert.equal(result.state, "available");
  if (result.state !== "available") throw new Error("no comparison");
  return result.comparisons;
};

describe("counting what the trader recorded", () => {
  it("is strict about adherence: Partly is not followed", () => {
    const facts = qualityFacts(
      [trade({ adherence: "yes" }), trade({ adherence: "partly" }), trade({ adherence: "no" })],
      3,
    );
    assert.deepEqual(facts.adherence, { yes: 1, partly: 1, no: 1 });
    assert.equal(facts.adherenceRate.value, 1 / 3);
  });

  /* Partly is not flattened into No — "almost" is its own answer. */
  it("keeps Partly as its own category", () => {
    const facts = qualityFacts(many(4, { adherence: "partly" }), 4);
    assert.equal(facts.adherence.partly, 4);
    assert.equal(facts.adherence.no, 0);
    assert.equal(facts.adherenceRate.value, 0);
  });

  it("counts clean execution against every reviewed trade", () => {
    const facts = qualityFacts(
      [trade({ execution: "clean" }), trade({ execution: "okay" }), trade({ execution: "poor" })],
      3,
    );
    assert.deepEqual(facts.execution, { clean: 1, okay: 1, poor: 1 });
    assert.equal(facts.cleanRate.value, 1 / 3);
  });

  it("measures coverage against every trade, reviewed or not", () => {
    const facts = qualityFacts(many(6), 10);
    assert.equal(facts.coverage.count, 6);
    assert.equal(facts.coverage.of, 10);
    assert.equal(facts.coverage.value, 0.6);
  });

  /* Several trades on one day are several trades: coverage is per trade, not per day. */
  it("counts trades, not trading days", () => {
    const facts = qualityFacts(many(3, { tradingDay: "2026-03-10" }), 3);
    assert.equal(facts.reviewed, 3);
    assert.equal(facts.coverage.value, 1);
  });

  it("has no rate at all before anything was reviewed", () => {
    const facts = qualityFacts([], 0);
    assert.equal(facts.adherenceRate.value, null);
    assert.equal(facts.cleanRate.value, null);
    assert.equal(facts.coverage.value, null);
  });

  it("counts factors, and does not call None a factor", () => {
    const facts = qualityFacts(
      [
        trade({ factors: ["hesitation", "late-entry"] }),
        trade({ factors: ["hesitation"] }),
        trade({ factors: ["none"] }),
      ],
      3,
    );
    assert.equal(facts.factors.hesitation, 2);
    assert.equal(facts.factors.none, 1);
    assert.deepEqual(namedFactors(facts), [
      { factor: "hesitation", n: 2 },
      { factor: "late-entry", n: 1 },
    ]);
  });
});

describe("money comparisons", () => {
  it("compares Yes against No, with Partly in neither", () => {
    const [adherence] = compared([
      ...many(3, { adherence: "yes", netPnlMinor: 10_000 }),
      ...many(2, { adherence: "no", netPnlMinor: -5_000 }),
      ...many(4, { adherence: "partly", netPnlMinor: 99_999 }),
    ]);

    assert.equal(adherence.left.n, 3);
    assert.equal(adherence.right.n, 2);
    assert.equal(adherence.left.netPnlMinor, 30_000);
    assert.equal(adherence.right.netPnlMinor, -10_000);
    // The Partly trades are nowhere in it, however large they are.
    assert.equal(adherence.left.n + adherence.right.n, 5);
  });

  it("compares Clean against everything that is not Clean", () => {
    const [, execution] = compared([
      ...many(2, { execution: "clean" }),
      ...many(3, { execution: "okay" }),
      ...many(1, { execution: "poor" }),
    ]);
    assert.equal(execution.left.n, 2);
    assert.equal(execution.right.n, 4);
  });

  /* Two currencies summed into one figure is the kind of wrong that looks right. */
  it("refuses to compare money across currencies, and says so", () => {
    const result = moneyComparisons([trade({ currency: "USD" }), trade({ currency: "JPY" })]);
    assert.equal(result.state, "unavailable");
    assert.equal(result.state === "unavailable" && result.reason, "mixed-currency");
  });

  /*
   * "Nothing to compare" and "these cannot be compared" are different answers. A caller
   * given one shape for both will eventually present one as the other.
   */
  it("tells an empty account apart from a refusal", () => {
    const result = moneyComparisons([]);
    assert.equal(result.state, "unavailable");
    assert.equal(result.state === "unavailable" && result.reason, "no-reviews");
  });
});

/*
 * Minor units are integers, and JavaScript integers stop being exact past 2^53 - 1. A
 * sum that crosses it does not throw and does not round visibly; it simply starts being
 * wrong, which is the one thing a figure about a trader's money may never be.
 */
describe("money that cannot be represented exactly", () => {
  const huge = Number.MAX_SAFE_INTEGER;

  it("refuses rather than returning a corrupted total", () => {
    const result = moneyComparisons([
      trade({ tradeId: "a", adherence: "yes", netPnlMinor: huge }),
      trade({ tradeId: "b", adherence: "yes", netPnlMinor: huge }),
    ]);
    assert.equal(result.state, "unavailable");
    assert.equal(result.state === "unavailable" && result.reason, "out-of-safe-range");
  });

  it("refuses a single amount that was never a safe integer", () => {
    for (const netPnlMinor of [huge + 2, Number.NaN, Number.POSITIVE_INFINITY, 10.5]) {
      const result = moneyComparisons([trade({ netPnlMinor })]);
      assert.equal(result.state, "unavailable", String(netPnlMinor));
      assert.equal(result.state === "unavailable" && result.reason, "out-of-safe-range");
    }
  });

  /*
   * Gross overflows before net does when losses offset wins. The comparison is refused on
   * the gross total too, because concentration is measured against it.
   */
  it("refuses when only the gross total leaves the range", () => {
    const result = moneyComparisons([
      trade({ tradeId: "a", adherence: "yes", netPnlMinor: huge }),
      trade({ tradeId: "b", adherence: "yes", netPnlMinor: -huge }),
      trade({ tradeId: "c", adherence: "yes", netPnlMinor: huge }),
    ]);
    assert.equal(result.state, "unavailable");
    assert.equal(result.state === "unavailable" && result.reason, "out-of-safe-range");
  });

  it("still answers at the very edge of what is exact", () => {
    const [adherence] = compared([
      trade({ tradeId: "a", adherence: "yes", netPnlMinor: huge - 1 }),
      trade({ tradeId: "b", adherence: "yes", netPnlMinor: 1 }),
    ]);
    assert.equal(adherence.left.netPnlMinor, huge);
  });

  it("carries the refusal all the way out of buildInsightFacts", () => {
    const facts = buildInsightFacts(
      [trade({ tradeId: "a", netPnlMinor: huge }), trade({ tradeId: "b", netPnlMinor: huge })],
      [],
      2,
    );
    assert.equal(facts.money.state, "unavailable");
    assert.equal(facts.quality.reviewed, 2, "the unitless counts are unaffected");
  });
});

describe("what may be leaned on", () => {
  const comparison = (left: number, right: number, leftPnl: number, rightPnl: number) =>
    compared([
      ...Array.from({ length: left }, (_, i) =>
        trade({ tradeId: `l${i}`, adherence: "yes", netPnlMinor: leftPnl }),
      ),
      ...Array.from({ length: right }, (_, i) =>
        trade({ tradeId: `r${i}`, adherence: "no", netPnlMinor: rightPnl }),
      ),
    ])[0];

  it("refuses a comparison built on too few reviews", () => {
    const evidence = assessEvidence(comparison(3, 3, 1_000, -1_000), 6);
    assert.equal(evidence.tier, "insufficient");
    assert.ok(evidence.vetoes.includes("too-few-reviewed"));
  });

  it("refuses a group that is too small to mean anything", () => {
    const evidence = assessEvidence(comparison(30, 2, 1_000, -1_000), 32);
    assert.ok(evidence.vetoes.includes("group-too-small"));
    assert.equal(evidence.tier, "insufficient");
  });

  /* Forty against three is not a comparison. */
  it("refuses badly imbalanced groups", () => {
    const evidence = assessEvidence(comparison(40, 6, 1_000, -1_000), 46);
    assert.ok(evidence.vetoes.includes("groups-imbalanced"));
  });

  it("refuses a difference too small to remark on", () => {
    // Identical win rates on both sides.
    const evidence = assessEvidence(comparison(20, 20, 1_000, 1_000), 40);
    assert.ok(evidence.vetoes.includes("effect-too-small"));
  });

  /*
   * One outsized trade must not become a tendency. Nineteen scratches and one big
   * winner is a story about that trade, not about adherence.
   */
  it("refuses a comparison one trade dominates", () => {
    const dominated = compared([
      ...Array.from({ length: 19 }, (_, i) =>
        trade({ tradeId: `l${i}`, adherence: "yes", netPnlMinor: 0 }),
      ),
      trade({ tradeId: "spike", adherence: "yes", netPnlMinor: 500_000 }),
      ...Array.from({ length: 20 }, (_, i) =>
        trade({ tradeId: `r${i}`, adherence: "no", netPnlMinor: -1_000 }),
      ),
    ])[0];

    assert.ok(assessEvidence(dominated, 40).vetoes.includes("outlier-dominates"));
  });

  it("reaches meaningful and strong only with the evidence for them", () => {
    const wins = (n: number, tag: string) =>
      Array.from({ length: n }, (_, i) => trade({ tradeId: `${tag}${i}`, adherence: "yes", netPnlMinor: 1_000 }));
    const losses = (n: number, tag: string) =>
      Array.from({ length: n }, (_, i) => trade({ tradeId: `${tag}${i}`, adherence: "no", netPnlMinor: -1_000 }));

    const meaningful = compared([...wins(16, "w"), ...losses(16, "l")])[0];
    assert.equal(assessEvidence(meaningful, 32).tier, "meaningful");

    const strong = compared([...wins(26, "w"), ...losses(26, "l")])[0];
    assert.equal(assessEvidence(strong, 52).tier, "strong");
    assert.deepEqual(assessEvidence(strong, 52).vetoes, []);
    assert.equal(assessEvidence(strong, 52).effect, 1);
  });

  it("states its thresholds rather than hiding them", () => {
    assert.equal(EVIDENCE.minReviewed.early, 20);
    assert.equal(EVIDENCE.minGroup.strong, 15);
    assert.equal(EVIDENCE.minBalance, 0.25);
  });
});

describe("per-setup adherence", () => {
  it("counts only answers that may be attributed to a setup", () => {
    const facts = setupFacts([
      trade({ tradeId: "a1", attributableSetupId: "setup-a", adherence: "yes" }),
      trade({ tradeId: "a2", attributableSetupId: "setup-a", adherence: "no" }),
      trade({ tradeId: "b1", attributableSetupId: "setup-b", adherence: "yes" }),
      // No provenance: evidence about the trader, not about any setup.
      trade({ tradeId: "x1", attributableSetupId: null, adherence: "yes" }),
    ]);

    assert.deepEqual(facts.map((f) => [f.setupId, f.reviewed]), [["setup-a", 2], ["setup-b", 1]]);
    assert.equal(facts[0].adherenceRate.value, 0.5);
  });

  it("leaves an unattributable answer in the overall rate all the same", () => {
    const reviewed = [trade({ attributableSetupId: null, adherence: "yes" })];
    assert.equal(setupFacts(reviewed).length, 0);
    assert.equal(qualityFacts(reviewed, 1).adherenceRate.value, 1);
  });
});

describe("the evidence window", () => {
  it("says when it did not read everything", () => {
    const window = evidenceWindow(["2026-03-10", "2026-03-01", "2026-03-05"], 900);
    assert.equal(window.tradesRead, 3);
    assert.equal(window.tradesTotal, 900);
    assert.equal(window.truncated, true);
    assert.equal(window.oldestTradingDay, "2026-03-01");
    assert.equal(window.newestTradingDay, "2026-03-10");
  });

  it("is not truncated when it read everything", () => {
    assert.equal(evidenceWindow(["2026-03-10"], 1).truncated, false);
    assert.equal(evidenceWindow([], 0).truncated, false);
  });

  it("does not turn an unreadable trading day into a date boundary", () => {
    const window = evidenceWindow(
      ["2026-03-10", "2026-13-01", "2026-02-30", "not-a-day"],
      4,
    );

    assert.equal(window.tradesRead, 4, "the unreadable trades still belong to the evidence window");
    assert.equal(window.oldestTradingDay, "2026-03-10");
    assert.equal(window.newestTradingDay, "2026-03-10");
  });

  /* Operational, not semantic: no figure above is defined in terms of it. */
  it("keeps the cap in one place, and out of every metric", () => {
    assert.equal(INSIGHTS_LIMITS.maxTrades, 400);
    const facts = buildInsightFacts(many(2), [{ tradeId: "u1", tradingDay: "2026-03-09" }], 50);
    assert.equal(facts.window.truncated, true);
    assert.equal(facts.quality.coverage.of, 3, "coverage is over what was read");
    assert.equal(facts.quality.reviewed, 2);
  });

  it("builds everything from one pass", () => {
    const facts = buildInsightFacts(
      [trade({ adherence: "yes", attributableSetupId: "setup-a" })],
      [{ tradeId: "u1", tradingDay: "2026-03-09" }],
      2,
    );
    assert.equal(facts.quality.reviewed, 1);
    assert.equal(facts.setups.length, 1);
    assert.equal(facts.money.state, "available");
    if (facts.money.state !== "available") throw new Error("no comparison");
    assert.equal(facts.money.comparisons.length, 2);
    assert.equal(facts.money.comparisons[0].evidence.tier, "insufficient");
  });
});

/*
 * The guardrail Codex reproduced through: one trade contributing 10,000 of a group's
 * 11,900 while the engine reported a meaningful tendency and no vetoes at all.
 *
 * The measure is the largest single result over the group's GROSS movement — what share
 * of everything that happened here was one trade. Net cannot be the denominator: a side
 * holding +10,000 and -9,900 nets to 100, and largest-over-net would call an ordinary
 * pair of trades a hundredfold outlier.
 */
describe("when one trade is most of the story", () => {
  const side = (results: readonly number[], adherence: ReviewedTrade["adherence"], tag: string) =>
    results.map((netPnlMinor, i) => trade({ tradeId: `${tag}${i}`, adherence, netPnlMinor }));

  /** Enough of a balanced, undramatic other side that only concentration can be at fault. */
  const ordinary = (n: number) =>
    side(Array.from({ length: n }, (_, i) => (i % 2 === 0 ? -1_000 : -900)), "no", "r");

  it("vetoes the case that previously passed as meaningful", () => {
    const spiked = [10_000, ...Array.from({ length: 19 }, () => 100)]; // 10,000 of 11,900
    const comparison = compared([...side(spiked, "yes", "l"), ...ordinary(20)])[0];

    assert.equal(concentrationOf(comparison.left)!.toFixed(2), "0.84");
    const evidence = assessEvidence(comparison, 40);
    assert.ok(evidence.vetoes.includes("outlier-dominates"));
    assert.equal(evidence.tier, "insufficient");
  });

  it("leaves a group whose results are spread out alone", () => {
    const spread = Array.from({ length: 20 }, (_, i) => 500 + i * 10);
    const comparison = compared([...side(spread, "yes", "l"), ...ordinary(20)])[0];

    assert.ok(concentrationOf(comparison.left)! < EVIDENCE.maxConcentration);
    assert.equal(assessEvidence(comparison, 40).vetoes.includes("outlier-dominates"), false);
  });

  it("measures losing groups the same way", () => {
    const spiked = [-10_000, ...Array.from({ length: 19 }, () => -100)];
    const comparison = compared([
      ...side(Array.from({ length: 20 }, () => 1_000), "yes", "l"),
      ...side(spiked, "no", "r"),
    ])[0];

    assert.ok(assessEvidence(comparison, 40).vetoes.includes("outlier-dominates"));
  });

  /* The case a net denominator got backwards. Nothing here is an outlier. */
  it("is not fooled by a group that nets to almost nothing", () => {
    const cancelling = Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? 1_000 : -990));
    const comparison = compared([...side(cancelling, "yes", "l"), ...ordinary(20)])[0];

    assert.equal(comparison.left.netPnlMinor, 100, "a net of one dollar");
    assert.equal(comparison.left.grossAbsMinor, 19_900, "on twenty thousand of movement");
    assert.ok(concentrationOf(comparison.left)! < EVIDENCE.maxConcentration);
    assert.equal(assessEvidence(comparison, 40).vetoes.includes("outlier-dominates"), false);
  });

  it("has no opinion where the question is meaningless", () => {
    const [breakeven] = compared(many(4, { adherence: "yes", netPnlMinor: 0 }));
    assert.equal(concentrationOf(breakeven.left), null, "nothing moved");
    assert.equal(concentrationOf(breakeven.right), null, "nobody is in this group");
  });

  it("keeps the figure even when the comparison is vetoed", () => {
    const spiked = [10_000, ...Array.from({ length: 19 }, () => 100)];
    const comparison = compared([...side(spiked, "yes", "l"), ...ordinary(20)])[0];

    assert.equal(comparison.left.largestAbsMinor, 10_000);
    assert.equal(comparison.left.grossAbsMinor, 11_900);
    assert.equal(comparison.left.netPnlMinor, 11_900, "the fact survives the veto");
  });

  it("states the threshold rather than hiding it", () => {
    assert.equal(EVIDENCE.maxConcentration, 0.5, "one trade over half the movement");
  });
});

/*
 * The ceiling bounds what one page costs a trader in Firestore reads. A ceiling any
 * caller can raise by passing a bigger number is not a ceiling.
 */
describe("the operational read ceiling", () => {
  it("is the default when nothing is asked for", () => {
    assert.equal(resolveTradeLimit(), INSIGHTS_LIMITS.maxTrades);
    assert.equal(resolveTradeLimit(undefined), 400);
  });

  it("honours a smaller request", () => {
    assert.equal(resolveTradeLimit(1), 1);
    assert.equal(resolveTradeLimit(3), 3);
    assert.equal(resolveTradeLimit(399), 399);
  });

  it("allows exactly the ceiling", () => {
    assert.equal(resolveTradeLimit(400), 400);
  });

  it("cannot be raised above it", () => {
    for (const requested of [401, 1_000, 10_000, Number.MAX_SAFE_INTEGER]) {
      assert.equal(resolveTradeLimit(requested), 400, String(requested));
    }
  });

  /* A zero, a negative or a NaN here is a programming mistake, not a trader's input. */
  it("resolves anything invalid to a safe value rather than throwing", () => {
    for (const requested of [0, -1, -400, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.equal(resolveTradeLimit(requested), 400, String(requested));
    }
  });
});

/*
 * A cache key that two different scopes can agree on is worse than no cache. JSON escapes
 * and delimits every part, so distinct inputs cannot collide however they are spelled.
 */
describe("the identity of a computed answer", () => {
  const parts = {
    uid: "owner",
    accountId: "account-1",
    tradeToken: "t-token",
    reviewToken: "r-token",
    maxTrades: 400,
  };

  it("is stable for the same inputs", () => {
    assert.equal(insightsKey(parts), insightsKey({ ...parts }));
  });

  it("separates every input that changes the answer", () => {
    for (const change of [
      { uid: "somebody-else" },
      { accountId: "account-2" },
      { tradeToken: "moved" },
      { reviewToken: "moved" },
      { maxTrades: 50 },
    ]) {
      assert.notEqual(insightsKey({ ...parts, ...change }), insightsKey(parts), String(Object.keys(change)));
    }
  });

  /* Concatenated with a separator, these two scopes would be the same string. */
  it("cannot be made to collide by an id containing the separator", () => {
    assert.notEqual(
      insightsKey({ ...parts, uid: "a", accountId: "b:c" }),
      insightsKey({ ...parts, uid: "a:b", accountId: "c" }),
    );
    assert.notEqual(
      insightsKey({ ...parts, accountId: '"', tradeToken: "x" }),
      insightsKey({ ...parts, accountId: "", tradeToken: '"x' }),
    );
  });

  /* Retuning a threshold must not serve a figure computed under the old one. */
  it("carries the semantics the answer was computed under", () => {
    const key = insightsKey(parts);
    assert.ok(key.includes(String(EVIDENCE.maxConcentration)));
    assert.ok(key.includes(String(EVIDENCE.minBalance)));
  });
});

/*
 * "None" means nothing else affected the trade, so it cannot sit beside something that
 * did. The rule validateReviewInput() enforces when a trader answers, applied to what is
 * actually in storage.
 */
describe("a factor answer that contradicts itself", () => {
  it("accepts the answers the review form can produce", () => {
    assert.equal(isCoherentFactorSet([]), true, "named nothing");
    assert.equal(isCoherentFactorSet(["none"]), true);
    assert.equal(isCoherentFactorSet(["hesitation"]), true);
    assert.equal(isCoherentFactorSet(["hesitation", "fomo", "late-exit"]), true);
  });

  it("rejects 'none' beside a named factor, either way round", () => {
    assert.equal(isCoherentFactorSet(["none", "hesitation"]), false);
    assert.equal(isCoherentFactorSet(["hesitation", "none"]), false);
  });

  it("rejects a repeated id, which counts one review twice", () => {
    assert.equal(isCoherentFactorSet(["fomo", "fomo"]), false);
  });

  /* An unreadable answer contributes nothing, and says so in the denominator. */
  it("keeps the factor denominator separate from the review count", () => {
    const facts = qualityFacts(
      [
        trade({ tradeId: "a", factors: ["fomo"] }),
        trade({ tradeId: "b", factors: ["fomo", "hesitation"] }),
        trade({ tradeId: "c", factors: null }),
      ],
      3,
    );

    assert.equal(facts.reviewed, 3);
    assert.equal(facts.factorsRead, 2, "two reviews actually answered");
    assert.equal(facts.factors.fomo, 2);
    assert.equal(facts.factors.hesitation, 1);
    assert.equal(facts.adherenceRate.value, 1, "adherence is a separate answer and unaffected");
  });

  it("is not the same as a review that named nothing", () => {
    assert.equal(qualityFacts([trade({ factors: [] })], 1).factorsRead, 1);
    assert.equal(qualityFacts([trade({ factors: null })], 1).factorsRead, 0);
  });
});

/*
 * Corrupt evidence and absent evidence are different answers. Whatever draws this must
 * be able to say which it is looking at.
 */
describe("money that was stored but cannot be read", () => {
  it("refuses by its own name, not as an empty account", () => {
    const result = moneyComparisons([
      trade({ tradeId: "a", netPnlMinor: 5_000 }),
      trade({ tradeId: "b", netPnlMinor: null }),
    ]);
    assert.equal(result.state, "unavailable");
    assert.equal(result.state === "unavailable" && result.reason, "unreadable-evidence");
  });

  it("refuses an unreadable currency the same way", () => {
    const result = moneyComparisons([
      trade({ tradeId: "a", currency: "USD" }),
      trade({ tradeId: "b", currency: null }),
    ]);
    assert.equal(result.state, "unavailable");
    assert.equal(result.state === "unavailable" && result.reason, "unreadable-evidence");
  });

  /* One bad row refuses the whole comparison: a total over what parsed is a wrong total. */
  it("does not quietly answer from the rows that happened to parse", () => {
    const result = moneyComparisons([
      ...many(20, { adherence: "yes", netPnlMinor: 1_000 }),
      trade({ tradeId: "bad", adherence: "no", netPnlMinor: null }),
    ]);
    assert.equal(result.state, "unavailable");
  });

  it("stays distinguishable from every other refusal", () => {
    const reason = (reviewed: ReviewedTrade[]) => {
      const result = moneyComparisons(reviewed);
      return result.state === "unavailable" ? result.reason : "available";
    };

    assert.equal(reason([]), "no-reviews");
    assert.equal(reason([trade({ tradeId: "a", currency: "USD" }), trade({ tradeId: "b", currency: "JPY" })]), "mixed-currency");
    assert.equal(reason([trade({ netPnlMinor: null })]), "unreadable-evidence");
    assert.equal(
      reason([
        trade({ tradeId: "a", netPnlMinor: Number.MAX_SAFE_INTEGER }),
        trade({ tradeId: "b", netPnlMinor: Number.MAX_SAFE_INTEGER }),
      ]),
      "out-of-safe-range",
    );
    assert.equal(reason([trade({ netPnlMinor: 1_000 })]), "available");
  });
});

/* ──────────────────────────────────────────────────────── the record's shape ───── */

describe("the record's shape over time", () => {
  const at = (day: string): ReviewedTrade => ({
    tradeId: `r-${day}`,
    accountId: "acc-1",
    currency: "USD",
    netPnlMinor: 1_000,
    tradingDay: day,
    adherence: "yes",
    execution: "clean",
    factors: [],
    attributableSetupId: null,
  });

  it("counts reviewed and unreviewed trades into their own month", () => {
    const periods = activityPeriods(
      [at("2026-03-04"), at("2026-03-19")],
      [{ tradeId: "c1", tradingDay: "2026-03-22" }],
    );

    assert.deepEqual(periods, [{ month: "2026-03", trades: 3, reviewed: 2 }]);
  });

  /*
   * A trader who traded in January and again in June did not trade for four months.
   * Listing only the months that hold trades would draw a continuous run the record does
   * not have, which is the one way a census can lie.
   */
  it("keeps the months with nothing in them", () => {
    const periods = activityPeriods([at("2026-01-06"), at("2026-06-02")], []);

    assert.deepEqual(
      periods.map((period) => [period.month, period.trades]),
      [
        ["2026-01", 1],
        ["2026-02", 0],
        ["2026-03", 0],
        ["2026-04", 0],
        ["2026-05", 0],
        ["2026-06", 1],
      ],
    );
  });

  it("crosses a year boundary without losing December or January", () => {
    const periods = activityPeriods([at("2025-11-28"), at("2026-02-03")], []);
    assert.deepEqual(periods.map((period) => period.month), [
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
    ]);
  });

  /* A trade whose day is not a day cannot be put in time, so it is put nowhere. */
  it("places no trade it cannot place, and invents no month for it", () => {
    const periods = activityPeriods(
      [at("2026-04-09"), at(""), at("2026-13-01")],
      [
        { tradeId: "c1", tradingDay: "not-a-day" },
        { tradeId: "c2", tradingDay: "2026-02-30" },
      ],
    );

    assert.deepEqual(periods, [{ month: "2026-04", trades: 1, reviewed: 1 }]);
  });

  it("has nothing to say about an account with no trades", () => {
    assert.deepEqual(activityPeriods([], []), []);
  });

  it("never counts a month as more reviewed than it is traded", () => {
    const periods = activityPeriods(
      [at("2026-05-01"), at("2026-05-02")],
      [{ tradeId: "c1", tradingDay: "2026-05-03" }],
    );

    for (const period of periods) {
      assert.ok(period.reviewed <= period.trades, period.month);
    }
  });

  it("is carried on the facts the page is built from", () => {
    const facts = buildInsightFacts([at("2026-02-10")], [], 1);
    assert.deepEqual(facts.activity, [{ month: "2026-02", trades: 1, reviewed: 1 }]);
  });
});
