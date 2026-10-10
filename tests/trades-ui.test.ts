import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

import { formatPnl } from "../lib/trading/money.ts";
import type { ClosedPositionsSummaryView, SetupDistribution, SummaryMoney, SummarySeriesPoint } from "../lib/trading/trades-summary.ts";

// Load the actual TSX renderers and their local formatting dependencies without a
// Next build or global require hooks. External React is the same SSR runtime.
const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
const modules = new Map<string, Record<string, unknown>>();
function load(path: string): Record<string, unknown> {
  const filename = [path, `${path}.tsx`, `${path}.ts`].find(existsSync);
  assert.ok(filename, `Missing presentation dependency: ${path}`);
  const cached = modules.get(filename);
  if (cached) return cached;
  const exports: Record<string, unknown> = {};
  modules.set(filename, exports);
  const code = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  runInNewContext(code, {
    exports,
    require: (id: string) => id.startsWith("@/") ? load(resolve(root, id.slice(2))) : id.startsWith(".") ? load(resolve(dirname(filename), id)) : require(id),
    Intl, console,
  }, { filename });
  return exports;
}
const { PnlChart, PnlHeadline } = load(resolve(root, "components/app/trades/TradesSummaryChart.tsx")) as typeof import("../components/app/trades/TradesSummaryChart");
const { MoneyValue, SetupBars } = load(resolve(root, "components/app/trades/TradesSummaryParts.tsx")) as typeof import("../components/app/trades/TradesSummaryParts");
const { TradesSummaryClosed } = load(resolve(root, "components/app/trades/TradesSummaryClosed.tsx")) as typeof import("../components/app/trades/TradesSummaryClosed");
type Series = ClosedPositionsSummaryView["groups"][number]["series"];

function point(value: number, index = 0): SummarySeriesPoint {
  const day = `2026-10-${String(index + 1).padStart(2, "0")}`;
  return { start: day, end: day, label: day, trades: 1, knownTrades: 1, unknownTrades: 0, state: "known", netMinor: value, knownSubtotalMinor: value, cumulativeMinor: value, cumulativeState: "known", reason: null };
}
function series(points: SummarySeriesPoint[]): Series {
  return { basis: "recorded-individual-net", currency: "USD", capitalKind: "cash", bucket: "day", bucketYears: 1, points };
}
function money(): SummaryMoney {
  return { state: "known", amountMinor: 12345, knownSubtotalMinor: 12345, currency: "USD", basis: "recorded-individual", coverage: { state: "known", totalTrades: 2, knownTrades: 2, unknownTrades: 0, bases: [{ basis: "calculated", trades: 2 }], reasons: [] }, reason: null };
}
const setup: SetupDistribution = { items: [], other: { revisions: 0, trades: 0, share: 0 }, noSetup: { trades: 0, share: 0 } };
const renderMoney = (value: SummaryMoney) => renderToStaticMarkup(createElement(MoneyValue, { money: value }));

it("SSR charts retain exact safe extrema and finite, distinct axis coordinates", () => {
  const max = Number.MAX_SAFE_INTEGER;
  const fixtures = [series([point(max)]), series([point(-max)]), series([point(-max), { ...point(max, 1), cumulativeMinor: 0 }, point(max, 2)])];
  for (const fixture of fixtures) {
    const before = JSON.stringify(fixture);
    const html = renderToStaticMarkup(createElement(PnlChart, { series: fixture }));
    assert.doesNotMatch(html, /NaN|Infinity/);
    const coordinates = [...html.matchAll(/<line [^>]*y1="([^"]+)"/g)].map((m) => Number(m[1]));
    assert.ok(coordinates.length >= 2);
    assert.equal(new Set(coordinates).size, coordinates.length);
    assert.ok(coordinates.every((value) => Number.isFinite(value) && value >= 0 && value <= 200));
    for (const p of fixture.points) assert.ok(html.includes(formatPnl({ minor: p.netMinor!, currency: fixture.currency })));
    const last = fixture.points.at(-1)!;
    assert.ok(renderToStaticMarkup(createElement(PnlHeadline, { series: fixture })).includes(formatPnl({ minor: last.cumulativeMinor!, currency: fixture.currency })));
    assert.equal(JSON.stringify(fixture), before);
  }
});

