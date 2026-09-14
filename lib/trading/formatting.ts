import {
  decimalToString,
  normalizeDecimal,
  parseDecimal,
  roundDecimal,
} from "./decimal.ts";
import { MARKET_SPECS, type Market } from "./markets.ts";
import type { Instrument } from "./instruments.ts";

/**
 * Presentation rules for price-shaped values.
 *
 * These are minimum display scales, not calculation or validation scales. Values with
 * meaningful digits beyond the minimum keep those digits up to the market's accepted
 * precision, while computed noise is rounded at the display boundary only.
 */
const MIN_PRICE_DISPLAY_SCALE: Record<Market, number> = {
  stocks: 2,
  options: 2,
  futures: 2,
  forex: 5,
  cfds: 2,
  crypto: 8,
};

function futuresTickScale(instrument: Instrument | undefined): number | null {
  if (!instrument || instrument.market !== "futures") return null;
  const tick = parseDecimal(instrument.tickSize);
  return tick === null ? null : normalizeDecimal(tick).scale;
}

/**
 * Formats a stored price for a human-facing surface without changing its stored value.
 *
 * A stock average such as 3.2000000000 becomes 3.20, while a forex quote such as
 * 1.08453125 and a crypto price with small meaningful units retain their precision.
 * Futures also retain the decimal scale implied by their tick size.
 */
export function formatPrice(
  value: string,
  market: Market,
  instrument?: Instrument,
): string {
  const parsed = parseDecimal(value);
  if (parsed === null) return value;

  const spec = MARKET_SPECS[market];
  const tickScale = futuresTickScale(instrument);
  const minimum = Math.max(
    MIN_PRICE_DISPLAY_SCALE[market],
    tickScale ?? 0,
  );
  const normalizedScale = normalizeDecimal(parsed).scale;
  const displayScale = Math.min(
    spec.priceScale,
    Math.max(minimum, normalizedScale),
  );

  return decimalToString(roundDecimal(parsed, displayScale));
}

/** Formats a stored quantity by removing insignificant trailing zeroes only. */
export function formatQuantity(value: string): string {
  const parsed = parseDecimal(value);
  return parsed === null ? value : decimalToString(normalizeDecimal(parsed));
}

const PRICE_FIELDS: Partial<Record<Market, readonly string[]>> = {
  options: ["strike"],
  futures: ["tickSize"],
  forex: ["pipSize"],
};

/** Formats a numeric instrument detail according to what that detail represents. */
export function formatInstrumentDecimal(
  value: string,
  market: Market,
  fieldName: string,
  instrument?: Instrument,
): string {
  if (PRICE_FIELDS[market]?.includes(fieldName)) {
    return formatPrice(value, market, instrument);
  }
  return formatQuantity(value);
}

/**
 * "1 trade · 3 fills" — the two units a trader must never confuse.
 *
 * A fill is one execution. A trade is a position from the moment it opens to the moment
 * it returns to zero, however many fills that took: scaling into a short with two sells
 * and covering it with one buy is three fills and one trade. A second trade begins only
 * when the position has been flat and is opened again.
 *
 * Vertsai keeps them apart in storage, not only in wording — deriveTrade refuses a set
 * of fills that sells through zero and opens the other way, and splitExecutionsOnFlip is
 * what divides them. So a stored trade is always exactly one trade, and this is counting
 * rather than asserting only where more than one is possible.
 */
export function describeTradeVolume(trades: number, fills: number): string {
  return `${countOf(trades, "trade")} · ${countOf(fills, "fill")}`;
}

/** "1 trade", "3 fills". Plain plurals only; every word this is used with takes one. */
function countOf(count: number, noun: string): string {
  return `${count.toLocaleString("en-US")} ${noun}${count === 1 ? "" : "s"}`;
}
