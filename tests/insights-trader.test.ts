import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { buildDataset, type SourceAccount, type SourceTrade } from "../lib/insights/dataset.ts";
import { DIRECTIVE, TRADER_VIEW } from "../lib/insights/directive.ts";
import type { Detector } from "../lib/insights/detectors/shared.ts";
import { investigate, publish, rank, runInsights, type Accepted } from "../lib/insights/orchestrator.ts";
import { questionOf, runTraderInsights, type AccountRun } from "../lib/insights/trader.ts";
import type { InsightsReport } from "../lib/insights/types.ts";
import { insightsView } from "../lib/insights/view.ts";
import { history, noise } from "./helpers/insights-data.ts";

/*
 * All accounts is the trader-level view: the trader's trading as a whole, each account's own
 * findings, and patterns seen separately in several accounts. Never every account poured into
 * one bucket, and never money from different accounts added together.
 */

const NOW = new Date("2026-10-07T12:00:00Z");
const zone = (id: string): SourceAccount => ({ id, timezone: "America/New_York" });

/** The trade right after a loss is planted to lose far more often (or, flipped, to win). */
const afterLoss = (accountId: string, seed: number, extra: Partial<Parameters<typeof history>[0]> = {}, flipped = false) =>
  history({
    seed,
    days: 70,
    perDay: [3, 5],
    accountId,
    outcome: (i, r) => (i.afterLoss ? (r() < (flipped ? 0.8 : 0.22) ? 1 : -1) * (6_000 + Math.round(r() * 6_000)) : noise(r)),
    ...extra,
  });

const quiet = (accountId: string, seed: number, days: number, extra: Partial<Parameters<typeof history>[0]> = {}) =>
  history({ seed, days, perDay: [2, 4], accountId, outcome: (_, r) => noise(r), ...extra });

function accountRun(accountId: string, trades: SourceTrade[]): AccountRun {
  const options = { scope: { kind: "account" as const, accountId }, datasetVersion: `v-${accountId}`, now: NOW };
  const investigated = investigate(buildDataset(trades, [zone(accountId)], {}, { truncated: false }), options, { kind: "account", accountId });
  return { accountId, investigated, report: publish(investigated, options) };
}

function allAccounts(byAccount: Record<string, SourceTrade[]>): { report: InsightsReport; runs: AccountRun[] } {
  const ids = Object.keys(byAccount);
  const runs = ids.map((id) => accountRun(id, byAccount[id]!));
  const together = ids.flatMap((id) => byAccount[id]!);
  const pooled = buildDataset(together, ids.map(zone), {}, { truncated: false });
  return { report: runTraderInsights(pooled, runs, { scope: { kind: "all" }, datasetVersion: "v-all", now: NOW }), runs };
}

const AFTER_LOSS = "behaviour.after-loss:next-trade";

describe("All accounts: account findings are kept, as the account shows them", () => {
  it("a pattern one account has on its own appears under that account, with its own figures and currency", () => {
    const { report, runs } = allAccounts({
      A: afterLoss("A", 11),
      B: quiet("B", 12, 15, { capitalKind: "evaluation" }),
    });
    assert.equal(report.coverage.money, null, "cash and evaluation are never one money basis");
    const own = runs[0]!.report.insights.find((i) => questionOf(i.key) === AFTER_LOSS)!;
    assert.ok(own, "account A finds its own planted pattern");
    const shown = report.insights.find((i) => questionOf(i.key) === AFTER_LOSS)!;
    assert.deepEqual(shown.origin, { kind: "account", accountId: "A" });
    assert.equal(shown.id, `${own.key}@A`);
    assert.deepEqual(shown.basis, { capitalKind: "cash", currency: "USD" });
    assert.equal(shown.observation, own.observation, "the same words as A's own view");
    assert.deepEqual(shown.evidence, own.evidence, "the same figures as A's own view");
  });

  it("a pattern only one account has is labelled with that account, even when pooling carries it into the whole", () => {
    /* Fridays planted in A only; B is as large, so the pooled data also shows a Friday edge. */
    const fridays = history({ seed: 51, days: 70, perDay: [3, 5], accountId: "A", outcome: (i, r) => (i.weekday === 4 ? (r() < 0.82 ? 1 : -1) * (6_000 + Math.round(r() * 6_000)) : noise(r)) });
    const { report, runs } = allAccounts({ A: fridays, B: quiet("B", 52, 70, { perDay: [3, 5], capitalKind: "evaluation" }) });
    const question = "timing.weekday:4";
    assert.ok(runs[0]!.report.insights.some((i) => questionOf(i.key) === question), "A finds its own Friday edge");
    const shown = report.insights.filter((i) => questionOf(i.key) === question);
    assert.equal(shown.length, 1);
    assert.deepEqual(shown[0]!.origin, { kind: "account", accountId: "A" }, "never presented as the trader's trading as a whole");
  });

  it("with one account trading, All accounts is that account's findings, under its name, uncapped", () => {
    const { report, runs } = allAccounts({ A: afterLoss("A", 11), B: [] });
    assert.deepEqual(
      report.insights.map((i) => i.id),
      runs[0]!.report.insights.map((i) => `${i.key}@A`),
    );
    assert.ok(report.insights.every((i) => i.origin.kind === "account"));
  });
});

