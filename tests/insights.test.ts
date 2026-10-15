import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

import { buildDataset, type SourceTrade } from "../lib/insights/dataset.ts";
import { DIRECTIVE, judge } from "../lib/insights/directive.ts";
import { DETECTORS } from "../lib/insights/detectors/index.ts";
import { buildInterpretationPrompt, forbiddenWording, interpretationVersion, readInterpretation, unsupportedFigures } from "../lib/insights/interpret.ts";
import { INSIGHTS_DAILY_LIMIT } from "../lib/insights/model.ts";
import { runInsights } from "../lib/insights/orchestrator.ts";
import { decideWording } from "../lib/insights/reservation.ts";
import { resolveInsightScope } from "../lib/insights/scope.ts";
import { compareMeans, compareWinRates, corrected, normalTwoSided, studentTwoSided, tally } from "../lib/insights/stats.ts";
import type { StoredInsights } from "../lib/insights/stored.ts";
import { readStoredInsights } from "../lib/insights/stored.ts";
import type { InsightsReport } from "../lib/insights/types.ts";
import { datasetVersion } from "../lib/insights/version.ts";
import { briefObservation, insightsView } from "../lib/insights/view.ts";
import { NY, history, noise } from "./helpers/insights-data.ts";

/*
 * Vertsai Insights: deterministic discovery over a trader's own closed trades. Vertsai computes
 * every finding and figure; the model only words what survived, and its wording is checked.
 */

const NOW = new Date("2026-10-07T12:00:00Z");
const run = (trades: SourceTrade[], setups: Record<string, string> = {}, accounts = [NY]) =>
  runInsights(buildDataset(trades, accounts, setups, { truncated: false }), { scope: { kind: "all" }, datasetVersion: "v1", now: NOW });

/** A trader whose trade right after a loss is planted to lose far more often. */
const afterLossHistory = (seed = 11) =>
  history({ seed, days: 70, perDay: [3, 5], outcome: (i, r) => (i.afterLoss ? (r() < 0.25 ? 1 : -1) * (6_000 + Math.round(r() * 6_000)) : noise(r)) });

describe("stats", () => {
  it("normal and t p-values behave at known points", () => {
    assert.ok(Math.abs(normalTwoSided(1.96) - 0.05) < 0.001);
    assert.ok(Math.abs(normalTwoSided(0) - 1) < 1e-9);
    assert.ok(Math.abs(studentTwoSided(2.228, 10) - 0.05) < 0.002);
    assert.ok(Math.abs(studentTwoSided(1.96, 10_000) - 0.05) < 0.002);
  });

  it("win rates leave breakevens out, and Bonferroni scales and caps", () => {
    const g = tally([{ id: "a", netPnlMinor: 5 }, { id: "b", netPnlMinor: 0 }, { id: "c", netPnlMinor: -5 }]);
    assert.deepEqual([g.wins, g.losses, g.winRate, g.netMinor], [1, 1, 0.5, 0]);
    assert.equal(corrected(0.02, 5), 0.1);
    assert.equal(corrected(0.5, 5), 1);
    assert.equal(compareWinRates(tally([{ id: "a", netPnlMinor: 1 }]), tally([{ id: "b", netPnlMinor: 1 }])), null, "no variance, no test");
    assert.equal(compareMeans([1], [2, 3]), null);
  });
});

describe("orchestrator: depth", () => {
  it("no trades, then too few, before anything is investigated", () => {
    const none = run([]);
    assert.equal(none.status, "no-trades");
    assert.deepEqual(none.investigations, []);
    const few = run(history({ seed: 1, days: 5, perDay: [2, 2], outcome: (_, r) => noise(r) }));
    assert.equal(few.status, "insufficient-history");
    assert.equal(few.tradesNeeded, DIRECTIVE.minTradesForInsights - 10);
    assert.deepEqual(few.insights, []);
  });
});

