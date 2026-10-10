import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildDataset, type SourceTrade } from "../lib/insights/dataset.ts";
import { DETECTORS } from "../lib/insights/detectors/index.ts";
import { contextFor, recordContextFor, type Detector, type RecordDetector } from "../lib/insights/detectors/shared.ts";
import { investigate, publish, runInsights } from "../lib/insights/orchestrator.ts";
import { readStoredInsights } from "../lib/insights/stored.ts";
import { runTraderInsights } from "../lib/insights/trader.ts";
import type { InsightsReport } from "../lib/insights/types.ts";
import { insightsView } from "../lib/insights/view.ts";
import { NY, history, noise } from "./helpers/insights-data.ts";

/*
 * Insights at its own data boundary: a closed trade whose result is missing (an import still
 * attributing a combined result, an empty field) is counted, never dropped and never guessed. A
 * check that measures results does not run while any trade it would read has none: it is never run
 * on the trades that happen to have one, as if they were all of them. Every other check, and every
 * account whose results are complete, carries on.
 */

const NOW = new Date("2026-10-07T12:00:00Z");
const zone = (id: string) => ({ id, timezone: "America/New_York" });

/** A trader whose trade right after a loss is planted to lose far more often: found when results are complete. */
const afterLoss = (accountId = "acc", seed = 11, extra: Partial<Parameters<typeof history>[0]> = {}) =>
  history({ seed, days: 70, perDay: [3, 5], accountId, outcome: (i, r) => (i.afterLoss ? (r() < 0.22 ? 1 : -1) * (6_000 + Math.round(r() * 6_000)) : noise(r)), ...extra });

/** The same trades with the results at these positions emptied. */
const withMissing = (trades: SourceTrade[], at: number[]) => trades.map((t, i) => (at.includes(i) ? { ...t, netPnlMinor: null } : t));

const one = (trades: SourceTrade[], detectors?: readonly Detector[]) =>
  runInsights(buildDataset(trades, [NY], {}, { truncated: false }), { scope: { kind: "account", accountId: "acc" }, datasetVersion: "v", now: NOW, ...(detectors ? { detectors } : {}) });

const measuresResults = (report: InsightsReport) => report.investigations.filter((i) => DETECTORS.find((d) => d.id === i.detector)?.requires === "result");

describe("Insights data completeness: a missing result is counted, and checks that need results wait", () => {
  it("complete results: the planted pattern is found (the baseline the rest is measured against)", () => {
    const report = one(afterLoss());
    assert.ok(report.insights.some((i) => i.detector === "behaviour.after-loss"));
    assert.ok(DETECTORS.every((d) => d.requires === "result"), "every check today measures results");
  });

  it("one closed trade missing its result: every check that measures results is withheld, none is run on the rest", () => {
    const trades = withMissing(afterLoss(), [40]);
    const report = one(trades);
    assert.equal(report.insights.length, 0, "no finding rests on a silently reduced sample");
    for (const inv of measuresResults(report)) {
      assert.equal(inv.ran, false, inv.detector);
      assert.equal(inv.need, "financial", inv.detector);
    }
    assert.equal(report.status, "no-findings", "the ordinary state, not a report-wide unavailable one");
  });

  it("several trades missing results: the same, and the count is exact", () => {
    const trades = withMissing(afterLoss(), [3, 40, 41, 200]);
    const report = one(trades);
    assert.equal(report.coverage.financialOutcomes?.unknownIndividualOutcomes, 4);
    assert.ok(measuresResults(report).every((i) => !i.ran));
  });

  it("sample sizes never quietly leave out a trade without a result", () => {
    const trades = withMissing(afterLoss(), [40, 41]);
    const report = one(trades);
    assert.equal(report.coverage.trades, trades.length, "every closed trade is counted, known result or not");
    assert.equal(report.coverage.financialOutcomes?.closedTrades, trades.length);
    assert.equal(report.coverage.financialOutcomes?.knownIndividualOutcomes, trades.length - 2);
    const view = insightsView(report, {}, { acc: "Main" }, false);
    assert.match(view.summary, /\(2 still missing a result\)/u, "the page says so, beside the count");
    assert.equal(view.method.missing, 2);
  });

  it("a result that is not a whole number of cents is a missing result, not a dropped trade", () => {
    const trades = afterLoss().map((t, i) => (i === 7 ? { ...t, netPnlMinor: 12.5 } : t));
    const dataset = buildDataset(trades, [NY], {}, { truncated: false });
    assert.equal(dataset.trades.length, trades.length);
    assert.equal(dataset.financialOutcomes?.unknownIndividualOutcomes, 1);
    assert.equal(contextFor(dataset), null, "no context for checks that measure results");
  });

  it("a check that measures results refuses even when called directly with an incomplete context", () => {
    const complete = contextFor(buildDataset(afterLoss(), [NY], {}, { truncated: false }));
    assert.ok(complete);
    const check = DETECTORS.find((d) => d.id === "behaviour.after-loss");
    assert.ok(check && check.requires === "result");
    assert.ok(check.detect(complete).length > 0, "it finds the pattern with every result known");
    const incomplete = { ...complete, financialOutcomes: { status: "incomplete" as const, closedTrades: 10, knownIndividualOutcomes: 9, unknownIndividualOutcomes: 1, dataComplete: true } };
    assert.deepEqual(check.detect(incomplete), []);
    assert.notEqual(check.applicable(incomplete), null);
  });

  it("the analysis window is not a gap: a bounded read with every analysed result known still runs", () => {
    const trades = [...afterLoss(), { ...afterLoss()[0]!, id: "open-1", status: "open", closedAt: null, netPnlMinor: null }];
    const dataset = buildDataset(trades, [NY], {}, { truncated: true });
    assert.equal(dataset.financialOutcomes?.unknownIndividualOutcomes, 0);
    assert.ok(contextFor(dataset), "only unknown analysed results withhold a check, not truncation");
  });
});

