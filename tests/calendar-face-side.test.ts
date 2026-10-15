import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { compareFaceGroups } from "../lib/trading/calendar-face-groups.ts";
import { faceSide } from "../lib/trading/calendar-stats.ts";
import type { Trade } from "../lib/trading/trades.ts";

let seq = 0;
function trade(day: string, net: number | null, direction: "long" | "short", setupId: string | null = null): Trade {
  return {
    id: `t${++seq}`, tradingDay: day, openTradingDay: day, netPnlMinor: net, status: "closed", direction, currency: "USD",
    setup: setupId ? { setupId, revision: 1 } : null, accountId: "a",
  } as unknown as Trade;
}

describe("one month as a side of the Stats face-off", () => {
  const trades = [
    trade("2026-10-05", 10_000, "long", "orb"), // Monday
    trade("2026-10-05", -4_000, "short"),
    trade("2026-10-09", 3_000, "long", "orb"), // Friday
    trade("2026-09-30", 99_999, "long"), // another month: ignored
  ];
  const side = faceSide("2026-10", trades, (id) => (id === "orb" ? "Opening range" : "Unknown"));

  it("takes only the month's own trades, through monthStats", () => {
    assert.equal(side.stats.totals.trades, 3);
    assert.equal(side.stats.totals.netPnlMinor, 9_000);
  });

  it("groups Monday to Friday, with each day's net, trades and wins", () => {
    assert.deepEqual(side.weekdays.map((w) => w.label), ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]);
    assert.deepEqual(side.weekdays[0], { label: "Monday", netPnlMinor: 6_000, trades: 2, won: 1 });
    assert.deepEqual(side.weekdays[4], { label: "Friday", netPnlMinor: 3_000, trades: 1, won: 1 });
    assert.deepEqual(side.weekdays[1], { label: "Tuesday", netPnlMinor: 0, trades: 0, won: 0 });
  });

  it("splits long and short, and files trades with no setup under No setup", () => {
    assert.deepEqual(side.sides, [
      { label: "Long", netPnlMinor: 13_000, trades: 2, won: 2 },
      { label: "Short", netPnlMinor: -4_000, trades: 1, won: 0 },
    ]);
    assert.deepEqual(side.setups.find((s) => s.label === "Opening range"), { key: "setup:orb", label: "Opening range", netPnlMinor: 13_000, trades: 2, won: 2 });
    assert.deepEqual(side.setups.find((s) => s.label === "No setup"), { key: "none", label: "No setup", netPnlMinor: -4_000, trades: 1, won: 0 });
  });

  it("never sums a group with an unknown result", () => {
    const partial = faceSide("2026-10", [trade("2026-10-05", 1_000, "long"), trade("2026-10-05", null, "long")], () => "");
    assert.equal(partial.sides[0]!.netPnlMinor, null);
  });
});

it("keeps duplicate, missing and No setup display names separate by setup identity", () => {
  for (const label of ["Breakout", "No setup", "Setup"]) {
    const side = faceSide("2026-10", [
      trade("2026-10-05", 100, "long", "first"),
      trade("2026-10-05", -20, "long", "second"),
      trade("2026-10-05", 7, "short"),
    ], () => label);
    assert.equal(side.setups.length, 3);
    assert.deepEqual(side.setups.map((g) => [g.key, g.netPnlMinor, g.trades]), [
      ["setup:first", 100, 1], ["setup:second", -20, 1], ["none", 7, 1],
    ]);
  }
});

it("joins monthly setup figures by id even with duplicate labels or renamed setups", () => {
  const left = [{ key: "setup:a", label: "Same", netMinor: 100 }, { key: "setup:b", label: "Same", netMinor: 20 }, { key: "none", label: "No setup", netMinor: 5 }];
  const right = [{ key: "setup:b", label: "Renamed", netMinor: 200 }, { key: "setup:c", label: "No setup", netMinor: 30 }];
  const joined = compareFaceGroups(left, right);
  assert.equal(joined.length, 4);
  const b = joined.find((g) => g.key === "setup:b")!;
  assert.equal(b.left?.netMinor, 20); assert.equal(b.right?.netMinor, 200);
  assert.equal(joined.find((g) => g.key === "setup:a")?.right, undefined);
  assert.equal(joined.find((g) => g.key === "none")?.right, undefined);
});

it("retains ordered empty weekday rows when a month is held back", () => {
  const rows = compareFaceGroups([], [], ["Monday", "Tuesday"]);
  assert.deepEqual(rows.map((row) => row.key), ["Monday", "Tuesday"]);
  assert.ok(rows.every((row) => row.left === undefined && row.right === undefined));
});
