import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  MIN_FIGURE_PX,
  RING_CLEARANCE_PX,
  cornerReach,
  donutFigure,
  figureWidthEm,
  normalFigurePx,
} from "../components/app/finance/donut-centre.ts";

/*
 * A Finance donut's centre figure must sit inside the ring's opening. Income by type set
 * $67,875.60 at 16px in a 112px donut with a 12px ring, and its line box reached 3px into
 * the ring. The figures below were measured in Chrome with Geist at weight 600.
 */
describe("a Finance donut's centre figure", () => {
  const clears = (text: string, size: number, thickness: number) => {
    const { px } = donutFigure(text, size, thickness);
    return size / 2 - thickness - cornerReach(text, px);
  };

  it("matches what Chrome rendered, within a pixel", () => {
    // Measured line-box widths: '$210.34' 63px and '$67,875.60' 86px at 16px; '$67,825.60' 59px at 11px.
    assert.ok(Math.abs(figureWidthEm("$210.34") * 16 - 63) <= 1);
    assert.ok(Math.abs(figureWidthEm("$67,875.60") * 16 - 86) <= 1);
    assert.ok(Math.abs(figureWidthEm("$67,825.60") * 11 - 59) <= 1);
    // Measured: '$210.34' at 16px reached 36.8px from the centre of a 44px opening.
    assert.ok(Math.abs(cornerReach("$210.34", 16) - 36.8) <= 0.5);
  });

  it("brings Income by type's $67,875.60 inside the ring, at a readable size", () => {
    const { px, wrap } = donutFigure("$67,875.60", 112, 12);
    assert.equal(wrap, false);
    assert.ok(px >= 13 && px < 16, `${px}px`);
    assert.ok(clears("$67,875.60", 112, 12) >= RING_CLEARANCE_PX);
  });

  it("leaves every figure that already fit at its size", () => {
    assert.equal(donutFigure("$210.34", 112, 12).px, 16); // Spending by category
    assert.equal(donutFigure("$13,425.60", 132, 14).px, 16); // View allocation
    assert.equal(donutFigure("$67,825.60", 148, 15).px, 16); // Allocation overview
    assert.equal(donutFigure("$67,825.60", 92, 10).px, 11); // Finance overview, as before
    assert.equal(donutFigure("4", 116, 12).px, 16); // Evaluation attempts
  });

  it("keeps larger amounts whole and inside the ring, stepping down only as far as it must", () => {
    let previous = Infinity;
    for (const text of ["$999,999.99", "$1,234,567.89", "$12,345,678.90"]) {
      const { px, wrap } = donutFigure(text, 112, 12);
      assert.equal(wrap, false, text);
      assert.ok(px >= MIN_FIGURE_PX && px <= previous, `${text} at ${px}px`);
      assert.ok(clears(text, 112, 12) >= RING_CLEARANCE_PX, text);
      assert.ok(cornerReach(text, px + 0.5) > 112 / 2 - 12 - RING_CLEARANCE_PX || px === normalFigurePx(112), `${text}: not smaller than needed`);
      previous = px;
    }
  });

  it("wraps at the separators rather than shrinking past readability", () => {
    assert.deepEqual(donutFigure("$123,456,789.00", 112, 12), { px: MIN_FIGURE_PX, wrap: true });
  });
});
