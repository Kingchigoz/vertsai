import {
  MAX_SCALE,
  ZERO,
  addDecimal,
  addRational,
  compareDecimal,
  decimalFromInt,
  decimalToRational,
  decimalToString,
  divideDecimal,
  divideRational,
  isZeroDecimal,
  multiplyDecimal,
  multiplyRational,
  rational,
  rationalToDecimal,
  subtractDecimal,
  subtractRational,
  type Decimal,
  type Rational,
} from "./decimal.ts";
import {
  parseExecutions,
  parseFinancialExecutions,
  type FinancialExecution,
  type ParsedFinancialExecution,
  type Execution,
  type ExecutionIssue,
} from "./executions.ts";
import {
  contractMultiplierRational,
  pnlCurrencyForInstrument,
  validateInstrument,
  type Instrument,
} from "./instruments.ts";
import { MARKET_SPECS, type Market } from "./markets.ts";
import { currencyExponent, decimalToMinor, isCurrency } from "./money.ts";

/**
 * Everything a Trade knows is derived from its fills. Nothing is asserted.
 *
 * A stored document cannot claim to be closed, or to have made $400, or to hold 200
 * shares. Those are answers, and the fills are the question — so they are computed here,
 * once, by one reducer that both long and short trades go through. Direction is a sign,
 * not a special case, which is why short selling needs no separate path.
 *
 * Everything is exact. Prices and quantities are BigInt-backed decimals, weighted cost
 * and realised P&L use reduced BigInt ratios when division does not terminate, and the
 * result becomes money exactly once at the end. No value passes through a JavaScript
 * number on the way.
 */
export type Direction = "long" | "short";
export type TradeStatus = "open" | "closed";
/** Add another member only when its arithmetic is actually implemented. */
export type PnlMethod = "weighted-average";

/** How much precision a weighted average keeps beyond the market's own price scale. */
const AVERAGE_EXTRA_SCALE = 6;

export interface CloseEvent {
  /** Index into the ordered executions. */
  index: number;
  quantity: string;
  price: string;
  /** Decimal projection for diagnostics; the exact ratio remains in the accumulator. */
  realized: string;
}

export interface DerivedTrade {
  direction: Direction;
  status: TradeStatus;
  /** Total size opened across every entry fill. */
  quantity: string;
  /** Still open. Zero when the trade is closed. */
  remainingQuantity: string;
  avgEntry: string;
  /** Weighted average of the closing fills. Null while nothing has been closed. */
  avgExit: string | null;
  openedAt: string;
  /** The instant the position last reached zero. Null while open. */
  closedAt: string | null;
  grossPnlMinor: number;
  commissionMinor: number;
  closes: CloseEvent[];
  pnlMethod: PnlMethod;
}

export type DerivationFailure =
  | { reason: "no-executions" }
  | { reason: "unsupported-pnl-method" }
  | { reason: "invalid-currency" }
  | { reason: "pnl-currency-mismatch"; calculated: string; account: string }
  | { reason: "invalid-instrument"; issues: { field: string; message: string }[] }
  | { reason: "unsafe-money" }
  | { reason: "invalid-executions"; issues: ExecutionIssue[] }
  | {
      /**
       * The fills cross through zero and out the other side. That is two trades, not
       * one with a mixed direction — an average entry across both would be meaningless.
       * Reported rather than silently handled so the caller decides: refuse the input,
       * or split it with splitExecutionsOnFlip().
       */
      reason: "position-flip";
      atIndex: number;
      closedQuantity: string;
      overflowQuantity: string;
    };

export type DerivationResult =
  | { ok: true; trade: DerivedTrade }
  | ({ ok: false } & DerivationFailure);

export interface DerivationContext {
  market: Market;
  instrument: Instrument;
  currency: string;
  pnlMethod?: PnlMethod;
}

/** Which way a fill pushes a position. Buying opens a long, selling opens a short. */
function directionOf(side: "buy" | "sell"): Direction {
  return side === "buy" ? "long" : "short";
}

