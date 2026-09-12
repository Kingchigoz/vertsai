import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ZERO,
  absDecimal,
  addDecimal,
  compareDecimal,
  decimalToString,
  divideDecimal,
  fitsPrecision,
  isZeroDecimal,
  MAX_SCALE,
  multiplyDecimal,
  negateDecimal,
  normalizeDecimal,
  parseDecimal,
  parseUserDecimal,
  rescale,
  roundDecimal,
  subtractDecimal,
} from "../lib/trading/decimal.ts";
import {
  addMoney,
  currencyExponent,
  decimalToMinor,
  formatMoney,
  minorToDecimal,
  minorToString,
  money,
  parseAmountToMinor,
  retargetAmountText,
} from "../lib/trading/money.ts";

/** Parse-and-print, the shape almost every assertion below takes. */
const d = (s: string) => {
  const value = parseDecimal(s);
  assert.ok(value, `failed to parse ${s}`);
  return value;
};
const str = decimalToString;

describe("parsing canonical decimals", () => {
  it("round-trips the values this product actually stores", () => {
    for (const value of [
      "118.20", // a stock price
      "118.325", // an average entry across two fills
      "0.00123456", // a crypto quantity
      "1.08453", // a forex price, five decimals
      "4523.25", // a futures price on a quarter tick
      "43251.17",
      "-12.5",
      "0",
      "1000000",
    ]) {
      assert.equal(str(d(value)), value, value);
    }
  });

  it("rejects anything that is not canonical", () => {
    for (const bad of [
      "1e5", // exponent notation
      "+3", // leading plus
      "01", // leading zero
      "1.", // trailing point
      ".5", // bare fraction
      "1,000", // separators
      " 1 2 ", // spaces inside
      "abc",
      "",
      "-",
      "--1",
      "1.2.3",
    ]) {
      assert.equal(parseDecimal(bad), null, `${bad} was accepted`);
    }
  });

  it("rejects more decimal places than we will ever store", () => {
    assert.ok(parseDecimal(`0.${"1".repeat(MAX_SCALE)}`));
    assert.equal(parseDecimal(`0.${"1".repeat(MAX_SCALE + 1)}`), null);
  });

  it("accepts looser human input separately", () => {
    assert.equal(str(parseUserDecimal("1,234.50")!), "1234.50");
    assert.equal(str(parseUserDecimal(" 25000 ")!), "25000");
    assert.equal(str(parseUserDecimal("+3")!), "3");
    assert.equal(str(parseUserDecimal(".5")!), "0.5");
    assert.equal(str(parseUserDecimal("5.")!), "5");
    assert.equal(str(parseUserDecimal("007")!), "7");
    assert.equal(parseUserDecimal(""), null);
    assert.equal(parseUserDecimal("abc"), null);
  });
});

describe("normalising and rescaling", () => {
  it("drops trailing zeros without changing the value", () => {
    assert.equal(str(normalizeDecimal(d("118.2000"))), "118.2");
    assert.equal(str(normalizeDecimal(d("100"))), "100");
    assert.equal(str(normalizeDecimal(d("0.000"))), "0");
    assert.equal(compareDecimal(normalizeDecimal(d("1.500")), d("1.5")), 0);
  });

  it("raises scale exactly and refuses to lower it silently", () => {
    assert.equal(str(rescale(d("1.5"), 5)), "1.50000");
    assert.throws(() => rescale(d("1.55"), 1), /cannot reduce/);
  });

  it("knows whether a value fits an instrument's precision", () => {
    assert.equal(fitsPrecision(d("118.20"), 2), true);
    assert.equal(fitsPrecision(d("118.205"), 2), false);
    assert.equal(fitsPrecision(d("0.00123456"), 8), true);
    assert.equal(fitsPrecision(d("0.000000001"), 8), false);
  });
});

