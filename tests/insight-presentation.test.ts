import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ACTIVITY_MIN_MONTHS,
  CHAPTER_IDS,
  LEDGER_ROWS,
  QUESTIONS_ASKED,
  REMOVED_SETUP,
  activityShape,
  blockingGate,
  chapters,
  columnsFor,
  drawableFrom,
  findings,
  guardrails,
  moneyRefusal,
  noticedView,
  percent,
  plural,
  recordView,
  resolveChapter,
  scopeSentence,
  setupRows,
  setupView,
  tallies,
  tierLabel,
  windowSentence,
  type Chapter,
  type ChapterId,
  type Gate,
  type GateId,
} from "../lib/trading/insight-presentation.ts";
import {
  EVIDENCE,
  EVIDENCE_TIERS,
  buildInsightFacts,
  rate,
  type AssessedMoney,
  type EvidenceWindow,
  type InsightFacts,
  type MoneyUnavailable,
  type QualityFacts,
  type ReviewedTrade,
  type SetupFacts,
  type VetoReason,
} from "../lib/trading/insights.ts";

/*
 * The trader a record describes.
 *
 * Three things are under test. That every sentence and every mark is a total function of
 * facts the engine produced; that none of them says anything the engine did not; and that the
 * chapters behave as a product rather than as a pile — each with a live figure, each
 * resolvable from a URL, each honest about how little it may hold.
 *
 * The second is the one that matters. A phrasing layer is exactly where a product starts
 * quietly claiming more than it knows, and the hardest line it holds here is that a
 * comparison the engine threw out surrenders every figure describing an outcome.
 */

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

/** Evidence that clears every floor: 26 a side, alternating so no one trade dominates. */
function strongEvidence(): InsightFacts {
  const followed = Array.from({ length: 26 }, (_, i) =>
    trade({
      tradeId: `f${i}`,
      adherence: "yes",
      execution: "clean",
      attributableSetupId: "s1",
      factors: i % 2 === 0 ? ["hesitation"] : ["none"],
      netPnlMinor: i % 4 === 0 ? -1_000 : 1_100,
    }),
  );
  const broke = Array.from({ length: 26 }, (_, i) =>
    trade({
      tradeId: `b${i}`,
      adherence: "no",
      execution: "poor",
      attributableSetupId: i % 3 === 0 ? "s2" : null,
      factors: ["fomo"],
      netPnlMinor: i % 4 === 0 ? 1_000 : -1_050,
    }),
  );
  return buildInsightFacts([...followed, ...broke], [], 52);
}

const quality = (over: Partial<QualityFacts> = {}): QualityFacts => ({
  reviewed: 61,
  trades: 84,
  coverage: rate(61, 84),
  adherence: { yes: 38, partly: 9, no: 14 },
  adherenceRate: rate(38, 61),
  execution: { clean: 41, okay: 15, poor: 5 },
  cleanRate: rate(41, 61),
  factors: {
    hesitation: 11, impatience: 4, fomo: 0, fear: 0, overconfidence: 0, revenge: 0,
    distraction: 0, "changed-plan": 0, "poor-sizing": 0, "early-entry": 0,
    "late-entry": 7, "early-exit": 0, "late-exit": 0, none: 31,
  },
  factorsRead: 53,
  ...over,
});

const comparison = {
  id: "adherence-money",
  currency: "USD",
  left: { label: "Followed", n: 3, netPnlMinor: 100, grossAbsMinor: 100, wins: 2, losses: 1, largestAbsMinor: 60 },
  right: { label: "Not followed", n: 2, netPnlMinor: -50, grossAbsMinor: 50, wins: 0, losses: 2, largestAbsMinor: 30 },
} as const;

const refused = (vetoes: VetoReason[]): AssessedMoney => ({
  state: "available",
  comparisons: [{ comparison, evidence: { tier: "insufficient", vetoes, effect: 0.4 } }],
});

const factsWith = (money: AssessedMoney, over: Partial<QualityFacts> = {}): InsightFacts => ({
  window: { tradesRead: 61, tradesTotal: 84, truncated: true, oldestTradingDay: "2026-01-02", newestTradingDay: "2026-06-30" },
  quality: quality(over),
  setups: [],
  money,
  activity: [],
});

/* ────────────────────────────────────────────────────────────────── grammar ───── */

describe("grammar that never embarrasses itself", () => {
  it("never writes 1 trades", () => {
    assert.equal(plural(1, "trade", "trades"), "trade");
    assert.equal(plural(0, "trade", "trades"), "trades");
  });

  it("shows no percentage where nothing was counted", () => {
    assert.equal(percent(rate(0, 0)), null);
    assert.equal(percent(rate(3, 4)), "75%");
  });

  it("labels every tier the engine can produce, and grades nobody", () => {
    for (const tier of EVIDENCE_TIERS) {
      const label = tierLabel(tier);
      if (tier === "insufficient") assert.equal(label, null);
      else assert.equal(typeof label, "string", tier);
      assert.doesNotMatch(label ?? "", /good|bad|poor|excellent|weak|score/i);
    }
  });
});

