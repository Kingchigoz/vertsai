import {
  decimalToString,
  normalizeDecimal,
  parseUserDecimal,
  roundDecimal,
  type Decimal,
  type RoundingMode,
} from "./decimal.ts";

/**
 * Money, as an integer count of a currency's minor units.
 *
 * Prices and quantities need arbitrary decimals and live in decimal.ts. Money does not:
 * a currency has a fixed number of decimal places and a broker settles to exactly that,
 * so an integer count of minor units is not an approximation of the amount — it is the
 * amount. Stored that way it reconciles exactly across any number of trades.
 *
 * The minor unit is NOT always a hundredth. It is 10^-exponent, and the exponent varies:
 *
 *   JPY, KRW, ISK, VND   0    ¥1,250  is 1250 minor units
 *   USD, CAD, EUR, GBP   2    $12.50  is 1250 minor units
 *   KWD, BHD, JOD, TND   3    KD1.250 is 1250 minor units
 *
 * The same integer means three different amounts, which is why nothing in this module
 * hardcodes 100. The exponent is asked of the runtime rather than kept in a table here,
 * so it stays correct as ISO 4217 changes.
 *
 * The currency travels with the amount for the same reason capitalKind travels with an
 * account: the only way to be sure two numbers are never wrongly added is to make the
 * adding function refuse.
 */
export interface Money {
  minor: number;
  /** ISO 4217, uppercase. */
  currency: string;
}

/**
 * Currency is an ISO 4217 code, not a product limitation.
 *
 * Vertsai records Forex and is not a North-American product, so restricting accounts to
 * a handful of codes would be a design decision masquerading as a safety measure. The
 * safety rule is the *other* one: totals never combine two currencies, whatever they
 * are. That rule is enforced by addMoney and addToTotals and does not care how many
 * codes exist.
 *
 * An account's currency is the currency it is denominated and reported in. It is not
 * related to a Forex instrument's base/quote pair — a EUR/USD position can perfectly
 * well be held in a GBP-denominated account, and the pair lives on the instrument in
 * the trade model, not here.
 *
 * Validation asks the runtime for the real ISO list rather than hard-coding one, so it
 * stays correct as codes are added or retired. The regex is the fallback for a runtime
 * without Intl.supportedValuesOf; it accepts the shape of a code, which is still far
 * tighter than accepting any string.
 */
export type Currency = string;

/** Offered first in pickers. Everything else remains selectable. */
export const COMMON_CURRENCIES = [
  "USD",
  "CAD",
  "EUR",
  "GBP",
  "AUD",
  "JPY",
  "CHF",
  "NZD",
] as const;

export const DEFAULT_CURRENCY = "USD";

const CURRENCY_CODE = /^[A-Z]{3}$/;

let isoCurrencies: Set<string> | null | undefined;

function knownCurrencies(): Set<string> | null {
  if (isoCurrencies !== undefined) return isoCurrencies;
  try {
    const supported = (
      Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
    ).supportedValuesOf?.("currency");
    isoCurrencies = supported ? new Set(supported) : null;
  } catch {
    isoCurrencies = null;
  }
  return isoCurrencies;
}

/** Every code the runtime knows, common ones first, for building a picker. */
export interface CurrencyOptions {
  common: string[];
  others: string[];
}

export function currencyOptions(): CurrencyOptions {
  const common = [...COMMON_CURRENCIES];
  const known = knownCurrencies();
  const others = known
    ? [...known].filter((code) => !common.includes(code as never)).sort()
    : [];
  return { common, others };
}

export function isCurrency(value: unknown): value is Currency {
  if (typeof value !== "string") return false;
  const code = value.toUpperCase();
  if (!CURRENCY_CODE.test(code)) return false;
  const known = knownCurrencies();
  return known ? known.has(code) : true;
}

export function money(minor: number, currency: string): Money {
  if (!Number.isSafeInteger(minor)) {
    throw new Error("Money must be a safely representable integer number of minor units.");
  }
  return { minor, currency: currency.toUpperCase() };
}

/**
 * Refuses to add two different currencies.
 *
 * This throws rather than returning a result because a silent currency mix is exactly
 * the class of bug this module exists to prevent, and a caller that has not thought
 * about it should fail loudly in a test rather than quietly in a total.
 */
export function addMoney(a: Money, b: Money): Money {
  if (a.currency !== b.currency) {
    throw new Error(`Refusing to add ${a.currency} to ${b.currency}.`);
  }
  const minor = a.minor + b.minor;
  if (!Number.isSafeInteger(a.minor) || !Number.isSafeInteger(b.minor) || !Number.isSafeInteger(minor)) {
    throw new Error("Money total is outside the safe integer range.");
  }
  return { minor, currency: a.currency };
}

export function sumMoney(amounts: readonly Money[], currency: string): Money {
  return amounts.reduce(addMoney, money(0, currency));
}

/**
 * How many decimal places this currency has.
 *
 * Asked of Intl rather than kept in a table, so JPY is 0 and KWD is 3 without this file
 * needing to know that. Two is the fallback for a code the runtime does not recognise —
 * the commonest case, and isCurrency() has already rejected anything that is not a real
 * code by the time this is called.
 */
const exponents = new Map<string, number>();

export function currencyExponent(currency: string): number {
  const code = currency.toUpperCase();
  const cached = exponents.get(code);
  if (cached !== undefined) return cached;

  let exponent = 2;
  try {
    exponent = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
    }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    exponent = 2;
  }

  exponents.set(code, exponent);
  return exponent;
}

/** Minor units per major unit: 100 for USD, 1 for JPY, 1000 for KWD. */
export function minorUnitsPerMajor(currency: string): bigint {
  return 10n ** BigInt(currencyExponent(currency));
}