/** A trade with a realized result: the only kind Insights' figures are computed from. */
type Realized = SourceTrade & { netPnlMinor: number };
const realized = (t: SourceTrade): t is Realized => t.netPnlMinor !== null;

describe("orchestrator: finds what is there, and only that", () => {
  it("pure noise publishes nothing across seeds (false-positive control)", () => {
    let published = 0;
    for (const seed of [2, 3, 4, 5, 6, 7]) published += run(history({ seed, days: 80, perDay: [2, 6], outcome: (_, r) => noise(r) })).insights.length;
    assert.ok(published <= 1, `noise produced ${published} findings`);
  });

  it("a planted after-loss pattern is found, with figures that recompute from the trades", () => {
    const trades = afterLossHistory();
    const report = run(trades);
    const found = report.insights.find((i) => i.detector === "behaviour.after-loss");
    assert.ok(found, "after-loss finding published");
    assert.equal(found.polarity, "opportunity");
    assert.ok(found.statistics.p! < DIRECTIVE.pModerate);
    /* Recompute the subject group independently from the raw trades. */
    const bySession = new Map<string, Realized[]>();
    for (const t of trades.filter(realized)) bySession.set(t.tradingDay, [...(bySession.get(t.tradingDay) ?? []), t]);
    const after: Realized[] = [];
    for (const s of bySession.values()) {
      s.sort((a, b) => a.openedAt.localeCompare(b.openedAt));
      for (let i = 1; i < s.length; i += 1) if (s[i - 1]!.netPnlMinor < 0) after.push(s[i]!);
    }
    assert.equal(found.evidence.subject.trades, after.length);
    assert.equal(found.evidence.subject.netMinor, after.reduce((sum, t) => sum + t.netPnlMinor, 0));
    assert.equal(found.evidence.subject.wins, after.filter((t) => t.netPnlMinor > 0).length);
    assert.match(found.observation, /^On the trade right after a loss, you won \d+% and averaged -\$[\d,.]+ a trade\. On your other trades, you won/u);
  });

  it("is deterministic: the same records give the same report", () => {
    const trades = afterLossHistory(12);
    assert.deepEqual(run(trades), run([...trades].reverse()));
  });

  it("a difference made by one outsized trade is rejected as outlier-driven", () => {
    const trades = history({ seed: 21, days: 60, perDay: [3, 3], outcome: (_, r) => (r() < 0.5 ? 1 : -1) * 5_000 });
    /* One enormous Friday win; every other trade is a coin flip of identical size. */
    const friday = trades.find((t) => new Date(`${t.tradingDay}T00:00:00Z`).getUTCDay() === 5)!;
    friday.netPnlMinor = 2_000_000;
    const report = run(trades);
    assert.equal(report.insights.filter((i) => i.detector === "timing.weekday" && i.title.startsWith("Fridays")).length, 0);
  });

  it("publishes at most the cap, at most two per family, and keeps a qualifying strength", () => {
    const trades = history({
      seed: 31,
      days: 90,
      perDay: [3, 6],
      outcome: (i, r) => {
        let p = 0.5;
        if (i.afterLoss) p -= 0.25;
        if (i.weekday === 1) p -= 0.2;
        if (i.index >= 3) p -= 0.2;
        if (i.setupId === "s1") p += 0.3;
        if (i.symbol === "NQ") p -= 0.15;
        return (r() < p ? 1 : -1) * (5_000 + Math.round(r() * 5_000));
      },
      setups: ["s1", null, null],
    });
    const report = run(trades, { s1: "Opening Drive" });
    assert.ok(report.insights.length <= DIRECTIVE.maxPublished);
    const families = new Map<string, number>();
    for (const i of report.insights) families.set(i.family, (families.get(i.family) ?? 0) + 1);
    assert.ok([...families.values()].every((n) => n <= DIRECTIVE.maxPerFamily));
    assert.ok(report.insights.some((i) => i.polarity === "strength"), "a strength is shown when one qualified");
    assert.ok(report.insights.every((i, n) => n === 0 || report.insights[n - 1]!.importance >= i.importance), "ranked");
    for (const i of report.insights) {
      assert.equal(i.workOn.kind, "development-focus");
      assert.equal(i.workOn.status, "not-available", "Work on this is architected, not built");
    }
  });

  it("every detector's candidates pass back through the directive", () => {
    const report = run(afterLossHistory(13));
    for (const i of report.insights) assert.equal(judge(i).ok, true, i.key);
    assert.equal(DETECTORS.length, 11);
    assert.deepEqual(new Set(DETECTORS.map((d) => d.family)), new Set(["performance-shift", "setup", "timing", "behaviour", "instrument", "consistency"]));
  });

  it("remembers when a finding was first seen", () => {
    const dataset = buildDataset(afterLossHistory(), [NY], {}, { truncated: false });
    const first = runInsights(dataset, { scope: { kind: "all" }, datasetVersion: "a", now: new Date("2026-10-01T00:00:00Z") });
    const seen = Object.fromEntries(first.insights.map((i) => [i.id, i.firstSeenAt]));
    const second = runInsights(dataset, { scope: { kind: "all" }, datasetVersion: "b", now: NOW, previouslySeen: seen });
    for (const i of second.insights) assert.equal(i.firstSeenAt, seen[i.id] ?? NOW.toISOString());
  });
});

