import assert from "node:assert/strict";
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