describe("arithmetic", () => {
  it("adds and subtracts across different scales", () => {
    assert.equal(str(addDecimal(d("118.20"), d("0.005"))), "118.205");
    assert.equal(str(subtractDecimal(d("118.45"), d("118.20"))), "0.25");
    assert.equal(str(addDecimal(d("-12.5"), d("12.5"))), "0.0");
  });

  it("does what floating point cannot", () => {
    // 0.1 + 0.2 === 0.30000000000000004 in binary floating point.
    assert.equal(str(addDecimal(d("0.1"), d("0.2"))), "0.3");
    assert.notEqual(0.1 + 0.2, 0.3);
  });

  it("multiplies exactly", () => {
    assert.equal(str(multiplyDecimal(d("0.00123456"), d("43251.17"))), "53.3961644352");
    assert.equal(str(multiplyDecimal(d("1000"), d("118.20"))), "118200.00");
    assert.equal(str(multiplyDecimal(d("-500"), d("0.25"))), "-125.00");
  });

  it("holds a position value that would overflow a JavaScript number", () => {
    // 10,000,000 shares at 99,999.99 is ~1e12; scaled to nine decimals that is 1e21,
    // far beyond MAX_SAFE_INTEGER. BigInt carries it exactly.
    const value = multiplyDecimal(d("10000000"), d("99999.99"));
    assert.equal(str(value), "999999900000.00");

    const huge = multiplyDecimal(d("999999999999.999999"), d("999999999999.999999"));
    assert.equal(
      str(huge),
      "999999999999999998000000.000000000001",
    );
    assert.ok(
      Number(str(huge)) > Number.MAX_SAFE_INTEGER,
      "the test value must genuinely exceed the float-safe range",
    );
  });

  it("compares, negates and takes absolutes", () => {
    assert.equal(compareDecimal(d("1.10"), d("1.1")), 0);
    assert.equal(compareDecimal(d("1.10"), d("1.2")), -1);
    assert.equal(compareDecimal(d("2"), d("1.999999")), 1);
    assert.equal(str(negateDecimal(d("1.5"))), "-1.5");
    assert.equal(str(absDecimal(d("-1.5"))), "1.5");
    assert.equal(isZeroDecimal(ZERO), true);
    assert.equal(isZeroDecimal(d("0.000")), true);
  });

  it("divides to a requested scale and refuses division by zero", () => {
    assert.equal(str(divideDecimal(d("1"), d("3"), 6)), "0.333333");
    assert.equal(str(divideDecimal(d("2"), d("3"), 6)), "0.666667");
    // The average entry of 500 @ 118.20 and 500 @ 118.45.
    const total = addDecimal(
      multiplyDecimal(d("500"), d("118.20")),
      multiplyDecimal(d("500"), d("118.45")),
    );
    assert.equal(str(divideDecimal(total, d("1000"), 5)), "118.32500");
    assert.throws(() => divideDecimal(d("1"), d("0"), 2), /Division by zero/);
  });

  it("rounds division from the exact remainder rather than one guard digit", () => {
    assert.equal(str(divideDecimal(d("100501"), d("100000"), 2)), "1.01");
    assert.equal(str(divideDecimal(d("-100501"), d("100000"), 2)), "-1.01");
    assert.equal(str(divideDecimal(d("100501"), d("-100000"), 2)), "-1.01");
    assert.equal(str(divideDecimal(d("-100501"), d("-100000"), 2)), "1.01");
  });

  it("handles half-even division boundaries for both signs", () => {
    for (const [numerator, expected] of [
      ["1005", "1.00"],
      ["1015", "1.02"],
      ["-1005", "-1.00"],
      ["-1015", "-1.02"],
    ] as const) {
      assert.equal(str(divideDecimal(d(numerator), d("1000"), 2)), expected);
    }
  });

  it("handles numerator and denominator scales in either direction", () => {
    assert.equal(str(divideDecimal(d("0.000000000000000001"), d("1"), 2)), "0.00");
    assert.equal(
      str(divideDecimal(d("1"), d("0.000000000000000001"), 2)),
      "1000000000000000000.00",
    );
    assert.equal(str(divideDecimal(d("0.00000001"), d("0.00000002"), 18)), "0.500000000000000000");
    assert.equal(str(divideDecimal(d("1.08453125"), d("100000"), 12)), "0.000010845312");
  });

  it("divides values far beyond Number's exact range", () => {
    assert.equal(
      str(divideDecimal(d("999999999999999999999999999999"), d("3"), 2)),
      "333333333333333333333333333333.00",
    );
  });
});