describe("money and account boundaries", () => {
  it("mixed capital kinds are never added together: no money basis, money-only checks skipped", () => {
    const cash = history({ seed: 41, days: 40, perDay: [2, 4], outcome: (i, r) => (i.afterLoss ? -7_000 : noise(r)), accountId: "cash" });
    const evalTrades = history({ seed: 42, days: 40, perDay: [2, 4], outcome: (i, r) => (i.afterLoss ? -7_000 : noise(r)), accountId: "eval", capitalKind: "evaluation" });
    const report = run([...cash, ...evalTrades], {}, [{ id: "cash", timezone: "America/New_York" }, { id: "eval", timezone: "America/New_York" }]);
    assert.equal(report.coverage.money, null);
    for (const id of ["consistency.loss-concentration", "consistency.green-run"]) {
      const inv = report.investigations.find((i) => i.detector === id)!;
      assert.equal(inv.ran, false);
      assert.match(inv.skipped!, /different kinds of capital/u);
    }
    for (const i of report.insights) {
      assert.doesNotMatch(i.observation, /\$/u, "no money figure without one money basis");
      assert.equal(i.evidence.subject.netMinor, null);
    }
  });

  it("a scope only ever reads its own accounts' trades; open trades are counted, never analysed", () => {
    const mine = history({ seed: 51, days: 10, perDay: [2, 2], outcome: (_, r) => noise(r), accountId: "mine" });
    const other = history({ seed: 52, days: 10, perDay: [2, 2], outcome: (_, r) => noise(r), accountId: "other" });
    const open = { ...mine[0]!, id: "open-1", status: "open", closedAt: null };
    const dataset = buildDataset([...mine, ...other, open], [{ id: "mine", timezone: "America/New_York" }], {}, { truncated: false });
    assert.ok(dataset.trades.every((t) => t.accountId === "mine"));
    assert.equal(dataset.trades.length, mine.length);
    assert.equal(dataset.openTrades, 1);
  });

  it("the hour a trade opened is read on its own account's clock", () => {
    const [t] = history({ seed: 61, days: 1, perDay: [1, 1], outcome: () => 100, start: "2026-07-06" });
    const ny = buildDataset([t!], [{ id: "acc", timezone: "America/New_York" }], {}, { truncated: false });
    const tokyo = buildDataset([t!], [{ id: "acc", timezone: "Asia/Tokyo" }], {}, { truncated: false });
    assert.equal(ny.trades[0]!.openHour, 9);
    assert.equal(tokyo.trades[0]!.openHour, 22);
  });

  it("scope ids resolve only against the trader's own accounts", () => {
    const owned = [{ id: "a" }, { id: "b" }];
    assert.deepEqual(resolveInsightScope("b", owned), { kind: "account", accountId: "b" });
    assert.deepEqual(resolveInsightScope("someone-elses", owned), { kind: "all" });
    assert.deepEqual(resolveInsightScope("all", [{ id: "a" }]), { kind: "account", accountId: "a" });
    assert.equal(resolveInsightScope("a", []), null);
  });
});

