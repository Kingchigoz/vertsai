import { parseDecimal, type Decimal } from "./decimal.ts";
import { validatePrice, validateQuantity } from "./instruments.ts";
import type { Market } from "./markets.ts";

/**
 * One fill.
 *
 * An execution is a fact about something that happened at an instant: this many, at
 * this price, this way round. It carries no opinion about which trade it belongs to or
 * what it means — that is derived. Keeping it dumb is what lets the same record serve
 * manual entry and a broker import without either one bending the other.
 *
 * Prices and quantities are canonical decimal strings, never numbers. They are parsed
 * into BigInt-backed decimals for arithmetic and stored back as strings, so nothing
 * passes through binary floating point on the way in or out.
 */
export type ExecutionSide = "buy" | "sell";

export interface Execution {
  /** Unique non-negative safe integer within a trade. Breaks ties in millisecond
   * timestamps. Manual entry assigns increasing values; import may use broker/file
   * order. Gaps are allowed. Changing sequence is an intentional financial edit. */
  sequence: number;
  side: ExecutionSide;
  /** Canonical decimal string, always positive. Direction lives in `side`. */
  quantity: string;
  price: string;
  /** The exact instant, ISO 8601 with an offset. Never a local wall-clock time. */
  at: string;
  /** Fees for this fill, in the account currency's minor units. */
  feeMinor: number;
  /** The broker's own id for this fill, when it came from an import. */
  externalId: string | null;
  /** Stable hash used to recognise the same fill arriving twice. */
  fingerprint: string | null;
}

export type FinancialExecution = Omit<Execution, "feeMinor"> & { feeMinor: number | null };
export interface ParsedFinancialExecution extends FinancialExecution {
  quantityValue: Decimal; priceValue: Decimal; atMs: number;
}

export interface ParsedExecution extends Execution {
  quantityValue: Decimal;
  priceValue: Decimal;
  atMs: number;
}

export type ExecutionIssue = {
  index: number;
  field: "quantity" | "price" | "at" | "feeMinor" | "side" | "sequence";
  message: string;
};

const EXACT_INSTANT =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|([+-])(\d{2}):(\d{2}))$/;

/** Real ISO instant, explicit offset, and at most the supported millisecond precision. */
export function isExactInstant(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = EXACT_INSTANT.exec(value);
  if (!match) return false;

  const [, yearText, monthText, dayText, hourText, minuteText, secondText, , offsetHourText, offsetMinuteText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const offsetHour = offsetHourText === undefined ? 0 : Number(offsetHourText);
  const offsetMinute = offsetMinuteText === undefined ? 0 : Number(offsetMinuteText);

  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day > days[month - 1]) return false;
  if (hour > 23 || minute > 59 || second > 59) return false;
  if (offsetHour > 14 || offsetMinute > 59 || (offsetHour === 14 && offsetMinute !== 0)) {
    return false;
  }

  return !Number.isNaN(Date.parse(value));
}

/** Chronological order, then explicit sequence; never side, id, or array position. */
export function compareExecutions(a: ParsedFinancialExecution, b: ParsedFinancialExecution): number {
  return a.atMs !== b.atMs ? a.atMs - b.atMs : a.sequence - b.sequence;
}

/**
 * Parses and orders a set of fills, rejecting anything malformed.
 *
 * Every value is checked against the market's own precision: a crypto quantity may
 * carry eighteen decimals, a futures quantity none at all. Returning all the issues
 * rather than the first means a trader fixing an import sees the whole picture.
 */
export function parseExecutions(
  executions: readonly Execution[],
  market: Market,
): { ok: true; executions: ParsedExecution[] } | { ok: false; issues: ExecutionIssue[] } {
  const result = parseExecutionFacts(executions, market, false);
  return result as { ok: true; executions: ParsedExecution[] } | { ok: false; issues: ExecutionIssue[] };
}

