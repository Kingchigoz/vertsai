import { MARKET_SPECS, type Market } from "./markets.ts";
import {
  addDecimal,
  compareDecimal,
  isZeroDecimal,
  parseDecimal,
  parseUserDecimal,
  subtractDecimal,
  type Decimal,
} from "./decimal.ts";
import type { ExecutionSide } from "./executions.ts";

/**
 * What to call an execution, and what it did.
 *
 * ─── Three things that are not the same thing ──────────────────────────────────────
 *
 * A trade has a DIRECTION — long or short — which is a property of the whole position.
 * An execution has an ACTION — what the trader told their broker to do. A position has
 * an EFFECT at each execution — whether it came into being, grew, shrank or ended.
 *
 * Only the action is stored, and only half of it: `side`, buy or sell. The other two
 * are derived, and must be, because they are consequences of the ordered fills rather
 * than assertions anybody can make about one of them. Asking a trader to declare that a
 * fill "closed" the position would be asking them to restate arithmetic Vertsai has
 * already done, and to be wrong about it in ways nothing could reconcile.
 *
 * ─── Why options need no new field ─────────────────────────────────────────────────
 *
 * BTO, STC, STO and BTC look like four actions. They are two — buy and sell — each
 * paired with whether the position was being opened or closed, which is exactly the
 * effect derived below. So the four are a naming of (side × effect), not a fifth and
 * sixth value for `side`, and they need nothing in storage that is not already there:
 *
 *     flat   →  buy = BTO,  sell = STO      (either one opens)
 *     long   →  buy = BTO,  sell = STC
 *     short  →  buy = BTC,  sell = STO
 *
 * Which also means the choice is never offered twice. An options trader picks between
 * two things, as every other trader does; they are simply named in the language they
 * actually use, for the position they are actually in at that point in the sequence.
 */

/** What the position was doing when a fill landed on it. */
export type PositionEffect = "opened" | "added" | "reduced" | "closed";

export const POSITION_EFFECT_LABELS: Record<PositionEffect, string> = {
  opened: "Opened",
  added: "Added",
  reduced: "Reduced",
  closed: "Closed",
};

const ZERO: Decimal = { units: 0n, scale: 0 };

/** Buying opens a long, selling opens a short. The engine's rule, restated. */
function directionOf(side: ExecutionSide): "long" | "short" {
  return side === "buy" ? "long" : "short";
}

/** One fill's place in the position: what it landed on, and what it did to it. */
export interface FillStep {
  /** The position immediately before this fill. Null once nothing is knowable. */
  before: "flat" | "long" | "short" | null;
  effect: PositionEffect | null;
}

/**
 * Walks the fills in order, reporting what each one landed on and what it did.
 *
 * The same shape as deriveTrade's walk, and deliberately only that shape: it reads
 * sides and quantities, never prices, money or time, because a label beside a half-typed
 * row must not depend on fields the trader has not reached yet.
 *
 * Null from the first fill whose size cannot be read, and from every fill after it. A
 * position whose history has a hole in it has no knowable state, and guessing past the
 * hole would put a confident wrong word on screen. A flip — selling through zero and out
 * the other side — is the engine's refusal to state, not this function's to describe, so
 * it stops there too.
 */