describe("All accounts: the same pattern in several accounts", () => {
  it("becomes one finding across accounts, each account on its own measure, never added together", () => {
    const { report } = allAccounts({
      A: afterLoss("A", 11),
      B: afterLoss("B", 21, { currency: "CAD", start: "2026-04-06" }),
    });
    const same = report.insights.filter((i) => questionOf(i.key) === AFTER_LOSS);
    assert.equal(same.length, 1, "one finding for the question, not one per account plus a trader-wide one");
    const across = same[0]!;
    assert.equal(across.origin.kind, "accounts");
    assert.deepEqual(across.origin.kind === "accounts" && [...across.origin.accountIds].sort(), ["A", "B"]);
    assert.equal(across.basis, null);
    assert.equal(across.evidence.subject.netMinor, null, "no combined money");
    assert.equal(across.evidence.subject.avgMinor, null);
    assert.equal(across.evidence.subject.winRate, null, "no pooled rate presented as a figure either");
    assert.equal(across.visual?.kind, "accounts");
    const rows = across.visual?.kind === "accounts" ? across.visual.rows : [];
    assert.deepEqual(rows.map((r) => `${r.accountId}:${r.currency}`).sort(), ["A:USD", "B:CAD"], "each account in its own currency, side by side");
    for (const row of rows) assert.ok(row.subjectTrades >= DIRECTIVE.minSubjectTrades, "each account met the evidence rules on its own");
  });

  it("accounts that disagree are never summarised as a trader-wide finding", () => {
    const { report } = allAccounts({
      A: afterLoss("A", 11),
      B: afterLoss("B", 31, { start: "2026-04-06" }, true),
    });
    assert.ok(!report.insights.some((i) => questionOf(i.key) === AFTER_LOSS && i.origin.kind !== "account"));
    /* Each account's own answer still stands, labelled with its account. */
    assert.ok(report.insights.some((i) => i.id === `${AFTER_LOSS}:opportunity@A`));
    assert.ok(report.insights.some((i) => i.id === `${AFTER_LOSS}:strength@B`));
  });
});