/* ──────────────────────────────────────────────────────────────── chapters ───── */

describe("the chapters, as navigation and as summary", () => {
  it("names every chapter, in one order, always", () => {
    for (const facts of [strongEvidence(), factsWith({ state: "unavailable", reason: "no-reviews" })]) {
      assert.deepEqual(chapters(facts).map((chapter) => chapter.id), [...CHAPTER_IDS]);
    }
  });

  /*
   * A word in this position — "strong", "healthy" — would be a grade on the trader. The
   * fullness mark says how much is in the room; the figure says what.
   */
  it("summarises each chapter with a count and never an adjective", () => {
    for (const chapter of chapters(strongEvidence())) {
      assert.doesNotMatch(chapter.figure, /good|bad|strong|weak|healthy|poor|excellent/i);
      assert.ok(chapter.figure.length > 0, chapter.id);
      assert.ok(["full", "part", "none"].includes(chapter.fullness), chapter.id);
    }
  });

  it("reports what is actually in each room", () => {
    const rich = chapters(strongEvidence());
    const by = (id: ChapterId) => rich.find((chapter) => chapter.id === id)!;

    assert.equal(by("worth").figure, "2 of 2 answered");
    assert.equal(by("worth").name, "What it's worth");
    assert.equal(by("worth").fullness, "full");
    assert.equal(by("trading").figure, "26 / 52 followed");
    assert.equal(by("setups").figure, "2 setups");
    assert.match(by("noticed").figure, /named$/);
    assert.equal(by("record").figure, "52 / 52 reviewed");
  });

  it("says a room is empty when it is, rather than showing a nought", () => {
    const bare = buildInsightFacts([], [], 0);
    const empty = chapters(bare);

    for (const chapter of empty) assert.equal(chapter.fullness, "none", chapter.id);
    assert.equal(empty.find((chapter) => chapter.id === "worth")!.figure, "Nothing reviewed");
    assert.equal(empty.find((chapter) => chapter.id === "setups")!.figure, "None attributed");
    assert.equal(empty.find((chapter) => chapter.id === "record")!.figure, "Nothing recorded");
  });

  /* Thin but real is neither full nor empty, and must not be dressed as either. */
  it("marks a room part-full while the evidence is under the drawing floor", () => {
    const thin = buildInsightFacts(
      Array.from({ length: 3 }, (_, i) => trade({ tradeId: `t${i}`, attributableSetupId: "s1" })),
      [],
      3,
    );
    const by = (id: ChapterId) => chapters(thin).find((chapter) => chapter.id === id)!;

    assert.equal(by("trading").fullness, "part");
    assert.equal(by("setups").fullness, "part");
    assert.equal(by("worth").fullness, "part");
  });
});

describe("which chapter is open", () => {
  const all: Chapter[] = [
    { id: "worth", name: "a", about: "", figure: "", fullness: "part" },
    { id: "trading", name: "b", about: "", figure: "", fullness: "full" },
    { id: "setups", name: "c", about: "", figure: "", fullness: "none" },
    { id: "noticed", name: "d", about: "", figure: "", fullness: "none" },
    { id: "record", name: "e", about: "", figure: "", fullness: "none" },
  ];

  it("opens what was asked for", () => {
    assert.equal(resolveChapter("setups", all).id, "setups");
  });

  /*
   * The requested id comes from the URL, so it is matched against the chapters this account
   * actually has rather than trusted. Anything unrecognised falls through silently.
   */
  it("falls through to the default for anything it does not recognise", () => {
    for (const bad of ["", "nope", "../record", 7, null, undefined, ["worth"]]) {
      assert.equal(resolveChapter(bad, all).id, "trading", String(bad));
    }
  });

  /* A trader with no opinion should land where there is the most to read. */
  it("defaults to the fullest room, then to any room with something in it", () => {
    assert.equal(resolveChapter(undefined, all).id, "trading");

    const thin = all.map((chapter) =>
      chapter.fullness === "full" ? { ...chapter, fullness: "none" as const } : chapter,
    );
    assert.equal(resolveChapter(undefined, thin).id, "worth");

    const bare = all.map((chapter) => ({ ...chapter, fullness: "none" as const }));
    assert.equal(resolveChapter(undefined, bare).id, "record");
  });
});

/* ──────────────────────────────────────────────────────────────── findings ───── */