describe("rounding", () => {
  it("rounds half to even, so a million roundings do not drift", () => {
    const halves: [string, string][] = [
      ["0.5", "0"],
      ["1.5", "2"],
      ["2.5", "2"],
      ["3.5", "4"],
      ["-0.5", "0"],
      ["-2.5", "-2"],
    ];
    for (const [input, expected] of halves) {
      assert.equal(str(roundDecimal(d(input), 0)), expected, input);
    }
  });

  it("rounds half up when explicitly asked", () => {
    assert.equal(str(roundDecimal(d("2.5"), 0, "half-up")), "3");
    assert.equal(str(roundDecimal(d("-2.5"), 0, "half-up")), "-3");
  });

  it("truncates when explicitly asked", () => {
    assert.equal(str(roundDecimal(d("2.99"), 0, "trunc")), "2");
    assert.equal(str(roundDecimal(d("-2.99"), 0, "trunc")), "-2");
  });

  it("rounds to a scale rather than only to integers", () => {
    assert.equal(str(roundDecimal(d("118.20499"), 2)), "118.20");
    assert.equal(str(roundDecimal(d("118.205"), 2)), "118.20", "half to even");
    assert.equal(str(roundDecimal(d("118.215"), 2)), "118.22", "half to even");
  });

  it("raises scale exactly and lowers it only through explicit rounding", () => {
    const raised = rescale(d("1.25"), 8);
    assert.equal(str(raised), "1.25000000");
    assert.equal(str(roundDecimal(raised, 2)), "1.25");
    assert.equal(str(roundDecimal(d("1.255"), 2)), "1.26");
  });
});

