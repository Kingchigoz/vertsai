import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { maxLossLine } from "../app/app/accounts/[accountId]/max-loss-line.ts";

/*
 * The Maximum loss bar is red and fills towards removal, so it may only mean the allowance
 * USED. These drive it with the page's own inputs, reproduced here the way page.tsx derives
 * them (realisedCushion's remaining = max loss + net P&L; usedOfCushion unchanged), for a
 * $50,000 account with a $1,500 maximum loss and its $48,500 floor.
 */
const MAX = 150_000;
const FLOOR = 4_850_000;

function inputs(netPnlMinor: number) {
  const remaining = MAX + netPnlMinor;
  const exceeded = remaining < 0;
  const cushion = { remaining: { minor: Math.abs(remaining) }, exceeded };
  const usedOfCushion = exceeded ? 1 : Math.min(Math.max(1 - cushion.remaining.minor / MAX, 0), 1);
  return { usedOfCushion, cushion, maxLossMinor: MAX, floorMinor: FLOOR, currency: "USD" };
}

describe("the Maximum loss row reads as allowance used", () => {
  it("is empty for a profitable account, with no share above 100%", () => {
    const row = maxLossLine(inputs(160_102))!;
    assert.equal(row.share, 0);
    assert.match(row.line, /^\$0\.00 used \(0%\)/);
    assert.match(row.line, /Floor \$48,500/);
    assert.doesNotMatch(row.line, /remaining|207%/);
  });

  it("is partly filled below the opening balance", () => {
    const row = maxLossLine(inputs(-51_440))!;
    assert.ok(row.share > 0 && row.share < 1);
    assert.match(row.line, /^\$514\.40 used \(34%\)/);
  });

  it("is full at the configured floor", () => {
    const row = maxLossLine(inputs(-150_000))!;
    assert.equal(row.share, 1);
    assert.match(row.line, /^\$1,500\.00 used \(100%\)/);
  });

  it("stays full with the amount beyond the limit once the floor is breached", () => {
    const row = maxLossLine(inputs(-162_000))!;
    assert.equal(row.share, 1);
    assert.match(row.line, /^\$120\.00 beyond limit \(100%\)/);
  });

  it("says nothing it cannot measure", () => {
    assert.equal(maxLossLine({ ...inputs(0), cushion: null }), null);
    assert.equal(maxLossLine({ ...inputs(0), usedOfCushion: undefined }), null);
  });
});
