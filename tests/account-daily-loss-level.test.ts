import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { ruleLevels } from "../lib/trading/account-analytics.ts";
import { dailyLossLine } from "../app/app/accounts/[accountId]/daily-loss-line.ts";

const LIMIT = 50_000;
const RULES = { profitTargetMinor: 300_000, maxLossMinor: 150_000, dailyLossLimitMinor: LIMIT, minTradingDays: 30 };
const day = (tradingDay: string, netPnlMinor: number) => ({ tradingDay, netPnlMinor });

const page = readFileSync(new URL("../app/app/accounts/[accountId]/page.tsx", import.meta.url), "utf8");
const chart = readFileSync(new URL("../components/app/AccountEquityPro.tsx", import.meta.url), "utf8");

/*
 * The daily loss limit is not drawn on the Account Equity Curve. It lives in Evaluation
 * Progress, as today's realised loss against the allowance. The curve carries Profit Target
 * and Maximum Loss, unchanged.
 */
describe("the Account Equity Curve", () => {
  it("draws no Daily Loss Limit", () => {
    assert.match(page, /\.filter\(\(level\) => level\.key !== "daily"\)/);
    assert.doesNotMatch(chart, /daily/i);
  });

  it("keeps Profit Target and Maximum Loss where they were", () => {
    const onCurve = ruleLevels(RULES, 5_000_000).filter((level) => level.key !== "daily");
    assert.deepEqual(
      onCurve.map((level) => [level.key, level.valueMinor]),
      [["target", 5_300_000], ["max", 4_850_000]],
    );
  });
});

describe("Evaluation Progress keeps today's realised daily-loss usage", () => {
  const days = [day("2026-09-22", -30_000), day("2026-09-23", 73_425)];

  it("reads today's realised loss against the allowance", () => {
    const row = dailyLossLine({ days, today: "2026-09-22", dailyLossLimitMinor: LIMIT, currency: "USD" })!;
    assert.equal(row.share, 0.6);
    assert.equal(row.line, "$300.00 realised today (60%)");
  });

  it("uses nothing on a day that has not traded yet", () => {
    const row = dailyLossLine({ days, today: "2026-09-28", dailyLossLimitMinor: LIMIT, currency: "USD" })!;
    assert.equal(row.line, "$0.00 realised today (0%)");
  });

  it("uses nothing on a profitable day, and never lifetime P&L", () => {
    assert.equal(dailyLossLine({ days, today: "2026-09-23", dailyLossLimitMinor: LIMIT, currency: "USD" })!.share, 0);
  });

  it("says nothing it cannot measure", () => {
    assert.equal(dailyLossLine({ days: null, today: "2026-09-23", dailyLossLimitMinor: LIMIT, currency: "USD" }), null);
  });
});
