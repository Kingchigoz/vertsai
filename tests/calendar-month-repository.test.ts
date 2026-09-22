import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

import type { Trade } from "../lib/trading/trades.ts";

type Page = {
  trades: Trade[];
  nextCursor: string | null;
  cursorMissing: boolean;
};

const trade = (id: string): Trade => ({ id }) as Trade;
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function loadReader(
  readPage: (query: Record<string, unknown>) => Promise<Page>,
  readSpan: () => Promise<{ first: string; last: string } | null> = async () => null,
) {
  const exports = {};
  const source = readFileSync(
    new URL("../lib/firestore/calendar-month.ts", import.meta.url),
    "utf8",
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });

  runInNewContext(outputText, {
    exports,
    require: (name: string) => {
      if (name === "server-only") return {};
      if (name === "@/lib/firestore/trades") {
        return {
          listTradePage: (_uid: string, query: Record<string, unknown>) => readPage(query),
          accountTradedSpan: () => readSpan(),
        };
      }
      if (name === "@/lib/trading/calendar") return {};
      throw new Error(`Unexpected module: ${name}`);
    },
    console: { error: () => {} },
  });

  return exports as typeof import("../lib/firestore/calendar-month.ts");
}

describe("the Calendar month Trade reader", () => {
  it("drains the bounded account/date query through every cursor", async () => {
    const calls: Record<string, unknown>[] = [];
    const reader = loadReader(async (query) => {
      calls.push({ ...query });
      return query.cursor
        ? { trades: [trade("c")], nextCursor: null, cursorMissing: false }
        : { trades: [trade("a"), trade("b")], nextCursor: "b", cursorMissing: false };
    });

    const result = await reader.readMonthTrades(
      "owner",
      "account-1",
      "2026-03-01",
      "2026-03-31",
    );

    assert.equal(result.status, "complete");
    if (result.status === "complete") {
      assert.deepEqual(plain(result.trades.map((item) => item.id)), ["a", "b", "c"]);
    }
    assert.deepEqual(
      calls.map(({ accountId, fromTradingDay, toTradingDay, limit, cursor }) => ({ accountId, fromTradingDay, toTradingDay, limit, cursor })),
      [
        { accountId: "account-1", fromTradingDay: "2026-03-01", toTradingDay: "2026-03-31", limit: 200, cursor: null },
        { accountId: "account-1", fromTradingDay: "2026-03-01", toTradingDay: "2026-03-31", limit: 200, cursor: "b" },
      ],
    );
  });

  it("fails closed when a deleted cursor makes the underlying reader restart", async () => {
    let calls = 0;
    const reader = loadReader(async () => {
      calls += 1;
      return calls === 1
        ? { trades: [trade("a")], nextCursor: "a", cursorMissing: false }
        : { trades: [trade("a")], nextCursor: "a", cursorMissing: true };
    });

    assert.deepEqual(
      plain(await reader.readMonthTrades("owner", "account-1", "2026-03-01", "2026-03-31")),
      { status: "unavailable", reason: "cursor-changed" },
    );
  });

  it("never exposes a partial total after the operational page ceiling", async () => {
    let calls = 0;
    const reader = loadReader(async () => {
      calls += 1;
      return { trades: [trade(`t-${calls}`)], nextCursor: `t-${calls}`, cursorMissing: false };
    });

    assert.deepEqual(
      plain(await reader.readMonthTrades("owner", "account-1", "2026-03-01", "2026-03-31")),
      { status: "unavailable", reason: "limit" },
    );
    assert.equal(calls, reader.CALENDAR_TRADE_MAX_PAGES);
  });

  it("fails closed when the month query itself is unavailable", async () => {
    const reader = loadReader(async () => {
      throw new Error("FAILED_PRECONDITION: The query requires an index.");
    });

    assert.deepEqual(
      plain(await reader.readMonthTrades("owner", "account-1", "2026-03-01", "2026-03-31")),
      { status: "unavailable", reason: "read-failed" },
    );
  });

  it("withholds No Trades classification when the span index is unavailable", async () => {
    const reader = loadReader(
      async () => ({ trades: [], nextCursor: null, cursorMissing: false }),
      async () => {
        throw new Error("FAILED_PRECONDITION: The query requires an index.");
      },
    );

    assert.deepEqual(
      plain(await reader.readAccountTradedSpan("owner", "account-1")),
      { status: "unavailable" },
    );
  });

  it("checks in the ascending account/trading-day index required by the earliest probe", () => {
    const config = JSON.parse(
      readFileSync(new URL("../firestore.indexes.json", import.meta.url), "utf8"),
    ) as {
      indexes: Array<{
        collectionGroup: string;
        queryScope: string;
        fields: Array<{ fieldPath: string; order: string }>;
      }>;
    };

    assert.equal(
      config.indexes.some(
        (index) =>
          index.collectionGroup === "trades" &&
          index.queryScope === "COLLECTION" &&
          JSON.stringify(index.fields) ===
            JSON.stringify([
              { fieldPath: "accountId", order: "ASCENDING" },
              { fieldPath: "tradingDay", order: "ASCENDING" },
            ]),
      ),
      true,
    );
  });
});