describe("versioning: an unchanged history is never re-analysed or re-worded", () => {
  const base = { scope: { kind: "all" } as const, fingerprint: { count: 10, revisions: 12, net: 500, latest: "2026-10-01T00:00:00.000Z" }, accounts: [{ id: "a", timezone: "America/New_York", capitalKind: "cash", currency: "USD" }], setups: { s: "Pullback" } };
  it("same inputs, same version; any change to trades, accounts, setups or scope, a new one", () => {
    assert.equal(datasetVersion(base), datasetVersion({ ...base, setups: { s: "Pullback" } }));
    const v = datasetVersion(base);
    assert.notEqual(v, datasetVersion({ ...base, fingerprint: { ...base.fingerprint, count: 11 } }), "import");
    assert.notEqual(v, datasetVersion({ ...base, fingerprint: { ...base.fingerprint, revisions: 13 } }), "edit");
    assert.notEqual(v, datasetVersion({ ...base, fingerprint: { ...base.fingerprint, latest: "2026-10-02T00:00:00.000Z" } }), "replace");
    assert.notEqual(v, datasetVersion({ ...base, accounts: [{ ...base.accounts[0]!, timezone: "Europe/London" }] }), "timezone");
    assert.notEqual(v, datasetVersion({ ...base, setups: { s: "Renamed" } }), "setup name");
    assert.notEqual(v, datasetVersion({ ...base, scope: { kind: "account", accountId: "a" } }), "scope");
  });
});

/* ───────────────────────────────────────────────────────────── AI interpretation ───── */

const readyReport = () => run(afterLossHistory());
const gemini = (text: string, extra: Record<string, unknown> = {}) => ({ candidates: [{ finishReason: "STOP", content: { parts: [{ text }] }, ...extra }] });

describe("interpretation: the model words findings, never figures", () => {
  it("the prompt is bounded, carries only published findings' evidence, and no trades", () => {
    const report = readyReport();
    const prompt = buildInterpretationPrompt(report)!;
    assert.ok(prompt.ids.length >= 1 && prompt.ids.length <= 5);
    assert.ok(prompt.user.length <= 9_000);
    assert.doesNotMatch(prompt.user, /acc-t\d{4}/u, "no trade ids or raw trades");
    assert.match(prompt.system, /never why/u);
    assert.equal(buildInterpretationPrompt({ insights: [] }), null);
  });

  it("keeps a valid item, refuses any figure, causation, psychology, unknown ids, titles-only and bad shapes", () => {
    const report = readyReport();
    const prompt = buildInterpretationPrompt(report)!;
    const id = prompt.ids[0]!;
    const body = gemini(
      JSON.stringify({
        items: [
          { id, why: "This shows up across many sessions, so it is worth a closer look at what that next trade looks like." },
          { id, why: "A second item for the same finding is never kept, whatever it says." },
          { id: "made-up", why: "An id Vertsai never sent cannot be worded." },
          { id: prompt.ids[1] ?? id, why: "You won 31% of these, which is worth a look before your next session." },
          { id: prompt.ids[2] ?? id, headline: "A title alone is not wording" },
        ],
      }),
    );
    const read = readInterpretation(body, report, prompt)!;
    assert.deepEqual(Object.keys(read.items), [id]);
    assert.equal(read.refused, 4, "even a figure Vertsai computed is refused: the tiles show the numbers");
    assert.ok(forbiddenWording("You lose because you feel frustrated"));
    assert.ok(forbiddenWording("This leads to bigger losses"));
    assert.ok(!forbiddenWording("Worth a closer look at the next trade"));
    assert.deepEqual(unsupportedFigures("won 31% of 93", "won 31% (93 trades)"), []);
    assert.deepEqual(unsupportedFigures("won 30%", "won 31%"), ["30"]);
  });

  it("refuses a truncated, malformed or thought-only response, and ignores thought parts", () => {
    const report = readyReport();
    const prompt = buildInterpretationPrompt(report)!;
    assert.equal(readInterpretation(gemini("{}", { finishReason: "MAX_TOKENS" }), report, prompt), null);
    assert.equal(readInterpretation(gemini("not json"), report, prompt), null);
    assert.equal(readInterpretation({ candidates: "x" }, report, prompt), null);
    const withThought = { candidates: [{ finishReason: "STOP", content: { parts: [{ text: "thinking 99%", thought: true }, { text: '```json\n{"items":[]}\n```' }] } }] };
    assert.deepEqual(readInterpretation(withThought, report, prompt), { items: {}, refused: 0, summary: null });
  });
});

