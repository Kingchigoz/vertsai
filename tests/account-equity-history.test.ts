import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  equityCurveNote,
  readEquityHistory,
} from "../app/app/accounts/[accountId]/equity-history.ts";

/*
 * A history read that fails must never be reported as history that does not exist.
 * The index outage this guards against produced exactly that: FAILED_PRECONDITION was
 * swallowed and the curve said the account's days had not been counted.
 */
describe("the equity curve's history read", () => {
  it("reads published history", async () => {
    const read = await readEquityHistory("initial-v1", async () => ({ days: [1, 2, 3, 4, 5, 6] }));
    assert.equal(read.status, "read");
    assert.equal(read.status === "read" && read.history.days.length, 6);
  });

  it("does not read at all without a published generation", async () => {
    let called = false;
    const read = await readEquityHistory(null, async () => {
      called = true;
      return [];
    });
    assert.deepEqual(read, { status: "not-counted" });
    assert.equal(called, false);
  });

  it("reports a failed query as failed, with the real error surfaced", async () => {
    const seen: unknown[] = [];
    const error = Object.assign(new Error("9 FAILED_PRECONDITION: The query requires an index."), { code: 9 });
    const read = await readEquityHistory(
      "initial-v1",
      async () => {
        throw error;
      },
      (e) => seen.push(e),
    );
    assert.deepEqual(read, { status: "failed" });
    assert.deepEqual(seen, [error]);
  });

  it("never lets a failure say the days were not counted or that there is nothing", () => {
    const failed = equityCurveNote("failed", false);
    assert.doesNotMatch(failed, /not counted/);
    assert.doesNotMatch(failed, /Nothing to draw/);
    assert.match(failed, /could not load/);
  });

  it("keeps the truthful empty states for reads that succeeded or had nothing to read", () => {
    assert.match(equityCurveNote("read", false), /Nothing to draw yet/);
    assert.match(equityCurveNote("read", true), /No trading days fall inside this range/);
    assert.match(equityCurveNote("not-counted", false), /has not counted this account's trading days/);
  });
});
