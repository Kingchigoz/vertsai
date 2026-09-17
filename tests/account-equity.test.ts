import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  EQUITY_RANGES,
  equityCurve,
  equityPath,
  withinRange,
  type DayTotal,
} from "../lib/trading/account-equity.ts";

/**
 * What an account has been worth, day by day.
 *
 * The curve is the figure on this page a trader is most likely to read as fact, so what
 * these assert is mostly what it refuses to draw: no point on a day nothing happened, no
 * balance for an account that never recorded one, and no shape at all where there is no
 * history. Everything it does draw comes from day rollups Vertsai already keeps.
 */

const USD = { minor: 5_000_000, currency: "USD" };
const day = (tradingDay: string, netPnlMinor: number, trades = 1): DayTotal => ({
  tradingDay, netPnlMinor, trades,
});

describe("building the curve", () => {
  it("runs the opening balance forward through each day", () => {
    const curve = equityCurve(
      [day("2026-09-01", 10_000), day("2026-09-02", -4_000), day("2026-09-03", 2_500)],
      USD,
      "USD",
    );

    assert.equal(curve.basis, "balance");
    assert.deepEqual(curve.points.map((p) => p.valueMinor), [5_010_000, 5_006_000, 5_008_500]);
    assert.equal(curve.low, 5_006_000);
    assert.equal(curve.high, 5_010_000);
  });

  it("keeps what each day itself contributed", () => {
    const curve = equityCurve([day("2026-09-01", 10_000), day("2026-09-02", -4_000)], USD, "USD");
    assert.deepEqual(curve.points.map((p) => p.changeMinor), [10_000, -4_000]);
  });

  /* A rollup arriving out of order must not bend the line. */
  it("sums in date order, never in the order it was handed", () => {
    const forwards = equityCurve([day("2026-09-01", 10_000), day("2026-09-02", -4_000)], USD, "USD");
    const backwards = equityCurve([day("2026-09-02", -4_000), day("2026-09-01", 10_000)], USD, "USD");
    assert.deepEqual(backwards.points, forwards.points);
  });

  /*
   * An account whose opening balance was never recorded has no balance to plot: adding its
   * profits to nothing would state an opening figure the trader never gave.
   */
  it("measures from nought, and says so, where no opening balance was recorded", () => {
    const curve = equityCurve([day("2026-09-01", 10_000), day("2026-09-02", -4_000)], null, "USD");
    assert.equal(curve.basis, "cumulative-pnl");
    assert.deepEqual(curve.points.map((p) => p.valueMinor), [10_000, 6_000]);
  });

  it("has no points at all before the first trading day", () => {
    const curve = equityCurve([], USD, "USD");
    assert.deepEqual(curve.points, []);
    assert.equal(curve.low, null);
    assert.equal(curve.high, null);
  });

  /* Only days that traded exist as rollups; the line carries across the rest. */
  it("draws no point on a day the account did not trade", () => {
    const curve = equityCurve([day("2026-09-01", 10_000), day("2026-09-30", 5_000)], USD, "USD");
    assert.equal(curve.points.length, 2);
    assert.deepEqual(curve.points.map((p) => p.tradingDay), ["2026-09-01", "2026-09-30"]);
  });

  it("stops rather than carrying a figure that is not a count", () => {
    const curve = equityCurve(
      [day("2026-09-01", 10_000), day("2026-09-02", Number.MAX_SAFE_INTEGER)],
      USD,
      "USD",
    );
    assert.equal(curve.points.length, 1, "the curve ends where the arithmetic does");
  });
});