it("zero and single-minor-unit charts have distinct visible ticks without rounding one minor unit to zero", () => {
  for (const value of [0, 1, -1]) {
    const html = renderToStaticMarkup(createElement(PnlChart, { series: series([point(value)]) }));
    const ticks = [...html.matchAll(/class="absolute right-0[^>]*>([^<]+)<\/span>/g)].map((m) => m[1]);
    assert.ok(ticks.length >= 2);
    assert.equal(new Set(ticks).size, ticks.length);
    if (value !== 0) assert.ok(ticks.includes(formatPnl({ minor: value, currency: "USD" })));
  }
});

it("unknown cumulative prefixes still stop the plotted line and leave the headline unknown", () => {
  const fixture = series([point(100), { ...point(0, 1), knownTrades: 0, unknownTrades: 1, state: "unavailable", netMinor: null, knownSubtotalMinor: null, cumulativeState: "partial", cumulativeMinor: null, reason: "unknown-individual-values" }, { ...point(200, 2), cumulativeState: "partial", cumulativeMinor: null }]);
  const html = renderToStaticMarkup(createElement(PnlChart, { series: fixture }));
  assert.equal((html.match(/bg-accent ring-surface/g) ?? []).length, 1);
  assert.doesNotMatch(html, /stroke-accent/);
  assert.match(html, /line stops there/);
  assert.match(renderToStaticMarkup(createElement(PnlHeadline, { series: fixture })), /Not fully known/);
});

it("known and mixed bases preserve supplied labels and counts in a native disclosure", () => {
  const labels = { historical: "Recorded", calculated: "Calculated from fills", "source-reported": "Reported by the source", "user-confirmed": "Confirmed by you" } as const;
  for (const [basis, label] of Object.entries(labels)) {
    const value = money();
    value.coverage.bases = [{ basis: basis as keyof typeof labels, trades: 2 }];
    const html = renderMoney(value);
    assert.ok(html.includes(`${label} · 2 trades`));
    assert.match(html, /<details[^>]*><summary[^>]*>Basis &amp; coverage<\/summary>/);
    assert.ok(html.includes(formatPnl({ minor: 12345, currency: "USD" })));
  }
  const value = money();
  value.coverage.bases = [{ basis: "source-reported", trades: 1 }, { basis: "user-confirmed", trades: 1 }];
  const html = renderMoney(value);
  assert.match(html, /Reported by the source · 1 trade/);
  assert.match(html, /Confirmed by you · 1 trade/);
});

it("unavailability reasons retain supplied distinctions and counts rather than claim all are unrecorded", () => {
  const value = money();
  value.state = "unavailable";
  value.amountMinor = value.knownSubtotalMinor = null;
  value.reason = "unknown-individual-values";
  value.coverage = { state: "unavailable", totalTrades: 15, knownTrades: 0, unknownTrades: 15, bases: [], reasons: [{ reason: "group-only", trades: 1 }, { reason: "invalidated", trades: 2 }, { reason: "unresolved", trades: 3 }, { reason: "not-provided", trades: 4 }, { reason: "partial", trades: 5 }] };
  const html = renderMoney(value);
  for (const label of ["Combined with other trades · 1 trade", "No longer valid after an edit · 2 trades", "Unresolved · 3 trades", "Not provided · 4 trades", "Partly known · 5 trades"]) assert.ok(html.includes(label));
  assert.match(html, /Not known/);
  assert.doesNotMatch(html, /\$0|Some values not recorded|text-accent-ink|text-error/);
});

it("partial nonzero and zero subtotals are explicit and neutral; safe coverage cannot hide unsafe arithmetic", () => {
  for (const subtotal of [12345, 0]) {
    const value = money();
    value.state = "partial";
    value.amountMinor = null;
    value.knownSubtotalMinor = subtotal;
    value.reason = "unknown-individual-values";
    value.coverage = { state: "partial", totalTrades: 2, knownTrades: 1, unknownTrades: 1, bases: [{ basis: "calculated", trades: 1 }], reasons: [{ reason: "group-only", trades: 1 }] };
    const html = renderMoney(value);
    assert.match(html, /Partial · Known so far · 1 of 2 trades known/);
    assert.ok(html.includes(formatPnl({ minor: subtotal, currency: "USD" })));
    assert.doesNotMatch(html, /text-accent-ink|text-error/);
  }
  const zero = money();
  zero.amountMinor = zero.knownSubtotalMinor = 0;
  assert.doesNotMatch(renderMoney(zero), /text-accent-ink|text-error/);
  const unsafe = money();
  unsafe.state = "unavailable";
  unsafe.amountMinor = unsafe.knownSubtotalMinor = null;
  unsafe.reason = "unsafe-total";
  const html = renderMoney(unsafe);
  assert.match(html, /Too large to total/);
  assert.match(html, /2 of 2 trades known/);
  assert.doesNotMatch(html, /\$0|Individual values unavailable/);
});

it("frozen setup revisions, unavailable names and colliding supplied identities remain distinguishable", () => {
  const fixture: SetupDistribution = { ...setup, items: [1, 2].map((revision) => ({ key: `s:${revision}`, setupId: "s", revision, name: "Breakout", labelState: "known", trades: 1, share: 0.17 })), other: { revisions: 3, trades: 2, share: 0.33 }, noSetup: { trades: 1, share: 0.16 } };
  fixture.items.push({ key: "missing:7", setupId: "missing", revision: 7, name: "Setup revision unavailable", labelState: "unavailable", trades: 1, share: 0.17 });
  const before = JSON.stringify(fixture);
  const html = renderToStaticMarkup(createElement(SetupBars, { setup: fixture }));
  for (const label of ["Breakout · v1", "Breakout · v2", "Setup revision unavailable · v7", "3 other setup versions", "No setup", "17.0%", "33.0%", "16.0%"]) assert.ok(html.includes(label));
  assert.match(html, /title="Breakout · v1"/);
  assert.doesNotMatch(html, /class="truncate/);
  assert.equal(JSON.stringify(fixture), before);
  const collision: SetupDistribution = { ...setup, items: ["setup-a", "setup-b"].map((setupId) => ({ key: `${setupId}:1`, setupId, revision: 1, name: "Breakout", labelState: "known", trades: 1, share: 0.5 })) };
  const collided = renderToStaticMarkup(createElement(SetupBars, { setup: collision }));
  assert.match(collided, /Breakout · v1 · setup-a/);
  assert.match(collided, /Breakout · v1 · setup-b/);
});

it("Closed summary visibly labels server expectancy as average net per trade and permits narrow-card wrapping", () => {
  const average = { state: "known", amountMinor: 4321, currency: "USD", denominator: 2, reason: null } as const;
  const summary: ClosedPositionsSummaryView = {
    kind: "closed", closedTrades: 2,
    scope: { view: "closed", account: null, capital: null, market: null, from: null, to: null, status: "closed", includedTrades: 2, matchingTrades: 2, complete: true, asOf: null },
    groups: [{ key: "USD:cash", label: "USD Cash", currency: "USD", capitalKind: "cash", accountCount: 1, closedTrades: 2, wins: 1, losses: 1, breakeven: 0, unknownOutcome: 0, outcomeCoverage: money().coverage, winRate: { state: "known", value: 0.5, numerator: 1, denominator: 2, reason: null }, netPnl: money(), averageWin: average, averageLoss: { ...average, amountMinor: -123 }, expectancy: average, profitFactor: { status: "available", value: 2, grossProfitMinor: 246, grossLossMinor: 123 }, series: series([point(12345)]), bySetup: { ...setup, items: [] } }],
  };
  const before = JSON.stringify(summary);
  const html = renderToStaticMarkup(createElement(TradesSummaryClosed, { summary }));
  const label = html.match(/<dt class="([^"]*)">Average net per trade<\/dt>/);
  assert.ok(label, "Meaning must be visible, not only a title or sr-only text");
  assert.doesNotMatch(label[1], /truncate|whitespace-nowrap/);
  assert.ok(html.includes(formatPnl({ minor: 4321, currency: "USD" })));
  assert.doesNotMatch(html, /Expectancy|Avg\. R/);
  assert.equal(JSON.stringify(summary), before);
});