describe("money conversion", () => {
  it("converts a decimal into minor units for currencies with 0, 2 and 3 decimals", () => {
    assert.equal(decimalToMinor(d("12.50"), "USD"), 1250);
    assert.equal(decimalToMinor(d("1250"), "JPY"), 1250);
    assert.equal(decimalToMinor(d("1.250"), "KWD"), 1250);
  });

  it("rounds to minor units half-even at the money boundary", () => {
    assert.equal(decimalToMinor(d("0.125"), "USD"), 12);
    assert.equal(decimalToMinor(d("0.135"), "USD"), 14);
    assert.equal(decimalToMinor(d("12.5"), "JPY"), 12);
    assert.equal(decimalToMinor(d("13.5"), "JPY"), 14);
  });

  it("round-trips minor units back to a decimal", () => {
    assert.equal(minorToString(1250, "USD"), "12.50");
    assert.equal(minorToString(1250, "JPY"), "1250");
    assert.equal(minorToString(1250, "KWD"), "1.250");
    assert.equal(str(minorToDecimal(-1250, "USD")), "-12.50");
  });

  it("turns a realised crypto P&L into cents exactly once", () => {
    // 0.00123456 BTC bought at 43,251.17 and sold at 43,351.17 — a $100 move.
    const quantity = d("0.00123456");
    const gross = multiplyDecimal(quantity, subtractDecimal(d("43351.17"), d("43251.17")));
    assert.equal(str(gross), "0.1234560000");
    assert.equal(decimalToMinor(gross, "USD"), 12);
  });

  it("refuses an amount too large to store exactly, rather than truncating it", () => {
    // Beyond 2^53 minor units a JavaScript number silently loses digits, and the result
    // would look perfectly ordinary. Refusing is the only safe answer.
    const safe = { units: BigInt(Number.MAX_SAFE_INTEGER), scale: 2 };
    assert.equal(decimalToMinor(safe, "USD"), Number.MAX_SAFE_INTEGER);

    const unsafe = { units: BigInt(Number.MAX_SAFE_INTEGER) + 1n, scale: 2 };
    assert.throws(() => decimalToMinor(unsafe, "USD"), /too large to store exactly/);
    assert.throws(
      () => decimalToMinor({ units: -(BigInt(Number.MAX_SAFE_INTEGER) + 1n), scale: 2 }, "USD"),
      /too large to store exactly/,
    );
  });

  it("rejects unsafe stored money values and aggregate overflow", () => {
    assert.throws(() => money(Number.MAX_SAFE_INTEGER + 1, "USD"), /safe/);
    assert.throws(() => minorToDecimal(Number.MAX_SAFE_INTEGER + 1, "USD"), /safe/);
    assert.throws(
      () => addMoney(money(Number.MAX_SAFE_INTEGER, "USD"), money(1, "USD")),
      /safe integer range/,
    );
  });

  it("formats from the exact decimal rather than a divided float", () => {
    // Intl separates some currency codes from the number with U+00A0, so compare on
    // ordinary spaces rather than encoding a locale detail into the expectation.
    const fmt = (minor: number, currency: string) =>
      formatMoney({ minor, currency }).replace(/\u00a0/g, " ");

    assert.equal(fmt(1250, "USD"), "$12.50");
    assert.equal(fmt(1250, "JPY"), "¥1,250");
    assert.equal(fmt(1250, "KWD"), "KWD 1.250");
    assert.equal(fmt(-250050, "USD"), "-$2,500.50");

    // 999999999999999 / 100 is not representable as a float; via the decimal string it is.
    assert.equal(fmt(999_999_999_999_999, "USD"), "$9,999,999,999,999.99");
  });

  it("retargets a typed amount when the currency changes, or refuses to", () => {
    // Exactly representable: rewritten in the new currency's terms.
    assert.deepEqual(retargetAmountText("25000.00", "JPY"), {
      kind: "rescaled",
      text: "25000",
    });
    assert.deepEqual(retargetAmountText("1.250", "USD"), {
      kind: "rescaled",
      text: "1.25",
    });
    assert.deepEqual(retargetAmountText("25000.50", "KWD"), {
      kind: "rescaled",
      text: "25000.5",
    });

    // Not representable: the typed text is left alone and flagged. Rounding 25000.50 to
    // 25000 or 25001 would change the trader's money without telling them.
    assert.deepEqual(retargetAmountText("25000.50", "JPY"), {
      kind: "needs-attention",
      exponent: 0,
    });
    assert.deepEqual(retargetAmountText("1.253", "USD"), {
      kind: "needs-attention",
      exponent: 2,
    });

    // Nothing typed, or nothing parseable: ordinary validation handles it.
    assert.deepEqual(retargetAmountText("", "JPY"), { kind: "unchanged" });
    assert.deepEqual(retargetAmountText("abc", "USD"), { kind: "unchanged" });
  });

  it("never changes what an amount is worth while retargeting", () => {
    /*
     * The invariant is about the *value*, not about minor units — comparing minor units
     * across two currencies is meaningless, and the original text is often invalid in
     * the target currency, which is precisely why it is being rewritten. So compare the
     * decimals.
     */
    for (const [text, currency] of [
      ["25000.00", "JPY"],
      ["1.250", "USD"],
      ["12.5", "KWD"],
      ["0.10", "USD"],
      ["100", "JPY"],
    ] as const) {
      const result = retargetAmountText(text, currency);
      assert.equal(result.kind, "rescaled", `${text} → ${currency}`);
      if (result.kind !== "rescaled") continue;

      assert.equal(
        compareDecimal(parseUserDecimal(text)!, parseUserDecimal(result.text)!),
        0,
        `${text} → ${result.text} changed value`,
      );

      // And the rewritten text is storable in the target currency, which the original
      // may not have been.
      assert.notEqual(
        parseAmountToMinor(result.text, currency),
        null,
        `${result.text} is not storable in ${currency}`,
      );
    }
  });

  it("agrees with the form parser", () => {
    assert.equal(parseAmountToMinor("12.50", "USD"), decimalToMinor(d("12.50"), "USD"));
    assert.equal(currencyExponent("JPY"), 0);
  });
});
