/**
 * Money, as integers.
 *
 * Every amount in Vertsai is stored in minor units — cents for USD — because a journal
 * whose totals do not reconcile is worthless, and binary floating point cannot hold
 * 0.1 exactly. Thousands of fills accumulate that error into something a trader can
 * see. There are no float amounts anywhere in the data model.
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
export function currencyOptions(): { common: string[]; others: string[] } {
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
  if (!Number.isInteger(minor)) {
    throw new Error("Money must be an integer number of minor units.");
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
  return { minor: a.minor + b.minor, currency: a.currency };
}

export function sumMoney(amounts: readonly Money[], currency: string): Money {
  return amounts.reduce(addMoney, money(0, currency));
}

/** Parses user input such as "25,000" or "1234.50" into minor units. */
export function parseAmountToMinor(input: string): number | null {
  const cleaned = input.trim().replace(/[\s,_]/g, "");
  if (cleaned === "") return null;
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) return null;

  const negative = cleaned.startsWith("-");
  const [whole, fraction = ""] = cleaned.replace("-", "").split(".");
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return negative ? -minor : minor;
}

export function formatMoney(amount: Money, locale = "en-US"): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: amount.currency,
  }).format(amount.minor / 100);
}