/**
 * P&L per unit of price movement, before the contract multiplier.
 *
 * The only place direction appears in the arithmetic, and it is a subtraction order:
 * a long makes money when the exit is higher, a short when it is lower. Everything
 * else in this file treats the two identically.
 */
function pnlPerUnit(direction: Direction, entry: Rational, exit: Decimal): Rational {
  const exitValue = decimalToRational(exit);
  return direction === "long"
    ? subtractRational(exitValue, entry)
    : subtractRational(entry, exitValue);
}

/**
 * Derives a single trade from its fills.
 *
 * Refuses a position flip rather than absorbing it — see DerivationFailure. Refuses
 * nothing else: closing exactly to zero, closing partially, scaling in after a partial
 * close and leaving a remainder open are all ordinary and all handled by the same loop.
 */
export function deriveTrade(
  executions: readonly Execution[],
  context: DerivationContext,
): DerivationResult {
  const result = deriveFinancialTrade(executions, context, false);
  return result as DerivationResult;
}

export type FinancialDerivationResult = { ok: true; trade: Omit<DerivedTrade,"commissionMinor"> & {commissionMinor:number|null} } | ({ok:false} & DerivationFailure);
/** Shares price/quantity arithmetic, while absence never enters the numeric fee constructor. */
export function deriveFinancialTrade(executions: readonly FinancialExecution[], context: DerivationContext, nullableFees = true): FinancialDerivationResult {
  if (context.pnlMethod !== undefined && context.pnlMethod !== "weighted-average") {
    return { ok: false, reason: "unsupported-pnl-method" };
  }
  if (!isCurrency(context.currency) || context.currency !== context.currency.toUpperCase()) {
    return { ok: false, reason: "invalid-currency" };
  }

  const instrumentIssues = validateInstrument(context.instrument);
  if (context.instrument.market !== context.market) {
    instrumentIssues.push({
      field: "market",
      message: "Instrument market must match the derivation market.",
    });
  }
  if (instrumentIssues.length > 0) {
    return { ok: false, reason: "invalid-instrument", issues: instrumentIssues };
  }
  const calculatedCurrency = pnlCurrencyForInstrument(context.instrument);
  if (calculatedCurrency !== context.currency) {
    return {
      ok: false,
      reason: "pnl-currency-mismatch",
      calculated: calculatedCurrency,
      account: context.currency,
    };
  }

  if (executions.length === 0) return { ok: false, reason: "no-executions" };

  const parsed = nullableFees ? parseFinancialExecutions(executions, context.market) : parseExecutions(executions as readonly Execution[], context.market);
  if (!parsed.ok) return { ok: false, reason: "invalid-executions", issues: parsed.issues };

  const ordered = parsed.executions;
  const multiplier = contractMultiplierRational(context.instrument);
  const averageScale = MARKET_SPECS[context.market].priceScale + AVERAGE_EXTRA_SCALE;

  let direction: Direction | null = null;
  let openQuantity: Decimal = ZERO;
  let avgEntry: Rational = rational(0n);
  let avgEntryDisplayScale = 0;
  let totalOpened: Decimal = ZERO;
  let closedQuantity: Decimal = ZERO;
  let exitNotional: Decimal = ZERO;
  let realized: Rational = rational(0n);
  let commissionMinor: number | null = 0;

  const closes: CloseEvent[] = [];
  let openedAt = ordered[0].at;
  let closedAt: string | null = null;

  for (let index = 0; index < ordered.length; index += 1) {
    const fill: ParsedFinancialExecution = ordered[index];
    const fillDirection = directionOf(fill.side);
    commissionMinor = commissionMinor === null || fill.feeMinor === null ? null : commissionMinor + fill.feeMinor;
    if (commissionMinor !== null && !Number.isSafeInteger(commissionMinor)) {
      return { ok: false, reason: "unsafe-money" };
    }

    // ── flat: this fill opens the position ──
    if (isZeroDecimal(openQuantity)) {
      // Re-opening after a full close would be a second trade, not a continuation.
      if (direction !== null) {
        return {
          ok: false,
          reason: "position-flip",
          atIndex: index,
          closedQuantity: "0",
          overflowQuantity: decimalToString(fill.quantityValue),
        };
      }

      direction = fillDirection;
      openQuantity = fill.quantityValue;
      avgEntry = decimalToRational(fill.priceValue);
      avgEntryDisplayScale = fill.priceValue.scale;
      totalOpened = fill.quantityValue;
      openedAt = fill.at;
      continue;
    }

    // ── same side: scaling in ──
    if (fillDirection === direction) {
      const combined = addDecimal(openQuantity, fill.quantityValue);
      const notional = addRational(
        multiplyRational(avgEntry, decimalToRational(openQuantity)),
        decimalToRational(multiplyDecimal(fill.priceValue, fill.quantityValue)),
      );
      avgEntry = divideRational(notional, decimalToRational(combined));
      avgEntryDisplayScale = averageScale;
      openQuantity = combined;
      totalOpened = addDecimal(totalOpened, fill.quantityValue);
      continue;
    }

    // ── opposite side: closing, and possibly flipping ──
    const overflow = subtractDecimal(fill.quantityValue, openQuantity);
    if (compareDecimal(overflow, ZERO) > 0) {
      return {
        ok: false,
        reason: "position-flip",
        atIndex: index,
        closedQuantity: decimalToString(openQuantity),
        overflowQuantity: decimalToString(overflow),
      };
    }

    const closeQuantity = fill.quantityValue;
    const perUnit = pnlPerUnit(direction as Direction, avgEntry, fill.priceValue);
    const gain = multiplyRational(
      multiplyRational(perUnit, decimalToRational(closeQuantity)),
      multiplier,
    );

    realized = addRational(realized, gain);
    closedQuantity = addDecimal(closedQuantity, closeQuantity);
    exitNotional = addDecimal(
      exitNotional,
      multiplyDecimal(fill.priceValue, closeQuantity),
    );
    openQuantity = subtractDecimal(openQuantity, closeQuantity);

    closes.push({
      index,
      quantity: decimalToString(closeQuantity),
      price: decimalToString(fill.priceValue),
      // A readable decimal projection. The exact rational is retained for the total.
      realized: decimalToString(rationalToDecimal(gain, Math.min(averageScale, MAX_SCALE))),
    });

    closedAt = isZeroDecimal(openQuantity) ? fill.at : null;
  }

  const status: TradeStatus = isZeroDecimal(openQuantity) ? "closed" : "open";

  let grossPnlMinor: number;
  try {
    const moneyValue = rationalToDecimal(realized, currencyExponent(context.currency));
    grossPnlMinor = decimalToMinor(moneyValue, context.currency);
  } catch {
    return { ok: false, reason: "unsafe-money" };
  }

  return {
    ok: true,
    trade: {
      direction: direction as Direction,
      status,
      quantity: decimalToString(totalOpened),
      remainingQuantity: decimalToString(openQuantity),
      avgEntry: decimalToString(rationalToDecimal(avgEntry, avgEntryDisplayScale)),
      avgExit: isZeroDecimal(closedQuantity)
        ? null
        : decimalToString(divideDecimal(exitNotional, closedQuantity, averageScale)),
      openedAt,
      closedAt: status === "closed" ? closedAt : null,
      // Money is made exactly once, from the exact running total, half-even.
      grossPnlMinor,
      commissionMinor,
      closes,
      pnlMethod: "weighted-average",
    },
  };
}

