import {
  compareDecimal,
  decimalToRational,
  divideDecimal,
  divideRational,
  decimalFromInt,
  fitsPrecision,
  isZeroDecimal,
  parseDecimal,
  type Decimal,
  type Rational,
} from "./decimal.ts";
import { MARKET_SPECS, type Market } from "./markets.ts";
import { isCurrency } from "./money.ts";

/**
 * What was traded, beyond its symbol.
 *
 * A trade's universal fields — direction, quantity, prices, times — are the same
 * everywhere. Everything that is not universal lives here, in a discriminated union,
 * so no market is forced into a stock's shape. An option has a strike and an expiry; a
 * future has a tick size; a forex pair has a base and a quote. None of those belong on
 * a share of NVDA, and inventing nullable columns for them would be how the model rots.
 *
 * Adding a market later is a new member here plus a new entry in MARKET_SPECS. The
 * Trade type does not change, the derivation does not change, and nothing already
 * stored needs migrating.
 */
export interface StocksInstrument {
  market: "stocks";
  /** Currency in which price movement settles. */
  settlementCurrency: string;
}

export interface OptionsInstrument {
  market: "options";
  /** Currency in which the option premium and P&L settle. */
  settlementCurrency: string;
  underlying: string;
  right: "call" | "put";
  /** Canonical decimal string. */
  strike: string;
  /** ISO date, YYYY-MM-DD. */
  expiry: string;
  /** Shares per contract — 100 on US equity options, but not universally. */
  multiplier: string;
}

export interface FuturesInstrument {
  market: "futures";
  /** Currency in which tickValue and P&L settle. */
  settlementCurrency: string;
  /** The contract root: ES, NQ, CL. */
  root: string;
  /** Delivery month, YYYY-MM. */
  contractMonth: string;
  /** The smallest price increment, e.g. 0.25 on ES. */
  tickSize: string;
  /** What one tick is worth in settlementCurrency, e.g. 12.50 USD on ES. */
  tickValue: string;
}

export interface ForexInstrument {
  market: "forex";
  base: string;
  quote: string;
  /** Units of base currency in one lot — 100000 for a standard lot. */
  lotSize: string;
  /** The size of one pip, e.g. 0.0001 on most pairs and 0.01 on JPY crosses. */
  pipSize: string;
}

export interface CfdInstrument {
  market: "cfds";
  /** Currency in which contractSize and P&L settle. */
  settlementCurrency: string;
  /** What the contract is written on: an index, a share, a commodity. */
  underlyingKind: string;
  underlyingSymbol: string;
  /** Value of a one-point move per unit. */
  contractSize: string;
}

export type CryptoInstrument = {
  market: "crypto";
  base: string;
  quote: string;
} & (
  | { settlement: "spot" }
  | { settlement: "perp"; pnlModel: "linear" }
);

export type Instrument =
  | StocksInstrument
  | OptionsInstrument
  | FuturesInstrument
  | ForexInstrument
  | CfdInstrument
  | CryptoInstrument;

export const OPTION_RIGHTS = ["call", "put"] as const;
export const CRYPTO_SETTLEMENTS = ["spot", "perp"] as const;

/* ────────────────────────────────────────────────── contract multiplier ───── */

/**
 * What a one-point price move is worth, per unit of quantity, in the account currency.
 *
 * This is the single number that lets one P&L reducer serve six markets. Every market
 * expresses contract size differently — options in shares per contract, futures in a
 * tick value over a tick size, forex in units per lot — and all of them reduce to "how
 * much money does 1.0 of price movement make me, per unit I hold".
 *
 *   stocks   1            one dollar of move on one share is one dollar
 *   options  multiplier   100 on a US equity option
 *   futures  tickValue / tickSize   ES: 12.50 / 0.25 = 50 per point
 *   forex    lotSize      one standard lot moves 100,000 units of base
 *   cfds     contractSize
 *   crypto   1
 *
 * This decimal projection is for display. Financial calculations use the exact
 * rational multiplier below, including when futures division repeats.
 */
const FUTURES_MULTIPLIER_SCALE = 12;