describe("narrowing to a window", () => {
  const month: DayTotal[] = Array.from({ length: 40 }, (_, i) => {
    const at = new Date(Date.UTC(2026, 7, 1) + i * 86_400_000).toISOString().slice(0, 10);
    return day(at, 1_000);
  });

  /*
   * Measured back from the record, not from today: a trader opening an account they have
   * not touched for a fortnight should still see their last week of trading, not an empty
   * panel proving they were away.
   */
  it("measures back from the last day traded", () => {
    const curve = withinRange(equityCurve(month, USD, "USD"), "1W");
    assert.equal(curve.points.length, 7);
    assert.equal(curve.points.at(-1)!.tradingDay, month.at(-1)!.tradingDay);
  });

  it("keeps the real value on those days rather than restarting from nought", () => {
    const full = equityCurve(month, USD, "USD");
    const week = withinRange(full, "1W");
    assert.equal(week.points.at(-1)!.valueMinor, full.points.at(-1)!.valueMinor);
    assert.ok(week.low! > USD.minor, "it is still a balance, not a window's own profit");
  });

  it("says when it is hiding earlier days", () => {
    assert.equal(withinRange(equityCurve(month, USD, "USD"), "1W").truncated, true);
    assert.equal(withinRange(equityCurve(month, USD, "USD"), "All").truncated, false);
  });

  it("offers exactly the windows the page draws", () => {
    assert.deepEqual([...EQUITY_RANGES], ["1W", "1M", "3M", "All"]);
  });
});

describe("placing the shape", () => {
  it("returns nothing to draw where there is nothing", () => {
    assert.equal(equityPath(equityCurve([], USD, "USD"), 600, 170), null);
  });

  it("puts the highest value at the top and the lowest at the bottom", () => {
    const curve = equityCurve([day("2026-09-01", -10_000), day("2026-09-02", 30_000)], USD, "USD");
    const shape = equityPath(curve, 600, 170)!;
    assert.equal(shape.dots[0]!.y, 170, "the low sits on the floor");
    assert.equal(shape.dots[1]!.y, 0, "the high on the ceiling");
    assert.equal(shape.dots[1]!.x, 600, "and the latest day at the right edge");
  });

  /* A day that made nothing is still a day; it is drawn flat, not divided by nothing. */
  it("draws a flat curve down the middle rather than dividing by no span", () => {
    const curve = equityCurve([day("2026-09-01", 0), day("2026-09-02", 0)], USD, "USD");
    const shape = equityPath(curve, 600, 170)!;
    assert.ok(shape.dots.every((dot) => dot.y === 85));
  });

  it("gives a single day a line rather than a rise or a fall", () => {
    const shape = equityPath(equityCurve([day("2026-09-01", 10_000)], USD, "USD"), 600, 170)!;
    assert.match(shape.line, /^M0,85\.00 L600,85\.00$/);
    assert.equal(shape.dots.length, 1);
  });

  /*
   * The line is held inside a band; the fill is not.
   *
   * A curve whose lowest day sits exactly on the bottom edge reads as resting on the card's
   * rim, so the line is inset from both ends. The area still closes on the frame's floor, so
   * the colour runs out into the card instead of stopping at a second edge beneath the line.
   * Getting one of those two right and not the other is the whole failure mode.
   */
  it("insets the line without insetting the fill", () => {
    const curve = equityCurve([day("2026-09-01", 0), day("2026-09-02", 1_000)], USD, "USD");
    const shape = equityPath(curve, 600, 170, { top: 26, bottom: 24 })!;

    assert.equal(shape.dots[1]!.y, 26, "the best day sits at the top of the band, not on the ceiling");
    assert.equal(shape.dots[0]!.y, 146, "and the worst at its foot, not on the floor");
    assert.match(shape.area, /L600,170 L0,170 Z$/, "while the fill still closes on the frame's floor");
  });

  it("centres a flat curve in the band it was given", () => {
    const curve = equityCurve([day("2026-09-01", 0), day("2026-09-02", 0)], USD, "USD");
    const shape = equityPath(curve, 600, 170, { top: 26, bottom: 24 })!;
    assert.ok(shape.dots.every((dot) => dot.y === 86), "midway between 26 and 146");
  });

  it("closes the area back along the floor so it can be filled", () => {
    const shape = equityPath(equityCurve([day("2026-09-01", 1), day("2026-09-02", 2)], USD, "USD"), 600, 170)!;
    assert.match(shape.area, /L600,170 L0,170 Z$/);
  });

  it("marks the latest day as the end of the line", () => {
    const curve = equityCurve([day("2026-09-01", 1), day("2026-09-02", 2)], USD, "USD");
    const shape = equityPath(curve, 600, 170)!;
    assert.deepEqual(shape.last, shape.dots.at(-1));
  });
});

/* ──────────────────────────────────────────────────── what the page may show ───── */