export function walkFills(
  fills: readonly { side: string; quantity: string }[],
): FillStep[] {
  const steps: FillStep[] = [];

  let open: Decimal = ZERO;
  /** The position's own direction, which a reducing fill does not change. */
  let direction: "long" | "short" | null = null;
  let closed = false;
  let stopped = false;

  for (const fill of fills) {
    if (stopped) {
      steps.push({ before: null, effect: null });
      continue;
    }

    const before = direction === null || isZeroDecimal(open) ? "flat" : direction;
    const quantity = parseUserDecimal(fill.quantity);
    const side: ExecutionSide | null =
      fill.side === "buy" || fill.side === "sell" ? fill.side : null;

    // Re-opening after a full close is a second trade, which the engine refuses.
    if (!quantity || !side || compareDecimal(quantity, ZERO) <= 0 || closed) {
      steps.push({ before, effect: null });
      stopped = true;
      continue;
    }

    const fillDirection = directionOf(side);

    if (isZeroDecimal(open)) {
      direction = fillDirection;
      open = quantity;
      steps.push({ before: "flat", effect: "opened" });
      continue;
    }

    if (fillDirection === direction) {
      open = addDecimal(open, quantity);
      steps.push({ before, effect: "added" });
      continue;
    }

    // Opposite side: closing, unless it would sell through zero.
    if (compareDecimal(quantity, open) > 0) {
      steps.push({ before, effect: null });
      stopped = true;
      continue;
    }

    open = subtractDecimal(open, quantity);
    const finished = isZeroDecimal(open);
    if (finished) closed = true;
    steps.push({ before, effect: finished ? "closed" : "reduced" });
  }

  return steps;
}

/* ──────────────────────────────────────────────────────────── the wording ───── */

export interface ExecutionAction {
  /** The stored value. Always one of these two, in every market. */
  side: ExecutionSide;
  /** What the trader calls it. */
  label: string;
  /** The short form, where one exists. Null everywhere but options. */
  code: string | null;
}

const PLAIN: Record<ExecutionSide, ExecutionAction> = {
  buy: { side: "buy", label: "Buy", code: null },
  sell: { side: "sell", label: "Sell", code: null },
};

const OPTIONS = {
  bto: { side: "buy", label: "Buy to Open", code: "BTO" },
  btc: { side: "buy", label: "Buy to Close", code: "BTC" },
  sto: { side: "sell", label: "Sell to Open", code: "STO" },
  stc: { side: "sell", label: "Sell to Close", code: "STC" },
} as const satisfies Record<string, ExecutionAction>;

/**
 * The two things an execution in this market, at this point in the position, can be.
 *
 * Two and not four, even for options: see the note at the top of this file. `position`
 * is what the position was immediately before this fill; null means it could not be
 * worked out, and options fall back to the opening pair rather than inventing a state.
 */
export function executionActions(
  market: Market | null,
  position: "flat" | "long" | "short" | null,
): [ExecutionAction, ExecutionAction] {
  if (market !== "options") return [PLAIN.buy, PLAIN.sell];

  if (position === "long") return [OPTIONS.bto, OPTIONS.stc];
  if (position === "short") return [OPTIONS.btc, OPTIONS.sto];
  return [OPTIONS.bto, OPTIONS.sto];
}

/** One execution's action, named for its market and the position it landed on. */
export function executionAction(
  market: Market | null,
  side: string,
  position: "flat" | "long" | "short" | null,
): ExecutionAction | null {
  if (side !== "buy" && side !== "sell") return null;
  const [buy, sell] = executionActions(market, position);
  return side === "buy" ? buy : sell;
}

/**
 * What this market's executions are called, as a phrase for supporting text.
 *
 * Options do not have "every buy and sell" — they have opens and closes, and a trader
 * who reads "buy" there has to translate it back.
 */
export function describeExecutions(market: Market | null): string {
  if (market === "options") return "Record each opening and closing execution separately.";
  return "Record each buy and sell separately.";
}

/** "contracts", "shares", "lots" — the market's own word, never a hard-coded one. */
export function quantityUnit(market: Market | null): string {
  return market ? MARKET_SPECS[market].quantityUnit : "units";
}

/** A concrete quantity's unit; asset denominations keep their recorded spelling. */
export function quantityUnitFor(quantity: string, unit: string): string {
  const parsed = parseDecimal(quantity);
  if (!parsed || compareDecimal(parsed, { units: 1n, scale: 0 }) !== 0) return unit;
  switch (unit) {
    case "contracts": return "contract";
    case "shares": return "share";
    case "lots": return "lot";
    case "units": return "unit";
    default: return unit;
  }
}