export function contractMultiplier(instrument: Instrument): Decimal {
  switch (instrument.market) {
    case "stocks":
    case "crypto":
      return decimalFromInt(1);

    case "options":
      return mustParse(instrument.multiplier, "options multiplier");

    case "futures": {
      const tickValue = mustParse(instrument.tickValue, "futures tickValue");
      const tickSize = mustParse(instrument.tickSize, "futures tickSize");
      if (isZeroDecimal(tickSize)) throw new Error("Futures tickSize cannot be zero.");
      return divideDecimal(tickValue, tickSize, FUTURES_MULTIPLIER_SCALE);
    }

    case "forex":
      return mustParse(instrument.lotSize, "forex lotSize");

    case "cfds":
      return mustParse(instrument.contractSize, "cfds contractSize");
  }
}

/**
 * Exact contract multiplier for financial arithmetic.
 *
 * The decimal projection above is useful at a presentation boundary. Futures can
 * produce a repeating ratio, however, so P&L must retain tickValue / tickSize as a
 * rational until the result is rounded to the currency's minor unit.
 */
export function contractMultiplierRational(instrument: Instrument): Rational {
  switch (instrument.market) {
    case "stocks":
    case "crypto":
      return decimalToRational(decimalFromInt(1));

    case "options":
      return decimalToRational(mustParse(instrument.multiplier, "options multiplier"));

    case "futures": {
      const tickValue = mustParse(instrument.tickValue, "futures tickValue");
      const tickSize = mustParse(instrument.tickSize, "futures tickSize");
      if (isZeroDecimal(tickSize)) throw new Error("Futures tickSize cannot be zero.");
      return divideRational(decimalToRational(tickValue), decimalToRational(tickSize));
    }

    case "forex":
      return decimalToRational(mustParse(instrument.lotSize, "forex lotSize"));

    case "cfds":
      return decimalToRational(mustParse(instrument.contractSize, "cfds contractSize"));
  }
}

function mustParse(text: string, field: string): Decimal {
  const value = parseDecimal(text);
  if (value === null) throw new Error(`${field} is not a valid decimal: ${text}`);
  return value;
}

/* ───────────────────────────────────────────────────────── validation ───── */

export type InstrumentIssue = { field: string; message: string };

const SYMBOLISH = /^[A-Za-z0-9._/-]{1,32}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_MONTH = /^\d{4}-\d{2}$/;

function isCalendarDate(text: unknown): text is string {
  if (typeof text !== "string" || !ISO_DATE.test(text)) return false;
  const [year, month, day] = text.split("-").map(Number);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= days[month - 1];
}

function isCalendarMonth(text: unknown): text is string {
  if (typeof text !== "string" || !ISO_MONTH.test(text)) return false;
  const [year, month] = text.split("-").map(Number);
  return year >= 1 && month >= 1 && month <= 12;
}

/**
 * Validates an instrument's own fields.
 *
 * Deliberately strict about shape and permissive about values: we check that an expiry
 * is a date and a tick size is a positive number, not that ES expires in March. Vertsai
 * does not hold a contract database and should not pretend to — a trader entering an
 * unusual instrument must not be blocked by our ignorance of it.
 */
