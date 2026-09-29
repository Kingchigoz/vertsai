import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { rankSetups } from "../lib/trading/account-analytics.ts";
import { TOP_SETUPS, topSetups } from "../app/app/accounts/[accountId]/top-setups.ts";

const row = (name: string, netPnlMinor: number, trades = 1) => ({ setupId: name, name, netPnlMinor, trades });

/* MAX50's five real setups, as the aggregation returns them (in setup-id order). */
const MAX50 = [
  row("yhtygh", -17_650),
  row("Slide down", 95_000),
  row("Lshape", 65_460),
  row("Random Short", -88_700),
  row("MAybe", -10_500),
];

describe("Account Detail's top five setups", () => {
  it("ranks by signed net P&L, highest first, not by size of move", () => {
    assert.deepEqual(
      topSetups(MAX50).map((r) => [r.name, r.netPnlMinor]),
      [["Slide down", 95_000], ["Lshape", 65_460], ["MAybe", -10_500], ["yhtygh", -17_650], ["Random Short", -88_700]],
    );
  });

  it("shows one, three or five as they exist, and never more than five", () => {
    assert.equal(topSetups(MAX50.slice(0, 1)).length, 1);
    assert.equal(topSetups(MAX50.slice(0, 3)).length, 3);
    assert.equal(topSetups(MAX50).length, 5);
    const ten = Array.from({ length: 10 }, (_, i) => row(`S${i}`, (i - 4) * 10_000));
    const shown = topSetups(ten);
    assert.equal(TOP_SETUPS, 5);
    assert.deepEqual(shown.map((r) => r.netPnlMinor), [50_000, 40_000, 30_000, 20_000, 10_000]);
  });

  it("adds no Other row and folds nothing together", () => {
    const thirty = Array.from({ length: 30 }, (_, i) => row(`S${i}`, i * 1_000));
    const shown = topSetups(thirty);
    assert.equal(shown.length, 5);
    assert.ok(shown.every((r) => r.name !== "Other"));
    assert.deepEqual(shown.map((r) => r.trades), [1, 1, 1, 1, 1]);
  });

  it("leaves out setups with no trades on the account", () => {
    assert.deepEqual(topSetups([row("Idle", 0, 0), row("Used", -500)]).map((r) => r.name), ["Used"]);
  });

  it("does not change or shorten the rows it is given", () => {
    const input = MAX50.map((r) => ({ ...r }));
    topSetups(input);
    assert.deepEqual(input, MAX50);
  });

  it("breaks ties by name", () => {
    assert.deepEqual(topSetups([row("B", 100), row("A", 100)]).map((r) => r.name), ["A", "B"]);
  });
});

describe("the shared rankSetups is unchanged", () => {
  it("still ranks by magnitude and still folds the rest into Other", () => {
    const ranked = rankSetups(
      [row("a", 100), row("b", -900), row("c", 50), row("d", 20), row("e", 10), row("f", 5)],
      5,
    );
    assert.equal(ranked.shown[0]!.name, "b");
    assert.equal(ranked.other?.name, "Other");
  });

  it("is no longer what Account Detail uses for this panel", () => {
    const page = readFileSync(new URL("../app/app/accounts/[accountId]/page.tsx", import.meta.url), "utf8");
    assert.doesNotMatch(page, /rankSetups/);
    assert.match(page, /topSetups\(setupRows\)/);
    assert.match(page, /other: null/);
  });
});
