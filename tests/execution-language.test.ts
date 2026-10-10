import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  POSITION_EFFECT_LABELS,
  describeExecutions,
  executionAction,
  executionActions,
  quantityUnit,
  quantityUnitFor,
  walkFills,
} from "../lib/trading/execution-language.ts";
import { MARKETS } from "../lib/trading/markets.ts";

const fill = (side: string, quantity: string) => ({ side, quantity });

/** The action a trader would read beside each fill, in one market's language. */
function reading(market: Parameters<typeof executionAction>[0], fills: { side: string; quantity: string }[]) {
  const steps = walkFills(fills);
  return fills.map((item, index) => {
    const action = executionAction(market, item.side, steps[index].before);
    return `${action?.code ?? action?.label ?? "?"} ${item.quantity} ${steps[index].effect ?? "—"}`;
  });
}

/* ────────────────────────────────────────────────────── what a fill did ───── */

describe("what each fill did to the position", () => {
  it("opens, adds, reduces and closes, in that order, from a short", () => {
    assert.deepEqual(
      walkFills([fill("sell", "500"), fill("sell", "500"), fill("buy", "300"), fill("buy", "700")])
        .map((step) => step.effect),
      ["opened", "added", "reduced", "closed"],
    );
  });

  it("keeps the position's own direction through a reducing fill", () => {
    // The bug this guards: taking the direction from the fill rather than the position
    // turns a long being sold down into a short, and renames every later fill wrongly.
    assert.deepEqual(
      walkFills([fill("buy", "10"), fill("sell", "4"), fill("sell", "3")]).map((step) => step.before),
      ["flat", "long", "long"],
    );
  });

  it("asks the trader for none of it", () => {
    // Opened/Added/Reduced/Closed is arithmetic over the ordered fills, so the only
    // inputs here are side and quantity. A price or a time would make it a guess.
    const withoutPrices = walkFills([fill("buy", "10"), fill("sell", "10")]);
    assert.deepEqual(withoutPrices.map((step) => step.effect), ["opened", "closed"]);
  });

  it("says nothing at all once a fill cannot be read", () => {
    for (const bad of ["", " ", "abc", "0", "-5"]) {
      const steps = walkFills([fill("buy", "10"), fill("sell", bad), fill("sell", "5")]);
      assert.equal(steps[0].effect, "opened", bad);
      assert.equal(steps[1].effect, null, bad);
      // And nothing after it is guessed past the hole.
      assert.deepEqual(steps[2], { before: null, effect: null }, bad);
    }
  });

  it("stops rather than describing a position flip the engine would refuse", () => {
    const steps = walkFills([fill("buy", "5"), fill("sell", "9")]);
    assert.deepEqual(steps.map((step) => step.effect), ["opened", null]);
  });

  it("stops rather than describing a re-open after a full close", () => {
    const steps = walkFills([fill("buy", "5"), fill("sell", "5"), fill("buy", "5")]);
    assert.deepEqual(steps.map((step) => step.effect), ["opened", "closed", null]);
  });

  it("is empty for no fills, and total for every effect it can name", () => {
    assert.deepEqual(walkFills([]), []);
    assert.deepEqual(Object.keys(POSITION_EFFECT_LABELS).sort(), [
      "added", "closed", "opened", "reduced",
    ]);
  });
});

/*
 * A scalper's trade, which is the shape this interface actually has to survive.
 */
describe("a trade with fifty executions", () => {
  const many = [
    fill("sell", "1000"),
    ...Array.from({ length: 24 }, () => fill("sell", "100")),
    ...Array.from({ length: 24 }, () => fill("buy", "100")),
    fill("buy", "1000"),
  ];

  it("names every one of them without losing the thread", () => {
    assert.equal(many.length, 50);
    const steps = walkFills(many);

    assert.equal(steps[0].effect, "opened");
    assert.deepEqual([...new Set(steps.slice(1, 25).map((step) => step.effect))], ["added"]);
    assert.deepEqual([...new Set(steps.slice(25, 49).map((step) => step.effect))], ["reduced"]);
    assert.equal(steps[49].effect, "closed");

    // The position stays short throughout: a reducing buy does not rename it long.
    assert.deepEqual([...new Set(steps.slice(1).map((step) => step.before))], ["short"]);
  });

  it("costs one pass, not one per fill", () => {
    // Quadratic work here would be felt on every keystroke in a fifty-fill trade.
    const started = process.hrtime.bigint();
    for (let run = 0; run < 200; run += 1) walkFills(many);
    const perRun = Number(process.hrtime.bigint() - started) / 200 / 1e6;
    assert.ok(perRun < 5, `${perRun.toFixed(2)}ms per walk of fifty fills`);
  });
});