describe("All accounts: selection and honesty", () => {
  const scenarios = () => [
    allAccounts({ A: afterLoss("A", 11), B: quiet("B", 12, 15, { capitalKind: "evaluation" }) }),
    allAccounts({ A: afterLoss("A", 11), B: afterLoss("B", 21, { currency: "CAD", start: "2026-04-06" }) }),
    allAccounts({ A: afterLoss("A", 11), B: afterLoss("B", 31, { start: "2026-04-06" }, true), C: quiet("C", 41, 40) }),
  ];

  it("stays controlled: at most six, two per family, three per account, every id unique", () => {
    for (const { report } of scenarios()) {
      assert.ok(report.insights.length <= DIRECTIVE.maxPublished);
      const per = (pick: (i: (typeof report.insights)[0]) => string | null) => {
        const counts = new Map<string, number>();
        for (const i of report.insights) {
          const k = pick(i);
          if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
        }
        return Math.max(0, ...counts.values());
      };
      assert.ok(per((i) => i.family) <= DIRECTIVE.maxPerFamily);
      assert.ok(per((i) => (i.origin.kind === "account" ? i.origin.accountId : null)) <= TRADER_VIEW.maxPerAccount);
      assert.equal(new Set(report.insights.map((i) => i.id)).size, report.insights.length);
    }
  });

  it("states money only where one account's money basis backs it", () => {
    for (const { report } of scenarios()) {
      for (const insight of report.insights) {
        if (insight.basis === null) assert.equal(insight.evidence.subject.avgMinor, null, `${insight.id} states money it has no basis for`);
        if (insight.origin.kind === "trader" && report.coverage.money === null) assert.equal(insight.basis, null);
      }
    }
  });

  it("is deterministic", () => {
    const a = scenarios().map((s) => s.report);
    const b = scenarios().map((s) => s.report);
    assert.deepEqual(a, b);
  });

  it("one account's own view is untouched: its findings are its own, in its own money", () => {
    const trades = afterLoss("A", 11);
    const report = runInsights(buildDataset(trades, [zone("A")], {}, { truncated: false }), { scope: { kind: "account", accountId: "A" }, datasetVersion: "v", now: NOW });
    assert.ok(report.insights.length > 0);
    for (const insight of report.insights) {
      assert.deepEqual(insight.origin, { kind: "account", accountId: "A" });
      assert.equal(insight.id, insight.key);
      assert.deepEqual(insight.basis, report.coverage.money);
    }
  });
});

describe("All accounts: \"Across your trading\" is never mostly one account", () => {
  /* A check that always finds one streak resting on the given trades, so the share is exact. */
  const fixed = (members: (trades: SourceTrade[]) => string[]): Detector => ({
    id: "test.fixed",
    family: "consistency",
    requires: "result",
    applicable: () => null,
    detect: (ctx) => {
      const ids = members(ctx.trades as unknown as SourceTrade[]);
      return [
        {
          candidate: {
            key: "test.fixed:run:strength", family: "consistency", detector: "test.fixed", polarity: "strength", horizon: "recent",
            title: "A planted run", observation: "A planted run.", whyItMatters: "Planted.",
            evidence: { subject: { label: "Run", trades: ids.length, wins: ids.length, losses: 0, winRate: null, netMinor: null, avgMinor: null }, baseline: null, facts: [] },
            sample: { trades: ids.length, baselineTrades: 0, days: 6 }, comparison: null,
            statistics: { metric: "streak", effect: 6, p: null, tests: 1, robust: true }, effectScore: 0.8,
            dateScope: { from: "2026-03-02", to: "2026-03-09" }, references: { tradeIds: [], days: [] }, focus: "Run", visual: null,
          },
          members: new Set(ids),
        },
      ];
    },
  });
  const trades = { A: quiet("A", 61, 30), B: quiet("B", 62, 30) };
  const report = (pick: (trades: SourceTrade[]) => string[]) => {
    const runs = (["A", "B"] as const).map((id) => {
      const options = { scope: { kind: "account" as const, accountId: id }, datasetVersion: "v", now: NOW, detectors: [] };
      const investigated = investigate(buildDataset(trades[id], [zone(id)], {}, { truncated: false }), options, { kind: "account", accountId: id });
      return { accountId: id, investigated, report: publish(investigated, options) };
    });
    const pooled = buildDataset([...trades.A, ...trades.B], [zone("A"), zone("B")], {}, { truncated: false });
    return runTraderInsights(pooled, runs, { scope: { kind: "all" }, datasetVersion: "v", now: NOW, detectors: [fixed(pick)] });
  };

  it("a whole-trading finding resting mostly on one account's trades is not published as the trader's", () => {
    const r = report((all) => all.filter((t) => t.accountId === "A").slice(0, 9).concat(all.filter((t) => t.accountId === "B").slice(0, 1)).map((t) => t.id));
    assert.equal(r.insights.length, 0);
    assert.equal(r.rejected["one-account"], 1);
  });

  it("one resting on several accounts' trades is published, labelled across your trading", () => {
    const r = report((all) => all.filter((t) => t.accountId === "A").slice(0, 5).concat(all.filter((t) => t.accountId === "B").slice(0, 5)).map((t) => t.id));
    assert.equal(r.insights.length, 1);
    assert.deepEqual(r.insights[0]!.origin, { kind: "trader" });
  });
});