describe("the questions put to a record", () => {
  it("asks exactly the comparisons the engine produces", () => {
    const facts = strongEvidence();
    assert.equal(facts.money.state, "available");
    assert.deepEqual(
      facts.money.state === "available"
        ? facts.money.comparisons.map((assessed) => assessed.comparison.id)
        : [],
      [...QUESTIONS_ASKED],
    );
    assert.deepEqual(findings(facts).map((item) => item.id), [...QUESTIONS_ASKED]);
  });

  it("leads a finding with the counts themselves, never a phrase summarising them", () => {
    const [first] = findings(strongEvidence());
    assert.equal(first?.state, "found");
    if (first?.state !== "found") return;

    assert.match(
      first.statement,
      /^You won \d+ of \d+ decided trades where you followed your plan, and \d+ of \d+ where you did not\.$/,
    );
    /* A summary could point the wrong way when an effect reverses. Counts cannot. */
    assert.doesNotMatch(first.statement, /better|worse|good|bad|improv|stronger|weaker/i);
    assert.equal(first.tierLabel, tierLabel(first.tier));
    assert.match(first.separation, /^\d+ points apart in win rate, against a floor of 10\.$/);
  });

  /* One mark per trade: the field cannot exaggerate a sample it does not have. */
  it("draws exactly one mark for every trade on a side", () => {
    for (const item of findings(strongEvidence())) {
      if (item.state !== "found") continue;
      for (const side of item.populations) {
        assert.equal(side.dots.reduce((sum, group) => sum + group.n, 0), side.n, side.label);
        assert.equal(side.decided, side.won + side.lost);
        assert.equal(side.level, side.n - side.decided);
        assert.deepEqual(side.winRate, rate(side.won, side.decided));
      }
      assert.equal(item.columns, columnsFor(Math.max(...item.populations.map((s) => s.n))));
    }
  });

  it("bounds the field's width at both ends", () => {
    assert.equal(columnsFor(0), 6, "a tiny side is never a stripe");
    assert.equal(columnsFor(49), 7);
    assert.equal(columnsFor(400), 16, "a large one is never a band too wide to take in");
    assert.equal(columnsFor(4_000), 16);
  });

  /*
   * The hard rule, and the reason the type is a union: a comparison the engine refused has no
   * outcome figure on the page at all. Not greyed out, not behind a disclosure.
   */
  it("carries no outcome figure whatsoever from a refused comparison", () => {
    const [item] = findings(factsWith(refused(["too-few-reviewed"]), { reviewed: 5 }));
    assert.equal(item?.state, "not-yet");
    if (item?.state !== "not-yet") return;

    /* The id legitimately reads "adherence-money"; nothing the comparison held may. */
    const serialised = JSON.stringify(item);
    for (const leaked of [
      "Followed", "Not followed", "wins", "losses", "netPnl", "grossAbs",
      "populations", "statement", "separation", "tierLabel", "$",
    ]) {
      assert.equal(serialised.includes(leaked), false, `a refusal leaked ${leaked}`);
    }
    for (const key of ["populations", "statement", "separation", "tier", "tierLabel", "basis"]) {
      assert.equal(key in item, false, key);
    }
  });

  it("foots every finding with its sample and a refusal to claim cause", () => {
    for (const item of findings(strongEvidence())) {
      if (item.state !== "found") continue;
      assert.match(item.basis, /Based on 52 reviewed trades\./);
      assert.match(item.basis, /This is an association, not a cause\./);
      assert.match(item.basis, /finished level/);
      assert.equal(item.gates.length, 5);
    }
  });

  /* An id this layer cannot phrase is not described by a guess. */
  it("says nothing at all about a comparison it does not recognise", () => {
    const unknown: AssessedMoney = {
      state: "available",
      comparisons: [
        {
          comparison: {
            id: "something-later", currency: "USD",
            left: { label: "A", n: 20, netPnlMinor: 100, grossAbsMinor: 2_000, wins: 14, losses: 6, largestAbsMinor: 200 },
            right: { label: "B", n: 20, netPnlMinor: -100, grossAbsMinor: 2_000, wins: 6, losses: 14, largestAbsMinor: 200 },
          },
          evidence: { tier: "strong", vetoes: [], effect: 0.4 },
        },
      ],
    };
    assert.deepEqual(findings(factsWith(unknown)), []);
  });

  /* A side that decided nothing is not a comparison, whatever tier the engine reached. */
  it("refuses a question whose side decided nothing", () => {
    const flat: AssessedMoney = {
      state: "available",
      comparisons: [
        {
          comparison: {
            id: "adherence-money", currency: "USD",
            left: { label: "Followed", n: 20, netPnlMinor: 0, grossAbsMinor: 0, wins: 0, losses: 0, largestAbsMinor: 0 },
            right: { label: "Not followed", n: 20, netPnlMinor: 0, grossAbsMinor: 0, wins: 0, losses: 0, largestAbsMinor: 0 },
          },
          evidence: { tier: "strong", vetoes: [], effect: 0 },
        },
      ],
    };
    assert.equal(findings(factsWith(flat))[0]?.state, "not-yet");
  });

  it("has a distinct sentence for every guardrail, quoting no refused group size", () => {
    const seen = new Set<string>();
    for (const veto of ["too-few-reviewed", "group-too-small", "groups-imbalanced", "effect-too-small", "outlier-dominates"] as VetoReason[]) {
      const [item] = findings(factsWith(refused([veto]), { reviewed: 14 }));
      assert.equal(item?.state, "not-yet");
      if (item?.state !== "not-yet") continue;
      assert.equal(seen.has(item.reason), false, `${veto} must read differently`);
      seen.add(item.reason);
      assert.doesNotMatch(item.reason, /\b3 trades\b|\b2 trades\b/, veto);
    }
    assert.equal(seen.size, 5);
  });

  /* Something to do beats the end of the road, when both are true. */
  it("names the most actionable guardrail when several fired", () => {
    const [item] = findings(factsWith(refused(["effect-too-small", "too-few-reviewed"]), { reviewed: 9 }));
    if (item?.state !== "not-yet") return assert.fail("expected a refusal");
    assert.match(item.reason, /until 20 trades/);
    assert.deepEqual(item.progress?.dots, [
      { key: "held", n: 9, tone: "held" },
      { key: "wanting", n: 11, tone: "wanting" },
    ]);
  });

  /* Past the floor there is nothing to walk toward, and a full field would say otherwise. */
  it("draws the walk only where the floor is what stands in the way", () => {
    for (const veto of ["group-too-small", "groups-imbalanced", "effect-too-small", "outlier-dominates"] as VetoReason[]) {
      const [item] = findings(factsWith(refused([veto])));
      if (item?.state !== "not-yet") return assert.fail(veto);
      assert.equal(item.progress, null, veto);
    }
  });

  it("still puts every question when money is unavailable, and says which fault it is", () => {
    for (const reason of ["mixed-currency", "out-of-safe-range", "unreadable-evidence", "no-reviews"] as MoneyUnavailable[]) {
      const asked = findings(factsWith({ state: "unavailable", reason }));
      assert.deepEqual(asked.map((item) => item.id), [...QUESTIONS_ASKED]);

      for (const item of asked) {
        assert.equal(item.state, "not-yet");
        if (item.state !== "not-yet") continue;
        assert.equal(item.reason, moneyRefusal(reason).text, reason);
        assert.equal(item.tone, moneyRefusal(reason).tone === "fault" ? "fault" : "gate", reason);
        assert.deepEqual(item.gates, [], "there was no comparison to position");
      }
    }
  });

  it("answers each of the four money situations differently, and blames nobody", () => {
    const seen = new Set<string>();
    for (const reason of ["no-reviews", "mixed-currency", "out-of-safe-range", "unreadable-evidence"] as MoneyUnavailable[]) {
      seen.add(moneyRefusal(reason).text);
      assert.doesNotMatch(moneyRefusal(reason).text, /\byou\b/i, reason);
    }
    assert.equal(seen.size, 4);
    assert.equal(moneyRefusal("out-of-safe-range").tone, "fault");
    assert.equal(moneyRefusal("mixed-currency").tone, "quiet");
  });
});