/* ─────────────────────────────────────────────────────── what it is called ───── */

describe("naming an execution", () => {
  it("offers exactly two actions in every market, because two is what is stored", () => {
    for (const market of MARKETS) {
      for (const position of ["flat", "long", "short", null] as const) {
        const actions = executionActions(market, position);
        assert.equal(actions.length, 2, market);
        assert.deepEqual(actions.map((action) => action.side), ["buy", "sell"], market);
      }
    }
  });

  it("calls them Buy and Sell everywhere but options", () => {
    for (const market of MARKETS.filter((value) => value !== "options")) {
      for (const position of ["flat", "long", "short", null] as const) {
        assert.deepEqual(
          executionActions(market, position).map((action) => action.label),
          ["Buy", "Sell"],
          market,
        );
        assert.deepEqual(executionActions(market, position).map((action) => action.code), [null, null]);
      }
    }
  });

  /*
   * The four options actions are (side x open-or-close), and open-or-close is derived.
   * So they are a naming of two stored values, never four — which is why none of this
   * needed a schema change.
   */
  it("names options actions for the position the fill lands on", () => {
    const codes = (position: "flat" | "long" | "short" | null) =>
      executionActions("options", position).map((action) => action.code);

    assert.deepEqual(codes("flat"), ["BTO", "STO"], "from flat, either side opens");
    assert.deepEqual(codes("long"), ["BTO", "STC"]);
    assert.deepEqual(codes("short"), ["BTC", "STO"]);
    // Unknown position falls back to the opening pair rather than inventing a state.
    assert.deepEqual(codes(null), ["BTO", "STO"]);
  });

  it("reads a long options trade the way an options trader would write it", () => {
    assert.deepEqual(
      reading("options", [fill("buy", "5"), fill("sell", "2"), fill("sell", "3")]),
      ["BTO 5 opened", "STC 2 reduced", "STC 3 closed"],
    );
  });

  it("reads a short options trade the same way", () => {
    assert.deepEqual(
      reading("options", [fill("sell", "5"), fill("buy", "5")]),
      ["STO 5 opened", "BTC 5 closed"],
    );
  });

  it("never names an action that is not one of the two stored sides", () => {
    assert.equal(executionAction("stocks", "bto", "flat"), null);
    assert.equal(executionAction("options", "", "flat"), null);
    assert.equal(executionAction("options", "buy", "flat")?.side, "buy");
  });

  it("uses each market's own word for size", () => {
    assert.equal(quantityUnit("options"), "contracts");
    assert.equal(quantityUnit("futures"), "contracts");
    assert.equal(quantityUnit("stocks"), "shares");
    assert.equal(quantityUnit("forex"), "lots");
    assert.equal(quantityUnit(null), "units");
  });

  it("describes the detailed mode in the market's own terms", () => {
    assert.equal(describeExecutions("options"), "Record each opening and closing execution separately.");
    for (const market of MARKETS.filter((value) => value !== "options")) {
      assert.equal(describeExecutions(market), "Record each buy and sell separately.", market);
    }
  });
});


describe("concrete quantity unit grammar", () => {
  it("singularizes exact decimal one for each known generic unit", () => {
    for (const [plural, singular] of [["contracts", "contract"], ["shares", "share"], ["lots", "lot"], ["units", "unit"]]) {
      for (const quantity of ["1", "1.0", "1.000000000000000000000000000000"]) {
        assert.equal(quantityUnitFor(quantity, plural), singular);
      }
    }
  });
  it("keeps zero, fractions, multiple and near-one quantities plural without floating-point rounding", () => {
    for (const unit of ["contracts", "shares", "lots", "units"]) {
      for (const quantity of ["0", "0.0", "0.5", "1.5", "2", "-1", "1.000000000000000000000000000001", "0.999999999999999999999999999999"]) {
        assert.equal(quantityUnitFor(quantity, unit), unit);
      }
    }
  });
  it("preserves asset denominations and unknown labels verbatim, including object prototype keys", () => {
    for (const unit of ["BTC", "USD", "USDT", "Shares", "widgets", "constructor", "toString", "__proto__", ""]) {
      assert.equal(quantityUnitFor("1.00", unit), unit);
      assert.equal(quantityUnitFor("2", unit), unit);
    }
  });
  it("does not reinterpret malformed or noncanonical quantities as one", () => {
    for (const quantity of ["", "abc", "1e0", "+1", "01", "1,0", "1_0"]) {
      assert.equal(quantityUnitFor(quantity, "shares"), "shares");
    }
  });
});