/* ─────────────────────────────────────────────────────────────── flips ───── */

/**
 * Splits fills wherever the position crosses through zero.
 *
 * Short 500 then buy 700 is a short trade that closed and a long trade that opened, and
 * they have different average entries, different P&L and different stories. Forcing
 * them into one document would make every derived figure on it meaningless.
 *
 * This is Vertsai's allocation convention, not broker-authoritative allocation.
 * The crossing fill is divided in two. Its fee is apportioned by quantity, with any
 * rounding residue staying on the closing side so the pair still sums to exactly what
 * the broker charged — inventing a split is better than losing a cent, but neither is
 * better than keeping the total honest.
 */
export function splitExecutionsOnFlip(
  executions: readonly Execution[],
  market: Market,
): { ok: true; groups: Execution[][] } | { ok: false; issues: ExecutionIssue[] } {
  const result = splitFinancialExecutionsOnFlip(executions, market, false);
  return result as {ok:true;groups:Execution[][]}|{ok:false;issues:ExecutionIssue[]};
}
export function splitFinancialExecutionsOnFlip(executions: readonly FinancialExecution[], market: Market, nullableFees = true): {ok:true;groups:FinancialExecution[][]}|{ok:false;issues:ExecutionIssue[]} {
  const parsed = nullableFees ? parseFinancialExecutions(executions, market) : parseExecutions(executions as readonly Execution[], market);
  if (!parsed.ok) return { ok: false, issues: parsed.issues };

  const groups: FinancialExecution[][] = [];
  let current: FinancialExecution[] = [];

  let direction: Direction | null = null;
  let openQuantity: Decimal = ZERO;

  const push = (execution: FinancialExecution) => current.push(execution);
  const cut = () => {
    if (current.length > 0) groups.push(current);
    current = [];
    direction = null;
    openQuantity = ZERO;
  };

  for (const fill of parsed.executions) {
    const plain: FinancialExecution = {
      sequence: fill.sequence,
      side: fill.side,
      quantity: fill.quantity,
      price: fill.price,
      at: fill.at,
      feeMinor: fill.feeMinor,
      externalId: fill.externalId,
      fingerprint: fill.fingerprint,
    };

    if (isZeroDecimal(openQuantity)) {
      if (direction !== null) cut();
      direction = directionOf(fill.side);
      openQuantity = fill.quantityValue;
      push(plain);
      continue;
    }

    if (directionOf(fill.side) === direction) {
      openQuantity = addDecimal(openQuantity, fill.quantityValue);
      push(plain);
      continue;
    }

    const overflow = subtractDecimal(fill.quantityValue, openQuantity);

    if (compareDecimal(overflow, ZERO) <= 0) {
      openQuantity = subtractDecimal(openQuantity, fill.quantityValue);
      push(plain);
      if (isZeroDecimal(openQuantity)) {
        // A clean close. The next fill, if any, starts a new trade.
        groups.push(current);
        current = [];
        direction = null;
      }
      continue;
    }

    // The fill closes the position and opens the opposite one.
    const closingQuantity = openQuantity;
    const [closingFee, openingFee] = fill.feeMinor === null ? [null, null] : apportionFee(
      fill.feeMinor,
      closingQuantity,
      overflow,
    );

    push({ ...plain, quantity: decimalToString(closingQuantity), feeMinor: closingFee });
    groups.push(current);

    current = [
      { ...plain, quantity: decimalToString(overflow), feeMinor: openingFee },
    ];
    direction = directionOf(fill.side);
    openQuantity = overflow;
  }

  if (current.length > 0) groups.push(current);
  return { ok: true, groups };
}

/** Splits a fee by quantity, keeping the total exact. */
export function apportionFee(
  feeMinor: number,
  first: Decimal,
  second: Decimal,
): [number, number] {
  if (!Number.isSafeInteger(feeMinor)) {
    throw new Error("Fee must be a safely representable whole number of minor units.");
  }
  if (feeMinor === 0) return [0, 0];

  const total = addDecimal(first, second);
  if (isZeroDecimal(total)) return [feeMinor, 0];

  const share = divideDecimal(
    multiplyDecimal(decimalFromInt(feeMinor), second),
    total,
    0,
  );
  const secondFee = Number(share.units);
  const firstFee = feeMinor - secondFee;
  if (!Number.isSafeInteger(firstFee) || !Number.isSafeInteger(secondFee)) {
    throw new Error("Allocated fee is outside the safe integer range.");
  }
  return [firstFee, secondFee];
}