export function parseFinancialExecutions(executions: readonly FinancialExecution[], market: Market): { ok: true; executions: ParsedFinancialExecution[] } | { ok: false; issues: ExecutionIssue[] } {
  return parseExecutionFacts(executions, market, true);
}
function parseExecutionFacts(executions: readonly FinancialExecution[], market: Market, nullableFees: boolean): { ok: true; executions: ParsedFinancialExecution[] } | { ok: false; issues: ExecutionIssue[] } {
  const issues: ExecutionIssue[] = [];
  const parsed: ParsedFinancialExecution[] = [];
  const sequences = new Set<number>();

  executions.forEach((execution, index) => {
    if (!Number.isSafeInteger(execution.sequence) || execution.sequence < 0 || sequences.has(execution.sequence)) {
      issues.push({ index, field: "sequence", message: "Sequence must be a unique non-negative safe integer within the trade." });
    }
    sequences.add(execution.sequence);
    if (execution.side !== "buy" && execution.side !== "sell") {
      issues.push({ index, field: "side", message: "Side must be buy or sell." });
      return;
    }

    const quantityValue = validateQuantity(execution.quantity, market);
    if (quantityValue === null) {
      issues.push({
        index,
        field: "quantity",
        message: "Quantity must be positive and within this market's precision.",
      });
    }

    const priceValue = validatePrice(execution.price, market);
    if (priceValue === null) {
      issues.push({
        index,
        field: "price",
        message: "Price must be a non-negative decimal within this market's precision.",
      });
    }

    const atMs = isExactInstant(execution.at) ? Date.parse(execution.at) : Number.NaN;
    if (Number.isNaN(atMs)) {
      issues.push({
        index,
        field: "at",
        message: "Timestamp must be a real ISO 8601 instant with Z or an explicit offset.",
      });
    }

    if (!(nullableFees && execution.feeMinor === null) && !Number.isSafeInteger(execution.feeMinor)) {
      issues.push({
        index,
        field: "feeMinor",
        message: "Fees must be a safely representable whole number of minor units.",
      });
    }

    if (quantityValue && priceValue && !Number.isNaN(atMs)) {
      parsed.push({ ...execution, quantityValue, priceValue, atMs });
    }
  });

  if (issues.length > 0) return { ok: false, issues };

  parsed.sort(compareExecutions);

  return { ok: true, executions: parsed };
}

/**
 * A stable identity for a fill, used to recognise the same one arriving twice.
 *
 * Built from what a broker cannot change between exports. The external id is included
 * when present and the rest stands in when it is not, so a CSV without order ids can
 * still be de-duplicated on its content.
 *
 * Deliberately not a cryptographic hash: this identifies a row, it does not protect
 * one. The import phase hashes this string; here it only has to be canonical.
 */
export function executionFingerprint(
  accountId: string,
  symbol: string,
  execution: FinancialExecution,
): string {
  return [
    accountId,
    symbol.toUpperCase(),
    new Date(execution.at).toISOString(),
    execution.side,
    normaliseNumeric(execution.quantity),
    normaliseNumeric(execution.price),
    execution.externalId ?? "",
  ].join("|");
}

/**
 * Fingerprints for a whole set of fills, with repeats told apart.
 *
 * ─── Why one at a time was not enough ──────────────────────────────────────────────
 *
 * A source with no execution ids leaves the content as the only identity, and content
 * can legitimately repeat: one order filled as two lots of two hundred and fifty at the
 * same price in the same second is two fills that are identical in every field a file
 * publishes. Fingerprinted alone they collide, and a duplicate check would quietly drop
 * the second — a real fill disappearing with nothing on screen looking wrong.
 *
 * So identical content within a set is numbered. The first occurrence keeps exactly the
 * fingerprint it always had, which is what lets this land without reinterpreting a
 * single fill already stored.
 */
export function executionFingerprints(
  accountId: string,
  symbol: string,
  executions: readonly FinancialExecution[],
): string[] {
  const seen = new Map<string, number>();
  return executions.map((execution) => {
    const base = executionFingerprint(accountId, symbol, execution);
    const occurrence = seen.get(base) ?? 0;
    seen.set(base, occurrence + 1);
    return occurrence === 0 ? base : `${base}|#${occurrence}`;
  });
}

/** Canonical facts that determine execution identity. Metadata and money are absent. */
export function executionIdentityBasis(value: {
  accountId: string;
  market: string;
  symbol: string;
  executions: readonly FinancialExecution[];
}): string {
  return JSON.stringify([
    value.accountId,
    value.market,
    value.symbol.toUpperCase(),
    value.executions.map((execution) => ({
      sequence: execution.sequence,
      at: new Date(execution.at).toISOString(),
      side: execution.side,
      quantity: normaliseNumeric(execution.quantity),
      price: normaliseNumeric(execution.price),
      externalId: execution.externalId,
    })),
  ]);
}

/** "118.20" and "118.2" are the same fill; the fingerprint must not disagree. */
function normaliseNumeric(text: string): string {
  const value = parseDecimal(text);
  if (value === null) return text;
  let { units, scale } = value;
  while (scale > 0 && units % 10n === 0n) {
    units /= 10n;
    scale -= 1;
  }
  return `${units}e-${scale}`;
}