describe("Insights data completeness: what does not need results still runs", () => {
  /* A check that reads only the trade records: how many trades there are. It never reads a result. */
  const recordOnly: RecordDetector = {
    id: "test.records",
    family: "consistency",
    requires: "record",
    applicable: () => null,
    detect: (ctx) => {
      const ids = ctx.trades.slice(-30).map((t) => t.id);
      return [
        {
          candidate: {
            key: "test.records:run:strength", family: "consistency", detector: "test.records", polarity: "strength", horizon: "recent",
            title: "A planted record pattern", observation: "Planted.", whyItMatters: "Planted.",
            evidence: { subject: { label: "Run", trades: ids.length, wins: ids.length, losses: 0, winRate: null, netMinor: null, avgMinor: null }, baseline: null, facts: [] },
            sample: { trades: ids.length, baselineTrades: 0, days: 6 }, comparison: null,
            statistics: { metric: "streak", effect: 6, p: null, tests: 1, robust: true }, effectScore: 0.8,
            dateScope: { from: "2026-03-02", to: "2026-03-09" }, references: { tradeIds: [], days: [] }, focus: "Run", visual: null,
          },
          members: new Set(ids),
        },
      ];
    },
  };

  it("an unrelated check runs while the ones that measure results wait", () => {
    const trades = withMissing(afterLoss(), [40]);
    const report = one(trades, [...DETECTORS, recordOnly]);
    assert.equal(report.investigations.find((i) => i.detector === "test.records")?.ran, true);
    assert.ok(report.insights.some((i) => i.detector === "test.records"), "its finding is published");
    assert.ok(!report.insights.some((i) => i.detector !== "test.records"));
    assert.equal(report.status, "ready", "Insights stays available");
    assert.ok(recordContextFor(buildDataset(trades, [NY], {}, { truncated: false }))?.trades.some((t) => t.netPnlMinor === null), "it sees every trade, known result or not");
  });
});