describe("All accounts: ranking", () => {
  const item = (id: string, account: string, importance: number) =>
    ({ id, importance, origin: { kind: "account", accountId: account }, confidence: "strong", basis: null, detected: { members: new Set([id]), candidate: { family: "timing", polarity: "strength" } } }) as unknown as Accepted;

  it("breaks a tie by account, so one account's equally strong findings do not crowd another out", () => {
    const order = rank([item("a1", "A", 50), item("a2", "A", 50), item("a3", "A", 50), item("b1", "B", 50), item("b2", "B", 49)]).map((i) => i.id);
    assert.deepEqual(order, ["a1", "b1", "a2", "a3", "b2"]);
  });

  it("never lifts a weaker finding above a stronger one for the sake of diversity", () => {
    const order = rank([item("a1", "A", 60), item("a2", "A", 59), item("b1", "B", 58)]).map((i) => i.id);
    assert.deepEqual(order, ["a1", "a2", "b1"]);
  });
});

describe("All accounts on screen: where each finding came from, in plain words", () => {
  const names = { A: "MAX50", B: "Personal", C: "Swing" };

  it("labels every finding with its origin, and states each in its own currency", () => {
    const { report } = allAccounts({ A: afterLoss("A", 11), B: afterLoss("B", 21, { currency: "CAD", start: "2026-04-06" }), C: quiet("C", 41, 40) });
    const view = insightsView(report, {}, names, false);
    assert.equal(view.scope.kind, "all");
    for (const item of view.all) {
      assert.ok(item.origin, "every All accounts finding says where it was found");
      if (item.origin!.kind === "trader") assert.equal(item.origin!.label, "Across your trading");
      if (item.origin!.kind === "accounts") {
        assert.match(item.origin!.label, /^Across \d accounts$/u);
        assert.ok(item.accounts.length >= 2 && item.accounts.every((a) => a.name in Object.fromEntries(Object.values(names).map((n) => [n, 1]))));
      }
    }
    const one = report.insights.find((i) => i.origin.kind === "account");
    if (one) assert.equal(view.all.find((v) => v.id === one.id)!.currency, one.basis?.currency ?? null);
  });

  it("one account's view carries no origin labels: the chooser already says which account", () => {
    const report = runInsights(buildDataset(afterLoss("A", 11), [zone("A")], {}, { truncated: false }), { scope: { kind: "account", accountId: "A" }, datasetVersion: "v", now: NOW });
    const view = insightsView(report, {}, names, false);
    assert.equal(view.scope.name, "MAX50");
    assert.ok(view.all.every((v) => v.origin === null));
  });

  it("says what a check needs in a trader's words, and never in statistics or software terms", () => {
    const TECHNICAL = /chance|p-value|bonferroni|significan|statistic|detector|orchestrat|candidate|engine|correction/iu;
    const few = runInsights(buildDataset(quiet("A", 5, 8), [zone("A")], {}, { truncated: false }), { scope: { kind: "account", accountId: "A" }, datasetVersion: "v", now: NOW });
    const views = [insightsView(few, {}, names, false), ...[allAccounts({ A: afterLoss("A", 11), B: quiet("B", 12, 15, { capitalKind: "evaluation" }) }).report].map((r) => insightsView(r, {}, names, false))];
    for (const view of views) {
      for (const s of view.method.skipped) {
        assert.match(s.reason, /^(Needs|Checked only within one account)/u);
        assert.doesNotMatch(`${s.label} ${s.reason}`, TECHNICAL);
      }
      for (const item of view.all) assert.doesNotMatch(item.method, TECHNICAL, item.method);
    }
    const screen = readFileSync(new URL("../components/app/insights/InsightsScreen.tsx", import.meta.url), "utf8");
    const explained = screen.slice(screen.indexOf("function HowInsightsWorks"), screen.indexOf("function NotChecked"));
    assert.match(explained, /Vertsai reviews your closed trades/u);
    assert.doesNotMatch(explained, TECHNICAL);
  });
});

describe("All accounts: Coach is told where a finding came from", () => {
  it("an account's finding hands Coach that account; anything wider hands it none", () => {
    const handoff = readFileSync(new URL("../lib/insights/coach-handoff.ts", import.meta.url), "utf8");
    assert.match(handoff, /accountId: origin\.kind === "account" \? origin\.accountId : null/u);
    assert.match(handoff, /In each account, measured on its own/u);
  });
});