/**
 * Converts an exact decimal amount into this currency's minor units.
 *
 * Half-even by default. Rounding half-up is biased — a million small roundings all drift
 * the same way — while half-even sends exact halves alternately up and down so the bias
 * cancels. This is the only place a price-shaped value becomes money, so it is the only
 * place that rounding decision is made.
 */
export function decimalToMinor(
  value: Decimal,
  currency: string,
  mode: RoundingMode = "half-even",
): number {
  const rounded = roundDecimal(value, currencyExponent(currency), mode);

  /*
   * Minor units are stored as a Firestore integer, so they must survive the trip
   * through a JavaScript number. The ceiling is around 90 trillion dollars in cents —
   * unreachable in practice, and silently truncating past it would be far worse than
   * refusing, because the resulting figure would look ordinary.
   */
  if (
    rounded.units > BigInt(Number.MAX_SAFE_INTEGER) ||
    rounded.units < -BigInt(Number.MAX_SAFE_INTEGER)
  ) {
    throw new Error("Amount is too large to store exactly as minor units.");
  }

  return Number(rounded.units);
}

export function minorToDecimal(minor: number, currency: string): Decimal {
  if (!Number.isSafeInteger(minor)) {
    throw new Error("Money must be a safely representable integer number of minor units.");
  }
  return { units: BigInt(minor), scale: currencyExponent(currency) };
}

/** The amount as a canonical decimal string — "12.50" for USD, "1250" for JPY. */
export function minorToString(minor: number, currency: string): string {
  return decimalToString(minorToDecimal(minor, currency));
}

/** A canonical amount string for nominal account capital and editable fields. */
export function capitalToString(minor: number, currency: string): string {
  return decimalToString(normalizeDecimal(minorToDecimal(minor, currency)));
}

/**
 * Parses user input into minor units for a given currency.
 *
 * Currency-aware in both directions: "1250" in JPY is 1250 minor units, the same text in
 * USD is 125000. Input with more decimal places than the currency has is refused rather
 * than silently rounded — a trader typing $10.005 has made a mistake worth telling them
 * about.
 */
export function parseAmountToMinor(
  input: string,
  currency: string,
): number | null {
  const value = parseUserDecimal(input);
  if (value === null) return null;

  const exponent = currencyExponent(currency);
  if (value.scale > exponent) return null;

  return decimalToMinor(value, currency);
}

/**
 * Formats an amount for display.
 *
 * The decimal string is handed to Intl rather than a divided number. Dividing minor
 * units by a power of ten is floating point, and past about nine quadrillion minor units
 * it starts rounding — the one place left in this module where a float could have
 * touched a figure a trader reads. Intl.NumberFormat accepts an exact decimal string,
 * so it does not have to.
 */
/**
 * What happens to an amount a trader has already typed when they change the currency.
 *
 * The amount is never reinterpreted. "25000.50" means twenty-five thousand and fifty
 * cents whichever currency is selected, so switching to JPY — which has no minor unit —
 * cannot quietly make it 25000 or 25001. Those are different amounts of money, and the
 * trader would have no way to know it happened.
 *
 * Two honest outcomes:
 *
 *   rescaled        the value survives exactly, so the text is rewritten in the new
 *                   currency's terms: "25000.00" in USD becomes "25000" in JPY, and
 *                   "1.250" in KWD becomes "1.25" in USD. Same money, no trailing
 *                   zeros pretending to be precision the currency does not have.
 *
 *   needs-attention the value cannot be represented: "25000.50" has a cent, JPY has no
 *                   cents. The typed text is left exactly as it is and the caller shows
 *                   a validation state. Nothing is rounded away behind the trader.
 *
 * Unparseable or empty input is left alone — ordinary validation handles that on submit.
 */
export type AmountRetarget =
  | { kind: "unchanged" }
  | { kind: "rescaled"; text: string }
  | { kind: "needs-attention"; exponent: number };

export function retargetAmountText(
  text: string,
  toCurrency: string,
): AmountRetarget {
  const value = parseUserDecimal(text);
  if (value === null) return { kind: "unchanged" };

  const exponent = currencyExponent(toCurrency);
  const trimmed = normalizeDecimal(value);

  // More significant decimals than the currency can hold: refuse to touch it.
  if (trimmed.scale > exponent) return { kind: "needs-attention", exponent };

  return { kind: "rescaled", text: decimalToString(trimmed) };
}

export function formatMoney(amount: Money, locale = "en-US"): string {
  const formatter = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: amount.currency,
  });

  return formatter.format(minorToString(amount.minor, amount.currency) as never);
}

/**
 * Formats nominal account capital without minor-unit noise.
 *
 * This is intentionally separate from formatMoney: a $25,000 account size is a
 * nominal scale, while $25,000.00 of realised money carries currency precision.
 */
export function formatCapital(amount: Money, locale = "en-US"): string {
  const exponent = currencyExponent(amount.currency);
  const hasMinorFraction =
    BigInt(amount.minor) % minorUnitsPerMajor(amount.currency) !== 0n;
  const formatter = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: amount.currency,
    minimumFractionDigits: hasMinorFraction ? exponent : 0,
    maximumFractionDigits: exponent,
  });

  return formatter.format(minorToString(amount.minor, amount.currency) as never);
}

/** Formats a realized P&L with an explicit sign for positive results. */
export function formatPnl(amount: Money, locale = "en-US"): string {
  const formatter = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: amount.currency,
    signDisplay: "exceptZero",
  });

  return formatter.format(minorToString(amount.minor, amount.currency) as never);
}
