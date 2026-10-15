import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { directionOf, type FinanceEntry } from "../lib/trading/finance.ts";
import { breakEven, breakEvenSince, type LinkedAcquisition } from "../lib/trading/finance-metrics.ts";

let seq = 0;
function entry(on: string, category: FinanceEntry["category"], amountMinor: number, status: "received" | "pending" = "received"): FinanceEntry {
  return {
    id: `e${++seq}`, category, direction: directionOf(category), occurredOn: on, amountMinor, currency: "USD",
    description: "", notes: "", evaluationId: null,
    payout: category === "payout" ? { grossMinor: null, splitBps: null, status } : null,
    withdrawal: null, revision: 1, createdAt: `${on}T00:00:00.000Z`, updatedAt: `${on}T00:00:00.000Z`,
  };
}
const none: LinkedAcquisition = { state: "none" };

describe("the day an account reached break-even (Finance header)", () => {
  it("is the first day the recovered money covered everything invested", () => {
    const entries = [entry("2026-01-05", "activation", 10_000), entry("2026-02-01", "payout", 6_000), entry("2026-04-18", "payout", 8_000)];
    assert.equal(breakEvenSince(entries, none), "2026-04-18");
  });

  it("agrees with breakEven: null while it has not broken even, or with nothing invested", () => {
    const short = [entry("2026-01-05", "activation", 10_000), entry("2026-02-01", "payout", 6_000)];
    assert.equal(breakEven(short, none).remainingMinor > 0, true);
    assert.equal(breakEvenSince(short, none), null);
    assert.equal(breakEvenSince([entry("2026-02-01", "payout", 6_000)], none), null);
  });

  it("restarts when a later cost takes it back below, and counts only received payouts", () => {
    const entries = [
      entry("2026-01-05", "activation", 10_000),
      entry("2026-02-01", "payout", 12_000),
      entry("2026-03-01", "platform_data", 5_000),
      entry("2026-03-10", "payout", 9_000, "pending"),
      entry("2026-05-02", "payout", 4_000),
    ];
    assert.equal(breakEvenSince(entries, none), "2026-05-02");
  });

  it("counts the linked evaluation's acquisition from the start", () => {
    const linked: LinkedAcquisition = { state: "included", sourceAccountId: "src", sourceName: "MAX50", acquisitionMinor: 24_700, refundsMinor: 0, sharedWith: [] };
    const entries = [entry("2026-02-01", "payout", 20_000), entry("2026-03-01", "payout", 10_000)];
    assert.equal(breakEvenSince(entries, linked), "2026-03-01");
  });
});