/* ──────────────────────────────────────────────────────────────── the working ───── */

describe("the tests a claim had to pass", () => {
  const assessed = {
    comparison: {
      id: "adherence-money",
      currency: "USD",
      left: { label: "Followed", n: 30, netPnlMinor: 40_000, grossAbsMinor: 400_000, wins: 21, losses: 9, largestAbsMinor: 20_000 },
      right: { label: "Not followed", n: 24, netPnlMinor: -20_000, grossAbsMinor: 300_000, wins: 8, losses: 16, largestAbsMinor: 18_000 },
    },
  };
  const gatesFor = (vetoes: VetoReason[], answered: boolean, reviewed = 61) =>
    guardrails(
      { ...assessed, evidence: { tier: answered ? "strong" : "insufficient", vetoes, effect: 0.36 } },
      quality({ reviewed }),
      answered,
    );
  const by = (gates: Gate[], id: GateId) => gates.find((gate) => gate.id === id)!;

  it("names one gate for each guardrail the engine can fire", () => {
    assert.deepEqual(gatesFor([], true).map((gate) => gate.id), [
      "reviewed", "group", "balance", "effect", "concentration",
    ]);
  });

  /* Most actionable first, so the eye reaches what a trader can change first. */
  it("names the guardrails in the order the engine would have them fixed", () => {
    assert.equal(blockingGate(["effect-too-small", "too-few-reviewed"]), "reviewed");
    assert.equal(blockingGate(["effect-too-small", "outlier-dominates"]), "concentration");
    assert.equal(blockingGate(["effect-too-small"]), "effect");
    assert.equal(blockingGate([]), null);
  });

  /* A threshold evaluated twice is a threshold that can disagree with itself. */
  it("takes every verdict from the engine rather than re-deciding it", () => {
    const gates = gatesFor(["too-few-reviewed", "group-too-small"], false, 12);
    assert.equal(by(gates, "reviewed").state, "blocking");
    assert.equal(by(gates, "group").state, "unmet");
    assert.equal(by(gates, "balance").state, "met");
  });

  /*
   * The withholding rule. Separation and concentration measure an outcome, so on a
   * comparison the engine threw out they report nothing at all — saying "the gap cleared the
   * noise floor" about a refused comparison is a partial finding in a diagnostic's clothing.
   */
  it("reports no outcome figure for a comparison the engine refused", () => {
    const gates = gatesFor(["too-few-reviewed"], false, 12);
    for (const id of ["effect", "concentration"] as const) {
      assert.equal(by(gates, id).reads, null, id);
      assert.equal(by(gates, id).state, "withheld", id);
    }
    /* The volume guardrails still report: those are facts about the record. */
    for (const id of ["reviewed", "group", "balance"] as const) {
      assert.notEqual(by(gates, id).reads, null, id);
    }
  });

  it("still names an outcome guardrail that is itself the blocker, without quantifying it", () => {
    const gates = gatesFor(["effect-too-small"], false);
    assert.equal(by(gates, "effect").state, "blocking");
    assert.equal(by(gates, "effect").reads, null);
    assert.equal(by(gates, "concentration").state, "withheld");
  });

  it("reports everything once the comparison was answered", () => {
    for (const gate of gatesFor([], true)) {
      assert.equal(gate.state, "met", gate.id);
      assert.notEqual(gate.reads, null, gate.id);
      assert.ok(gate.threshold.length > 10, gate.id);
    }
    assert.match(by(gatesFor([], true), "effect").reads!, /36 points apart/);
    assert.match(by(gatesFor([], true), "concentration").reads!, /largest is 6%/);
  });
});