describe("reservation: one generation per report, never retried on its own", () => {
  const report = readyReport();
  const version = interpretationVersion(report);
  const stored = (interpretation: StoredInsights["interpretation"]): StoredInsights => ({ report, interpretation, hadPrevious: false });
  it("decides stale, nothing, cached, in-progress, failed, limit and reserve", () => {
    assert.equal(decideWording(null, "v1", 0, NOW).kind, "stale");
    assert.equal(decideWording(stored(null), "other", 0, NOW).kind, "stale");
    assert.equal(decideWording({ ...stored(null), report: { ...report, insights: [] } }, "v1", 0, NOW).kind, "nothing");
    assert.equal(decideWording(stored({ version, status: "ready", items: {}, model: "m", at: "x" }), "v1", 0, NOW).kind, "cached");
    const lease = (ms: number) => new Date(NOW.getTime() + ms).toISOString();
    assert.equal(decideWording(stored({ version, status: "pending", items: {}, model: "m", at: "x", leaseUntil: lease(10_000) }), "v1", 0, NOW).kind, "in-progress");
    assert.equal(decideWording(stored({ version, status: "pending", items: {}, model: "m", at: "x", leaseUntil: lease(-1) }), "v1", 0, NOW).kind, "failed", "an unsettled attempt is not re-sent");
    assert.equal(decideWording(stored({ version, status: "failed", items: {}, model: "m", at: "x" }), "v1", 0, NOW).kind, "failed");
    assert.equal(decideWording(stored(null), "v1", INSIGHTS_DAILY_LIMIT, NOW).kind, "limit");
    assert.deepEqual(decideWording(stored(null), "v1", 0, NOW), { kind: "reserve", version });
    assert.equal(decideWording(stored({ version: "older", status: "ready", items: {}, model: "m", at: "x" }), "v1", 0, NOW).kind, "reserve", "wording for an older report is not reused");
  });

  it("a stored document of the wrong shape is treated as absent", () => {
    assert.equal(readStoredInsights({ report: { insights: "nope" } }), null);
    assert.equal(readStoredInsights(undefined), null);
    assert.equal(readStoredInsights({ report })?.report.datasetVersion, "v1");
  });
});