export function validateInstrument(instrument: Instrument): InstrumentIssue[] {
  const issues: InstrumentIssue[] = [];

  const settlementCurrency = (value: unknown) => {
    if (!isCurrency(value) || value !== value.toUpperCase()) {
      issues.push({
        field: "settlementCurrency",
        message: "Settlement currency must be an uppercase ISO currency code.",
      });
    }
  };

  const positive = (text: unknown, field: string) => {
    if (typeof text !== "string") {
      issues.push({ field, message: `${field} must be a decimal number.` });
      return;
    }
    const value = parseDecimal(text);
    if (value === null) {
      issues.push({ field, message: `${field} must be a decimal number.` });
      return;
    }
    if (compareDecimal(value, decimalFromInt(0)) <= 0) {
      issues.push({ field, message: `${field} must be greater than zero.` });
    }
  };

  const symbol = (text: unknown, field: string) => {
    if (typeof text !== "string" || !SYMBOLISH.test(text)) {
      issues.push({ field, message: `${field} is not a valid symbol.` });
    }
  };

  switch (instrument.market) {
    case "stocks":
      settlementCurrency(instrument.settlementCurrency);
      break;
    case "crypto":
      break;
    case "options":
      settlementCurrency(instrument.settlementCurrency);
      symbol(instrument.underlying, "underlying");
      positive(instrument.strike, "strike");
      positive(instrument.multiplier, "multiplier");
      if (instrument.right !== "call" && instrument.right !== "put") {
        issues.push({ field: "right", message: "Option right must be call or put." });
      }
      if (!isCalendarDate(instrument.expiry)) {
        issues.push({ field: "expiry", message: "Expiry must be a real date, YYYY-MM-DD." });
      }
      break;
    case "futures":
      settlementCurrency(instrument.settlementCurrency);
      symbol(instrument.root, "root");
      positive(instrument.tickSize, "tickSize");
      positive(instrument.tickValue, "tickValue");
      if (!isCalendarMonth(instrument.contractMonth)) {
        issues.push({
          field: "contractMonth",
          message: "Contract month must be YYYY-MM.",
        });
      }
      break;
    case "forex":
      positive(instrument.lotSize, "lotSize");
      positive(instrument.pipSize, "pipSize");
      for (const [code, field] of [
        [instrument.base, "base"],
        [instrument.quote, "quote"],
      ] as const) {
        if (!isCurrency(code) || code !== code.toUpperCase()) {
          issues.push({ field, message: `${field} must be an uppercase ISO currency code.` });
        }
      }
      if (instrument.base === instrument.quote) {
        issues.push({ field: "quote", message: "Forex base and quote currencies must differ." });
      }
      break;
    case "cfds":
      settlementCurrency(instrument.settlementCurrency);
      if (typeof instrument.underlyingKind !== "string" || instrument.underlyingKind.trim() === "") {
        issues.push({ field: "underlyingKind", message: "Underlying kind is required." });
      }
      symbol(instrument.underlyingSymbol, "underlyingSymbol");
      positive(instrument.contractSize, "contractSize");
      break;
  }

  if (instrument.market === "crypto") {
    for (const [code, field] of [
      [instrument.base, "base"],
      [instrument.quote, "quote"],
    ] as const) {
      if (!SYMBOLISH.test(code)) {
        issues.push({ field, message: `${field} is not a valid asset.` });
      }
    }
    if (instrument.base === instrument.quote) {
      issues.push({ field: "quote", message: "Crypto base and quote assets must differ." });
    }
    if (instrument.settlement !== "spot" && instrument.settlement !== "perp") {
      issues.push({ field: "settlement", message: "Crypto settlement must be spot or perp." });
    }
    if (instrument.settlement === "perp" && instrument.pnlModel !== "linear") {
      issues.push({ field: "pnlModel", message: "Only explicitly linear, quote-settled perpetuals are supported." });
    }
  }

  return issues;
}

/**
 * Currency produced by the current P&L formula.
 *
 * Forex and the current linear crypto model use quote-per-base prices, so price movement
 * times quantity settles in the quote currency. Other instruments carry their explicit
 * settlement currency alongside the monetary multiplier. A later conversion layer can
 * consume this function without changing historical trades.
 */
export function pnlCurrencyForInstrument(
  instrument: Instrument,
): string {
  switch (instrument.market) {
    case "forex":
    case "crypto":
      return instrument.quote;
    case "stocks":
    case "options":
    case "futures":
    case "cfds":
      return instrument.settlementCurrency;
  }
}

/** A price is valid for its market when it parses and fits that market's precision. */
export function validatePrice(text: string, market: Market): Decimal | null {
  const value = parseDecimal(text);
  if (value === null) return null;
  if (compareDecimal(value, decimalFromInt(0)) < 0) return null;
  return fitsPrecision(value, MARKET_SPECS[market].priceScale) ? value : null;
}

/** A quantity is valid when it parses, is strictly positive, and fits the precision. */
export function validateQuantity(text: string, market: Market): Decimal | null {
  const value = parseDecimal(text);
  if (value === null) return null;
  if (compareDecimal(value, decimalFromInt(0)) <= 0) return null;
  return fitsPrecision(value, MARKET_SPECS[market].quantityScale) ? value : null;
}

/** Instruments are stored as plain data; this checks one read back from Firestore. */
export function isInstrument(value: unknown): value is Instrument {
  if (typeof value !== "object" || value === null) return false;
  const market = (value as { market?: unknown }).market;
  return (
    typeof market === "string" &&
    (["stocks", "options", "futures", "forex", "cfds", "crypto"] as string[]).includes(
      market,
    )
  );
}