describe("Insights data completeness: All accounts keeps what is safe", () => {
  const runs = (byAccount: Record<string, SourceTrade[]>) =>
    Object.entries(byAccount).map(([id, trades]) => {
      const options = { scope: { kind: "account" as const, accountId: id }, datasetVersion: `v-${id}`, now: NOW };
      const investigated = investigate(buildDataset(trades, [zone(id)], {}, { truncated: false }), options, { kind: "account", accountId: id });
      return { accountId: id, investigated, report: publish(investigated, options) };
    });
  const trader = (byAccount: Record<string, SourceTrade[]>) =>
    runTraderInsights(
      buildDataset(Object.values(byAccount).flat(), Object.keys(byAccount).map(zone), {}, { truncated: false }),
      runs(byAccount),
      { scope: { kind: "all" }, datasetVersion: "v-all", now: NOW },
    );

  it("one account missing a result does not take the others' findings away", () => {
    const report = trader({ A: afterLoss("A", 11), B: withMissing(afterLoss("B", 21, { currency: "CAD", start: "2026-04-06" }), [10]) });
    assert.equal(report.status, "ready");
    assert.ok(report.insights.length > 0);
    for (const insight of report.insights) {
      assert.notEqual(insight.origin.kind, "trader", "nothing about the whole trading is measured across a missing result");
      if (insight.origin.kind === "account") assert.equal(insight.origin.accountId, "A");
      if (insight.origin.kind === "accounts") assert.ok(!insight.origin.accountIds.includes("B"));
    }
    assert.equal(report.coverage.financialOutcomes?.unknownIndividualOutcomes, 1, "and the missing result is still counted");
    assert.deepEqual(report.coverage.missingResults, [{ accountId: "B", trades: 1 }]);
    const view = insightsView(report, {}, { A: "Main", B: "Second" }, false);
    const said = view.method.skipped.find((s) => s.label === "Second");
    assert.ok(said, "the account still missing a result is named where the page says what was not checked");
    assert.match(said.reason, /^1 closed trade is still missing a result/u);
  });

  it("a pattern seen in the complete accounts is counted only against accounts where it could be checked", () => {
    const report = trader({
      A: afterLoss("A", 11),
      B: afterLoss("B", 21, { start: "2026-04-06" }),
      C: withMissing(afterLoss("C", 31, { start: "2026-05-04" }), [5]),
    });
    const across = report.insights.find((i) => i.origin.kind === "accounts");
    assert.ok(across && across.origin.kind === "accounts");
    assert.deepEqual([...across.origin.accountIds].sort(), ["A", "B"]);
    assert.equal(across.origin.of, 2, "C could not be checked, so it is not counted as an account where it was not seen");
  });

  it("if nothing can safely run, the ordinary no-findings state says why, plainly", () => {
    const report = trader({ A: withMissing(afterLoss("A", 11), [1]), B: withMissing(afterLoss("B", 21, { start: "2026-04-06" }), [2]) });
    assert.equal(report.status, "no-findings");
    assert.equal(report.insights.length, 0);
    const view = insightsView(report, {}, { A: "Main", B: "Second" }, false);
    assert.equal(view.method.ran, 0);
    assert.equal(view.method.missing, 2);
    const checks = view.method.skipped.filter((s) => s.label !== "Main" && s.label !== "Second");
    assert.ok(checks.length > 0 && checks.every((s) => s.reason === "Some closed trades are still missing a result."));
    assert.deepEqual(view.method.skipped.filter((s) => s.label === "Main" || s.label === "Second").map((s) => s.label), ["Main", "Second"], "and each account still missing a result is named");
    assert.doesNotMatch(JSON.stringify(view), /financial-unavailable/u, "no technical state reaches the page");
  });
});

describe("Insights data completeness: stored reports", () => {
  const stored = (report: unknown) => readStoredInsights({ report, interpretation: null, hadPrevious: false });

  it("a stored report in the retired report-wide state is recomputed, never shown", () => {
    const old = { ...one(withMissing(afterLoss(), [40])), engineVersion: 8, status: "financial-unavailable" };
    assert.equal(stored(old), null);
  });

  it("a stored report with a missing result is kept only if no finding measured results on it", () => {
    const report = one(withMissing(afterLoss(), [40]));
    assert.ok(stored(report), "the honest report is kept");
    const complete = one(afterLoss());
    const forged = { ...report, insights: complete.insights };
    assert.equal(stored(forged), null, "a finding that measured results over a missing one is refused");
  });
});
