import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deriveTrade } from "../lib/trading/trade-derivation.ts";
import { parseExecutions, type Execution } from "../lib/trading/executions.ts";

const context = {
  market: "stocks" as const,
  instrument: { market: "stocks" as const, settlementCurrency: "USD" },
  currency: "USD",
};
function fill(sequence: number, side: "buy" | "sell", quantity: string, price: string): Execution {
  return { sequence, side, quantity, price, at: "2026-03-10T10:00:00.123Z",
    feeMinor: 0, externalId: null, fingerprint: null };
}
function derive(values: Execution[]) {
  const result = deriveTrade(values, context);
  assert.ok(result.ok);
  return result.trade;
}

describe("explicit same-timestamp execution sequence", () => {
  for (const side of ["buy", "sell"] as const) {
    const close = side === "buy" ? "sell" : "buy";
    const sign = side === "buy" ? 1 : -1;
    it(side + ": two different prices retain intended opening direction", () => {
      const fills = [fill(10, side, "1", "10"), fill(20, close, "1", "12")];
      const result = derive(fills);
      assert.equal(result.direction, side === "buy" ? "long" : "short");
      assert.equal(result.grossPnlMinor, sign * 200);
      assert.deepEqual(derive([...fills].reverse()), result);
    });
    it(side + ": scale-in before partial close uses the combined average", () => {
      const fills = [fill(0, side, "2", "10"), fill(1, side, "2", "20"), fill(2, close, "1", "30")];
      assert.equal(derive(fills).grossPnlMinor, sign * 1500);
      assert.equal(derive(fills).avgEntry, "15.0000000000");
    });
    it(side + ": partial close before scale-in uses the earlier cost", () => {
      const fills = [fill(0, side, "2", "10"), fill(2, side, "2", "20"), fill(1, close, "1", "30")];
      assert.equal(derive(fills).grossPnlMinor, sign * 2000);
      assert.equal(derive(fills).avgEntry, "16.6666666667");
      assert.deepEqual(derive([...fills].reverse()), derive(fills));
    });
    it(side + ": swapping only entry sequence leaves weighted-average P&L unchanged", () => {
      const fills = [fill(0, side, "2", "10"), fill(1, side, "2", "20"), fill(2, close, "1", "30")];
      const swapped = fills.map((e) => ({ ...e, sequence: e.sequence === 0 ? 1 : e.sequence === 1 ? 0 : 2 }));
      assert.equal(derive(swapped).grossPnlMinor, derive(fills).grossPnlMinor);
      assert.equal(derive(swapped).avgEntry, derive(fills).avgEntry);
    });
  }

  it("rejects duplicate sequences even across different timestamps", () => {
    const a = fill(1, "buy", "1", "10");
    const b = { ...fill(1, "sell", "1", "11"), at: "2026-03-10T11:00:00Z" };
    const result = parseExecutions([a, b], "stocks");
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.issues[0].field, "sequence");
  });

  it("rejects missing, negative, fractional and unsafe sequence values", () => {
    for (const sequence of [undefined, -1, 0.5, Number.MAX_SAFE_INTEGER + 1, "1"]) {
      assert.equal(parseExecutions([{ ...fill(0, "buy", "1", "10"), sequence } as Execution], "stocks").ok, false);
    }
  });

  it("timestamps take precedence over sequence and equivalent offsets share an instant", () => {
    const a = { ...fill(100, "buy", "2", "10"), at: "2026-03-10T09:00:00Z" };
    const b = { ...fill(0, "buy", "2", "20"), at: "2026-03-10T10:00:00Z" };
    const c = { ...fill(1, "sell", "1", "30"), at: "2026-03-10T06:00:00-04:00" };
    assert.equal(derive([c, b, a]).grossPnlMinor, 1500);
  });
});