const chart = readFileSync(new URL("../components/app/AccountEquityChart.tsx", import.meta.url), "utf8");
const simple = readFileSync(new URL("../components/app/AccountSimple.tsx", import.meta.url), "utf8");
const page = readFileSync(new URL("../app/app/accounts/[accountId]/page.tsx", import.meta.url), "utf8");

const rulesModule = readFileSync(new URL("../lib/trading/evaluation-rules.ts", import.meta.url), "utf8");
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const shell = readFileSync(new URL("../app/app/layout.tsx", import.meta.url), "utf8");

describe("the Simple view", () => {
  it("draws the curve from day rollups Vertsai already keeps", () => {
    assert.match(page, /listAccountDays\(user\.uid, account\.id, generation\)/);
    assert.match(page, /equityCurve\(/);
    assert.doesNotMatch(page, /Math\.random|faker|placeholder/i);
  });

  /*
   * The curve fills its box on both axes so it can be the panel's floor rather than a
   * picture inside it. Stretching a path is harmless — its shape is the data, and the data
   * has no units — but it would turn the end marker into an oval and thicken the line on a
   * wide screen, so neither is left inside the stretched box.
   */
  it("stretches the path but never the marker or the stroke", () => {
    assert.match(chart, /preserveAspectRatio="none"/, "the curve fills its box");
    assert.match(chart, /vectorEffect="non-scaling-stroke"/, "the line keeps one weight");
    const marker = chart.slice(chart.indexOf("Where the account stands now"));
    assert.match(marker, /absolute/, "the marker sits over the SVG, not in it");
    assert.match(marker, /shape\.last\.x \/ WIDTH/, "at the same proportional position");
    assert.doesNotMatch(chart, /<circle/, "nothing round is drawn inside the stretched box");
  });

  /*
   * The ground is the page's, and it reaches the edges.
   *
   * Simple is drawn on a darker ground than the rest of the product, which is a decision
   * about this screen and not about the theme — so it is declared here, under the names the
   * theme already uses, and every panel inside picks it up without a variant of its own. It
   * is painted full width rather than behind the column, because a colour that stops at the
   * content's edge reads as a large card on the old background, not as a different room.
   */
  it("takes its ground from the shell rather than carrying one of its own", () => {
    assert.match(css, /\[data-environment="depth"\] \{/, "the environment is a theme layer");
    assert.match(css, /--color-bg: #[0-9a-f]{6};/, "which re-points the ground");
    assert.match(css, /--color-surface: #[0-9a-f]{6};/, "and the surface on it");
    assert.match(shell, /data-environment="depth"/, "and the shell is what enters it");
    assert.doesNotMatch(simple, /SIMPLE_PALETTE|--color-bg/,
      "so the page itself declares no colour — every screen inside the shell gets the same one");
    assert.match(simple, /-mx-5[\s\S]{0,80}px-5/, "it only takes back some of the gutter");
    assert.doesNotMatch(simple, /w-screen/, "without a viewport unit, which would overflow");
  });

  /*
   * What an account is — its firm, its size, its clock — is reference material, and belongs
   * beside the page rather than after it. The rail therefore begins at the top of the
   * content, with the name and the figures sharing the column to its left.
   */
  it("runs the details rail the full height of the page", () => {
    const grid = simple.slice(simple.indexOf("lg:grid-cols-[minmax(0,1fr)"));
    assert.ok(grid.indexOf("<h1") < grid.indexOf("<aside"), "the name is inside the left column");
  });

  /*
   * Edge to edge: a chart with padding round it is a chart in a frame.
   *
   * On a desktop it is held below the top of the card — that band carries the balance and
   * the range switch — but it must reach the card's floor and its right rim with nothing
   * between, which is what makes the curve the panel's own surface rather than a picture
   * inside it. On a phone there is no room for that arrangement, so it takes a block of its
   * own beneath the figures instead of hiding behind them.
   */
  it("runs the curve to the panel's own edges", () => {
    assert.match(simple, /sm:absolute sm:inset-y-0 sm:right-\[[\d.]+%\]/);
    assert.match(simple, /h-28 w-full sm:absolute/, "and stands on its own below the phone breakpoint");
  });

  /*
   * The last point sits on the right edge by definition, so a marker centred on it is half
   * outside the card and the card's clipping removes that half — on every account, for as
   * long as the page exists. Nothing about real data makes that acceptable.
   */
  it("keeps the marker inside the card it is drawn on", () => {
    assert.match(chart, /min\(.*calc\(100% - \d+px\)\)/s, "the marker is clamped short of the rim");
    assert.match(chart, /INSET_TOP[\s\S]{0,200}INSET_BOTTOM/, "and the line is given a band inside the frame");
  });

  /*
   * A dot per day says the line is days rather than a projection. Past a few dozen they
   * touch, and a long range would silently become a thicker, rougher line instead.
   */
  it("stops marking the days once the marks would merge", () => {
    assert.match(chart, /const MOST_DOTS = \d+;/);
    assert.match(chart, /shape\.dots\.length <= MOST_DOTS \? \(/);
  });

  it("says why there is no curve rather than drawing an empty one", () => {
    assert.match(page, /const curveNote =/);
    assert.match(page, /no history to draw/);
    assert.match(simple, /\{curveNote\}/);
  });

  /*
   * The daily loss limit is the one rule Vertsai cannot fully see. A firm measures it
   * against equity through the day, including open positions and the low the account
   * touched, and Vertsai keeps neither — so its bar can only ever understate the rule a
   * trader is most likely to be removed for breaking.
   *
   * It is therefore drawn from realised losses and says so, and it is never allowed to run
   * the other way: a day that made money leaves the bar empty rather than filling it, so
   * nothing about it can be read as "you have room left".
   */
  it("draws the daily loss limit only from what it can actually measure", () => {
    assert.match(page, /latestDay\.netPnlMinor < 0 \? -latestDay\.netPnlMinor : 0/);
    /* Comments stripped: what the rule says is the strings it emits, not the prose above them. */
    const dailyRule = rulesModule
      .slice(
        rulesModule.indexOf("if (rules.dailyLossLimitMinor != null)"),
        rulesModule.indexOf("if (rules.minTradingDays != null)"),
      )
      .replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(dailyRule, /remaining/, "and never as headroom it cannot vouch for");
    assert.match(dailyRule, /realised on \$\{latest\.tradingDay\}/, "worded once, where every rule is worded");
    assert.match(page, /"Daily loss limit": \{ share: dailyShare, tone: "caution" \}/);
  });

  /* Without a day to read, it claims nothing at all rather than claiming nought. */
  it("claims nothing about the daily limit when no day has been counted", () => {
    assert.match(page, /latestDay === null \|\| dailyLimitMinor === null[\s\S]{0,40}undefined/);
  });

  it("reads every figure from the canonical performance, computing none itself", () => {
    assert.match(page, /accountPerformance\(account, totals\)/);
    assert.match(page, /targetProgress\(summary, account\.rules\)/);
    assert.match(page, /realisedCushion\(summary, account\.rules\)/);
    /*
     * The view turns a canonical 0–1 share into a CSS width and does nothing else with a
     * number. What it must never do is touch money: no minor units, no currency, no
     * dividing one figure by another.
     */
    /*
     * The view receives money already worded and never handles it: no minor units, no
     * formatters, no currency. The only number it touches is a canonical 0–1 share, turned
     * into a CSS width.
     */
    assert.doesNotMatch(simple, /Minor\b/, "no minor units reach the view");
    assert.doesNotMatch(simple, /from "@\/lib\/trading\/money"/, "it formats no money itself");
    assert.match(simple, /share \* 100/, "a share becomes a width, and that is all");
  });

  /*
   * Pro exists now, so the switch is two destinations rather than one and a label. What must
   * stay true is that choosing between them is only a navigation: it writes nothing, stores
   * nothing, and carries the reader's chosen range across so flipping back is not a reset.
   */
  it("offers both views as real destinations and writes nothing to switch", () => {
    const view = readFileSync(new URL("../components/app/AccountViewSwitch.tsx", import.meta.url), "utf8");
    assert.match(view, /\["simple", "pro"\]/, "both halves are offered");
    assert.match(view, /view=pro/, "and Pro is somewhere to go");
    assert.match(view, /range=\$\{range\}/, "the chosen range travels with the switch");
    assert.doesNotMatch(view, /useState|localStorage|action=/, "nothing is stored to remember it");
  });
});