describe("view", () => {
  it("groups findings for the page and keeps every visible string free of em dashes", () => {
    const report: InsightsReport = readyReport();
    const view = insightsView(report, {}, { acc: "QA" }, false);
    assert.equal(view.lead?.id, report.insights[0]!.id);
    assert.equal(view.recent.length + view.strengths.length + view.opportunities.length, report.insights.length - 1);
    const text = JSON.stringify(view);
    assert.doesNotMatch(text, /[—–]/u);
  });

  it("model wording replaces only the why", () => {
    const report = readyReport();
    const id = report.insights[0]!.id;
    const view = insightsView(report, { [id]: { why: "Worded why, long enough." } }, {}, false);
    assert.equal(view.lead!.title, report.insights[0]!.title, "the title is always Vertsai's own");
    assert.equal(view.lead!.why, "Worded why, long enough.");
    /* The line under the figures is Vertsai's own, built from the stored finding, never the model's. */
    assert.equal(view.lead!.observation, briefObservation(report.insights[0]!));
    /* "View evidence" adds only what the figures do not already show, and nothing Vertsai did not compute. */
    for (const fact of view.lead!.facts) assert.ok(report.insights[0]!.evidence.facts.some((f) => f.label === fact.label && f.value === fact.value));
    assert.ok(view.lead!.facts.every((f) => !f.label.startsWith(`${report.insights[0]!.evidence.subject.label}:`)));
  });
});

describe("the line under a finding's figures (fewer words)", () => {
  it("adds counts and win rates without repeating the money figures above it", () => {
    const report = readyReport();
    for (const insight of report.insights) {
      const line = briefObservation(insight);
      assert.ok(line.length > 0 && line.length <= insight.observation.length + 40, line);
      const { subject, baseline } = insight.evidence;
      if (baseline && subject.winRate !== null && baseline.winRate !== null) {
        assert.match(line, new RegExp(`${Math.round(subject.winRate * 100)}% of ${subject.trades}\\b`));
        assert.match(line, new RegExp(`${Math.round(baseline.winRate * 100)}% of (the )?${baseline.trades}\\b`));
        assert.doesNotMatch(line, /averaged [+−-]/u, "the average is already the big figure");
      }
    }
  });

  it("keeps the stored observation for anything it does not recognise", () => {
    const insight = { ...readyReport().insights[0]!, detector: "unknown.kind", evidence: { ...readyReport().insights[0]!.evidence, baseline: null } };
    assert.equal(briefObservation(insight), insight.observation);
  });
});

describe("boundaries in source", () => {
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const insightsFiles = (dir: string): string[] =>
    readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? insightsFiles(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));

  it("Insights is its own system: the engine never imports Coach; the page uses only Coach's public start form", () => {
    for (const path of [...insightsFiles("lib/insights"), ...insightsFiles("app/app/insights")]) {
      assert.doesNotMatch(read(path), /from "[^"]*coach[^"]*"/u, path);
    }
    for (const path of insightsFiles("components/app/insights")) {
      const imports = read(path).match(/from "[^"]*coach[^"]*"/gu) ?? [];
      assert.ok(imports.every((i) => i === 'from "@/components/app/coach/room/StartForm"'), `${path}: ${imports.join(", ")}`);
    }
  });

  it("the only path to the model is the wording action; the page never calls it", () => {
    const callers = [...insightsFiles("lib/insights"), ...insightsFiles("app/app/insights"), ...insightsFiles("components/app/insights")].filter((p) => /dispatchInsightsPrompt\(/u.test(read(p)));
    assert.deepEqual(callers.sort(), ["app/app/insights/actions.ts", "lib/insights/provider.ts"]);
    assert.doesNotMatch(read("app/app/insights/page.tsx"), /wordInsightsAction|dispatchInsightsPrompt/u);
    const action = read("app/app/insights/actions.ts");
    assert.match(action, /getSessionUser\(\)/u, "trader from the verified session");
    assert.match(action, /verifyInsightsAppCheck\(appCheckToken\)/u, "App Check before any generation");
    assert.ok(action.indexOf("runTransaction") < action.indexOf("dispatchInsightsPrompt("), "reserved before it is sent");
  });

  it("the model stays development-only", () => {
    const provider = read("lib/insights/provider.ts");
    assert.match(provider, /process\.env\.NODE_ENV === "development"/u);
    assert.match(provider, /FIREBASE_PROJECT_ID === DEVELOPMENT_PROJECT_ID/u);
  });
});
