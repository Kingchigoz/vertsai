import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { isTradingDay } from "../lib/trading/trading-day.ts";

function load<T>(path: string, imports: Record<string, unknown>): T {
  const code = ts.transpileModule(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  runInNewContext(code, { exports, require: (name: string) => { assert.ok(name in imports, name); return imports[name]; } });
  return exports as T;
}

test("day review reader includes trades beyond both old caps with at most 50 concurrent reads", async () => {
  let active = 0, maximum = 0;
  const ids: string[] = [];
  const { readDayReviews } = load<typeof import("../lib/server/day-reviews")>("lib/server/day-reviews.ts", {
    "server-only": {},
    "@/lib/firestore/reviews": { getReview: async (uid: string, id: string) => {
      assert.equal(uid, "owner"); ids.push(id); active++; maximum = Math.max(maximum, active);
      await Promise.resolve(); active--; return { adherence: "yes" };
    } },
  });
  const trades = Array.from({ length: 451 }, (_, i) => ({ id: `trade-${i}` }));
  const found = await readDayReviews("owner", [...trades, trades[0]]);
  assert.equal(found.size, 451); assert.equal(ids.length, 451); assert.ok(maximum <= 50);
  assert.equal(found.get("trade-450"), "yes");
});

test("review read failure stays unreadable instead of declaring an unreviewed trade", async () => {
  const { readDayReviews } = load<typeof import("../lib/server/day-reviews")>("lib/server/day-reviews.ts", {
    "server-only": {}, "@/lib/firestore/reviews": { getReview: async () => { throw new Error("offline"); } },
  });
  await assert.rejects(readDayReviews("owner", [{ id: "trade" }]), /offline/);
});

function actionHarness(options: { authenticated?: boolean; owned?: boolean; complete?: boolean } = {}) {
  const calls: string[] = [];
  const { readDayReviewsAction } = load<typeof import("../app/app/calendar/review-actions")>("app/app/calendar/review-actions.ts", {
    "@/lib/auth/session": { getSessionUser: async () => options.authenticated === false ? null : { uid: "owner" } },
    "@/lib/firestore/accounts": { getAccount: async (uid: string) => { assert.equal(uid, "owner"); calls.push("account"); return options.owned === false ? null : {}; } },
    "@/lib/firestore/calendar-month": { readMonthTrades: async (uid: string, account: string, from: string, to: string) => {
      assert.equal(uid, "owner"); assert.equal(account, "account"); assert.equal(from, "2026-10-05"); assert.equal(to, from); calls.push("day");
      return options.complete === false ? { status: "unavailable" } : { status: "complete", trades: [{ id: "selected", accountId: account, tradingDay: from }, { id: "other-day", accountId: account, tradingDay: "2026-10-06" }, { id: "other-account", accountId: "foreign", tradingDay: from }] };
    } },
    "@/lib/server/day-reviews": { readDayReviews: async (uid: string, trades: { id: string }[]) => {
      assert.equal(uid, "owner"); assert.deepEqual(Array.from(trades, (t) => t.id), ["selected"]); calls.push("reviews"); return new Map([["selected", "yes"]]);
    } },
    "@/lib/trading/trading-day": { isTradingDay },
  });
  return { run: (account = "account", day = "2026-10-05") => readDayReviewsAction(account, day), calls };
}

test("Calendar review action derives review ids only from the owned selected day", async () => {
  const h = actionHarness(); assert.equal((await h.run()).selected, "yes");
  assert.deepEqual(h.calls, ["account", "day", "reviews"]);
  for (const options of [{ authenticated: false }, { owned: false }]) {
    const refused = actionHarness(options); await assert.rejects(refused.run(), /unavailable/); assert.ok(!refused.calls.includes("reviews"));
  }
  const invalid = actionHarness(); await assert.rejects(invalid.run("../foreign"), /unavailable/); await assert.rejects(invalid.run("account", "not-a-day"), /unavailable/); assert.deepEqual(invalid.calls, []);
  const partial = actionHarness({ complete: false }); await assert.rejects(partial.run(), /unavailable/); assert.ok(!partial.calls.includes("reviews"));
});


test("Home keeps unreadable reviews unavailable and suppresses AI facts using existing Today state", () => {
  const page = readFileSync(new URL("../app/app/(home)/page.tsx", import.meta.url), "utf8");
  assert.match(page, /readDayReviews\(user\.uid, todayTrades \?\? \[\]\)\.catch\(\(\) => null\)/);
  assert.match(page, /const dayFacts =\s*reviews && todayTrades && todayTrades\.length\s*\? homeDayFacts/);
  assert.match(page, /if \(!dayFacts\) return null;/);
  assert.match(page, /trades: reviews && todayTrades\s*\? todayTrades\.map/);
  assert.match(page, /available: todayTrades !== null && reviews !== null/);
  assert.doesNotMatch(page, /todayTrades[^;]*slice\(0, 100\)/);
});