/* ────────────────────────────────────────────────────────────── how you trade ───── */

describe("the two questions every review asks", () => {
  it("names every answer the trader could have given, zeroes included", () => {
    const [adherence, execution] = tallies(
      quality({ adherence: { yes: 61, partly: 0, no: 0 }, adherenceRate: rate(61, 61) }),
    );
    assert.deepEqual(
      adherence?.segments.map((segment) => [segment.key, segment.label, segment.n]),
      [["yes", "Yes", 61], ["partly", "Partly", 0], ["no", "No", 0]],
    );
    assert.deepEqual(execution?.segments.map((segment) => segment.label), ["Clean", "Okay", "Poor"]);
  });

  it("hands over the engine's own arithmetic rather than dividing anything itself", () => {
    const facts = quality();
    for (const tally of tallies(facts)) {
      assert.equal(tally.of, facts.reviewed);
      assert.equal(tally.segments.reduce((sum, s) => sum + s.n, 0), facts.reviewed);
      for (const segment of tally.segments) {
        assert.deepEqual(segment.share, rate(segment.n, facts.reviewed));
      }
    }
  });

  /*
   * "Partly" is the most interesting bucket on the screen and the easiest to misread. The
   * direct money comparison deliberately leaves it out of both sides; the chapter says so
   * outright rather than leaving it to be discovered.
   */
  it("says how the engine treats the middle answer, with its own count", () => {
    const [adherence, execution] = tallies(quality());
    assert.match(adherence!.note, /left out of Vertsai's direct followed against not-followed comparison/);
    assert.match(adherence!.note, /on 9 of 61 reviewed trades/);
    assert.match(execution!.note, /counted as not clean wherever Vertsai compares/);
    assert.match(execution!.note, /on 15 of 61 reviewed trades/);
  });

  it("never counts Partly as followed, nor Okay as clean", () => {
    const [adherence] = tallies(quality({ adherence: { yes: 10, partly: 40, no: 11 } }));
    assert.match(adherence!.sentence, /followed your plan on 10 of 61/);
  });

  /*
   * The picture waits; the counts never do. A band two thirds filled off three answers reads
   * as a law, so below the engine's own smallest group there is no band at all.
   */
  it("draws no proportion from a sample smaller than the engine's own floor", () => {
    const tiny = (n: number) =>
      quality({ reviewed: n, trades: n, coverage: rate(n, n), adherence: { yes: n, partly: 0, no: 0 } });

    for (const n of [1, EVIDENCE.minGroup.early - 1]) {
      for (const tally of tallies(tiny(n))) {
        assert.equal(tally.drawable, false, `${n} is too few`);
        assert.equal(tally.segments.length, 3, "the counts are never withheld");
      }
    }
    for (const tally of tallies(tiny(EVIDENCE.minGroup.early))) {
      assert.equal(tally.drawable, true, "at the floor it draws");
    }
    assert.equal(drawableFrom(EVIDENCE.minGroup.early - 1), false);
    assert.equal(drawableFrom(EVIDENCE.minGroup.early), true);
  });

  it("has nothing to show before anything is reviewed", () => {
    assert.deepEqual(tallies(quality({ reviewed: 0 })), []);
  });
});

/* ──────────────────────────────────────────────────────────────── your setups ───── */

describe("how each setup was run", () => {
  const setup = (id: string, reviewed: number, yes: number): SetupFacts => ({
    setupId: id,
    reviewed,
    adherence: { yes, partly: 0, no: reviewed - yes },
    adherenceRate: rate(yes, reviewed),
  });

  it("says how often each was followed, with both numbers and the verb", () => {
    const [row] = setupRows([setup("s1", 24, 17)], new Map([["s1", "Failed reclaim short"]]));
    assert.equal(row!.name, "Failed reclaim short");
    assert.equal(row!.compact, "17 of 24 followed");
    assert.equal(row!.sentence, "Followed on 17 of 24 reviewed trades.");
    assert.equal(row!.percent, "71%");
  });

  /* A share drawn from four reviews reads as a law. The counts stay; only the figure waits. */
  it("quotes no percentage for a setup under the engine's own floor", () => {
    const [row] = setupRows([setup("s1", 4, 4)], new Map());
    assert.equal(row!.percent, null);
    assert.equal(row!.drawable, false);
    assert.equal(row!.compact, "4 of 4 followed");
  });

  it("keeps the history of a setup that has been removed", () => {
    const [row] = setupRows([setup("gone", 9, 5)], new Map());
    assert.equal(row!.name, REMOVED_SETUP);
    assert.equal(row!.inPlaybook, false);
    assert.equal(row!.reviewed, 9);

    const [present] = setupRows([setup("present", 9, 5)], new Map([["present", "Present"]]));
    assert.equal(present!.inPlaybook, true);
  });

  /* Length is the sample, so a perfect record on three cannot look like one on forty. */
  it("draws each band to what its setup carries, against the busiest", () => {
    const rows = setupRows([setup("s1", 40, 30), setup("s2", 10, 10)], new Map());
    assert.deepEqual(rows[0]!.extent, rate(40, 40));
    assert.deepEqual(rows[1]!.extent, rate(10, 40));
  });

  it("makes no claim about money, win rate or which setup is best", () => {
    const [row] = setupRows([setup("s1", 24, 17)], new Map([["s1", "X"]]));
    assert.doesNotMatch(JSON.stringify(row), /profit|\$|win rate|best|worst/i);
  });

  /*
   * Phase 4A attributes a review to a setup only where the provenance can be established, so
   * a trader looking at this table deserves to know how much of their trading is not in it.
   */
  it("states how much of the record is filed under a setup at all", () => {
    const view = setupView([setup("s1", 20, 10)], new Map(), quality({ reviewed: 61 }), "");
    assert.equal(view.attributed.n, 20);
    assert.equal(view.attributed.of, 61);
    assert.match(view.attributed.sentence, /^20 of your 61 reviewed trades could be attributed/);
    assert.match(view.attributed.sentence, /The other 41 were reviewed against a plan/);
  });

  /* "The rest" needs a rest. Printing one anyway sends a trader hunting for nothing. */
  it("says so plainly when every review is attributed", () => {
    const view = setupView([setup("s1", 61, 30)], new Map(), quality({ reviewed: 61 }), "");
    assert.match(view.attributed.sentence, /^Every one of your 61 reviewed trades/);
    assert.doesNotMatch(view.attributed.sentence, /The other/);
  });

  it("opens the setup that was asked for, and nothing it does not have", () => {
    const setups = [setup("s1", 20, 10), setup("s2", 9, 9)];
    assert.equal(setupView(setups, new Map(), quality(), "s2").selected?.setupId, "s2");
    for (const bad of ["", "nope", 7, null, undefined]) {
      assert.equal(setupView(setups, new Map(), quality(), bad).selected, null, String(bad));
    }
  });

  it("bounds the list and states what it left out", () => {
    const many = Array.from({ length: LEDGER_ROWS + 3 }, (_, i) => setup(`s${i}`, 20 - i, 10));
    const view = setupView(many, new Map(), quality(), "");
    assert.equal(view.rows.length, LEDGER_ROWS);
    assert.match(view.remainder!, /^3 more setups carry \d+ reviewed trades between them\.$/);

    assert.equal(setupView(many.slice(0, LEDGER_ROWS), new Map(), quality(), "").remainder, null);
    assert.match(
      setupView(many.slice(0, LEDGER_ROWS + 1), new Map(), quality(), "").remainder!,
      /^1 more setup carries \d+ reviewed trades?\.$/,
    );
  });
});

/* ──────────────────────────────────────────────────────────── what you notice ───── */

describe("what the trader keeps naming", () => {
  it("ranks by frequency and draws against the most-named", () => {
    const view = noticedView(quality())!;
    assert.deepEqual(
      view.rows.map((row) => [row.label, row.n]),
      [["Hesitation", 11], ["Late entry", 7], ["Impatience", 4]],
    );
    assert.equal(view.peak, 11);
    assert.deepEqual(view.rows[1]!.share, rate(7, 11));
  });

  /*
   * "None" is the assertion that nothing else affected the trade, not a fourteenth
   * observation. Ranked beside them it would put "you noticed nothing" into competition with
   * "you noticed hesitation".
   */
  it("keeps None out of the ranking and states it as the count it is", () => {
    const view = noticedView(quality())!;
    assert.equal(view.rows.some((row) => row.label === "Nothing"), false);
    assert.equal(view.nothing?.n, 31);
    assert.match(view.nothing!.sentence, /^31 reviews say nothing else affected the trade\.$/);
    assert.equal(noticedView(quality({ factors: { ...quality().factors, none: 0 } }))!.nothing, null);
  });

  /* Its own denominator, because Phase 4A counts these against the reviews that answered. */
  it("quotes the behavioural denominator and accounts for the reviews that did not", () => {
    const view = noticedView(quality())!;
    assert.equal(view.basis, "53 of 61 reviews answered what they noticed.");
    assert.match(view.unanswered!, /^8 reviews carry no readable answer/);
    assert.equal(noticedView(quality({ factorsRead: 61 }))!.unanswered, null);
  });

  it("has nothing to show when nobody named anything", () => {
    const silent = quality({
      factors: {
        hesitation: 0, impatience: 0, fomo: 0, fear: 0, overconfidence: 0, revenge: 0,
        distraction: 0, "changed-plan": 0, "poor-sizing": 0, "early-entry": 0,
        "late-entry": 0, "early-exit": 0, "late-exit": 0, none: 0,
      },
    });
    assert.equal(noticedView(silent), null);
  });
});

/* ──────────────────────────────────────────────────────────────── the record ───── */

describe("what it was all read from", () => {
  const window = (over: Partial<EvidenceWindow> = {}): EvidenceWindow => ({
    tradesRead: 52, tradesTotal: 52, truncated: false,
    oldestTradingDay: "2026-01-04", newestTradingDay: "2026-03-30", ...over,
  });

  it("writes the span the way trading days are written everywhere else", () => {
    assert.equal(windowSentence(window()), "2026-01-04 — 2026-03-30");
    assert.equal(
      windowSentence(window({ oldestTradingDay: "2026-02-02", newestTradingDay: "2026-02-02" })),
      "2026-02-02",
    );
    assert.equal(windowSentence(window({ oldestTradingDay: null, newestTradingDay: null })), null);
  });

  /*
   * A figure drawn from the most recent four hundred trades of twelve hundred is a different
   * claim from one drawn from all of them, and a trader who is not told cannot know which.
   */
  it("states truncation rather than implying a lifetime", () => {
    assert.match(
      scopeSentence(window({ tradesRead: 400, tradesTotal: 1_204, truncated: true })),
      /^The most recent 400 of 1204 trades on this account\.$/,
    );
    assert.match(scopeSentence(window()), /^All 52 trades on this account\.$/);
    assert.equal(scopeSentence(window({ tradesTotal: 0 })), "No trades recorded on this account yet.");
  });

  it("draws coverage from the engine's own rate, with both counts beside it", () => {
    const view = recordView(factsWith({ state: "unavailable", reason: "no-reviews" }));
    assert.deepEqual(view.coverage.segments[0]!.share, quality().coverage);
    assert.equal(view.coverage.segments.reduce((sum, s) => sum + s.n, 0), quality().trades);
    assert.match(view.coverage.sentence, /^61 of 84 trades Vertsai read carry a review\.$/);
  });

  it("says why the census is not drawn, rather than drawing nothing", () => {
    const view = recordView(factsWith({ state: "unavailable", reason: "no-reviews" }));
    assert.equal(view.activity, null);
    assert.match(view.activityNote!, /No trading days could be placed in time yet\./);
  });
});

describe("the census, shaped for drawing", () => {
  const months = (n: number, trades = 4) =>
    Array.from({ length: n }, (_, i) => ({
      month: `2026-${String(i + 1).padStart(2, "0")}`, trades, reviewed: 2,
    }));

  it("draws nothing from a window too short, or one holding no trades", () => {
    assert.equal(activityShape(months(ACTIVITY_MIN_MONTHS - 1)), null);
    assert.notEqual(activityShape(months(ACTIVITY_MIN_MONTHS)), null);
    assert.equal(activityShape(months(8, 0)), null);
  });

  it("scales to the busiest month and says so rather than implying an axis", () => {
    const periods = months(6);
    periods[3]!.trades = 19;
    const shape = activityShape(periods)!;
    assert.equal(shape.peak, 19);
    assert.match(shape.description, /drawn against the busiest of them/);
    assert.match(shape.description, /Heights are relative/);
  });

  /*
   * A month of trading sits far below every floor in EVIDENCE. A stroke drawn between two
   * census counts would be the most persuasive wrong thing this product could show somebody.
   */
  it("says nothing about a trend, an average or an improvement", () => {
    const shape = activityShape(months(9))!;
    assert.doesNotMatch(shape.description, /trend|improv|average|rising|falling|better|worse/i);
    assert.match(shape.description, /nothing here compares one month with another/);
  });

  it("marks calendar years and never the first column", () => {
    const periods = [
      { month: "2025-11", trades: 3, reviewed: 1 }, { month: "2025-12", trades: 3, reviewed: 1 },
      { month: "2026-01", trades: 3, reviewed: 1 }, { month: "2026-02", trades: 3, reviewed: 1 },
      { month: "2026-03", trades: 3, reviewed: 1 }, { month: "2026-04", trades: 3, reviewed: 1 },
    ];
    assert.deepEqual(activityShape(periods)!.years, [false, false, true, false, false, false]);
    assert.equal(activityShape(months(6))!.years[0], false);
  });

  it("quotes its own totals rather than a figure from somewhere else", () => {
    const shape = activityShape(months(7))!;
    assert.equal(shape.trades, 28);
    assert.equal(shape.reviewed, 14);
    assert.match(shape.description, /28 trades in all, 14 reviewed/);
  });
});

/* ────────────────────────────────────────────────────── nothing claims a cause ───── */

describe("nothing here claims a cause", () => {
  const BANNED =
    /\b(because|cause|causes|caused|causing|due to|leads? to|led to|drives?|driving|results? in|makes you|made you|improves?|improving|hurts?|hurting|helps?|helping|better when|worse when|therefore|thus|proves?|guarantees?)\b/i;

  function everyClaim(): string[] {
    const facts = strongEvidence();
    const claims: string[] = [
      ...chapters(facts).flatMap((chapter) => [chapter.name, chapter.about, chapter.figure]),
      ...tallies(quality()).flatMap((tally) => [
        tally.label, tally.question, tally.sentence, tally.note,
        ...tally.segments.map((segment) => segment.label),
      ]),
      noticedView(quality())!.basis,
      noticedView(quality())!.unanswered ?? "",
      noticedView(quality())!.nothing?.sentence ?? "",
      ...noticedView(quality())!.rows.map((row) => row.label),
      scopeSentence(facts.window),
      recordView(facts).coverage.sentence,
      activityShape(
        Array.from({ length: 7 }, (_, i) => ({ month: `2026-0${i + 1}`, trades: 4, reviewed: 2 })),
      )!.description,
      setupView(facts.setups, new Map(), facts.quality, "").attributed.sentence,
      ...setupRows(facts.setups, new Map()).flatMap((row) => [row.sentence, row.compact]),
    ];

    for (const item of findings(facts)) {
      claims.push(item.question, item.about);
      if (item.state === "found") {
        claims.push(item.statement, item.basis, item.tierLabel, item.separation);
        for (const side of item.populations) claims.push(side.label, side.reading);
      } else {
        claims.push(item.reason);
      }
      for (const gate of item.gates) claims.push(gate.label, gate.threshold, gate.reads ?? "");
    }

    for (const veto of ["too-few-reviewed", "group-too-small", "groups-imbalanced", "effect-too-small", "outlier-dominates"] as VetoReason[]) {
      for (const item of findings(factsWith(refused([veto]), { reviewed: 14 }))) {
        if (item.state === "not-yet") claims.push(item.reason);
      }
    }

    for (const reason of ["no-reviews", "mixed-currency", "out-of-safe-range", "unreadable-evidence"] as MoneyUnavailable[]) {
      claims.push(moneyRefusal(reason).text);
    }

    return claims.filter(Boolean);
  }

  /*
   * The disclaimer is the one place the word "cause" belongs, so it is removed before the
   * sweep rather than the sweep being loosened.
   */
  const DISCLAIMER = "This is an association, not a cause.";

  it("uses no causal verb in any statement about the trader", () => {
    const claims = everyClaim();
    assert.ok(claims.length > 60, "the sweep must actually cover something");
    for (const claim of claims) {
      assert.doesNotMatch(claim.replace(DISCLAIMER, ""), BANNED, claim);
    }
  });

  it("still says plainly that it is not a cause", () => {
    const found = findings(strongEvidence()).filter((item) => item.state === "found");
    assert.ok(found.length > 0);
    for (const item of found) {
      if (item.state !== "found") continue;
      assert.ok(item.basis.includes(DISCLAIMER), item.basis);
    }
  });

  /*
   * Every claim about the trader that counts something says what it counted out of. A
   * threshold the engine published is not a claim about the trader, so those are exempt —
   * and named, so the exemption cannot quietly widen.
   */
  it("never quotes a percentage about the trader without the counts behind it", () => {
    const thresholds = new Set(
      findings(strongEvidence()).flatMap((item) => item.gates.map((gate) => gate.threshold)),
    );

    for (const claim of everyClaim()) {
      if (!/%/.test(claim) || thresholds.has(claim)) continue;
      assert.match(claim, /\d+ of \d+|largest is/, claim);
    }
  });
});
