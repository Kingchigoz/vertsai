import { contractMultiplier, type Instrument } from "./instruments.ts";
import {
  compareDecimal,
  multiplyDecimal,
  parseDecimal,
  type Decimal,
} from "./decimal.ts";
import { currencyExponent } from "./money.ts";

/**
 * What a source says it realised, against what its own numbers can prove.
 *
 * ─── The problem this exists for ───────────────────────────────────────────────────
 *
 * A broker export can publish prices at less precision than the fills actually had. A
 * stock trading below a dollar may fill at 0.7415 and be printed as 0.74, and every
 * figure computed from that printed price is then wrong by a knowable amount. The
 * broker's own realised result was computed from the real price and is the better
 * number — but only when the difference is genuinely attributable to that rounding.
 *
 * ─── Why this is a proof rather than a preference ──────────────────────────────────
 *
 * "The broker said so" is not a rule; it is the absence of one. Any figure adopted here
 * has to be one this module can account for. So the test is arithmetic: given how coarse
 * the published prices are, how far could a correctly computed result possibly sit from
 * ours? A difference inside that bound is explained by precision. A difference outside it
 * is not — it is an undisclosed fee, a different allocation convention, or a bug — and
 * the honest response to a number nobody can account for is to keep our own and say so.
 *
 * ─── Broker-neutral by construction ────────────────────────────────────────────────
 *
 * Nothing here knows the name of a broker, and no caller can pass one. Adapters describe
 * their file — how many decimal places its prices carry, and whether those prices are the
 * real ones — and the same rule runs for all of them. A source with exact prices never
 * reaches the bound; a source with no reported figure never reaches the comparison.
 */

/** What the source can and cannot represent. Facts about a file, never a figure. */
export interface SourcePrecision {
  /** True when published prices are the actual fill prices. */
  pricesAreExact: boolean;
  /** Decimal places the source publishes prices at. */
  priceScale: number;
}

export const MAX_SOURCE_PRICE_SCALE = 12;

export function isSourcePrecision(value: unknown): value is SourcePrecision {
  if (typeof value !== "object" || value === null) return false;
  const held = value as Partial<SourcePrecision>;
  return (
    typeof held.pricesAreExact === "boolean" &&
    Number.isSafeInteger(held.priceScale) &&
    (held.priceScale as number) >= 0 &&
    (held.priceScale as number) <= MAX_SOURCE_PRICE_SCALE
  );
}

/**
 * At or below this, the two figures are the same number written twice.
 *
 * A cent of difference between two correct calculations of the same afternoon is
 * rounding in the last place, not a disagreement worth recording an adjustment for.
 */
export const PNL_AGREEMENT_MINOR = 1;

export type ReconciliationReason =
  | "no-reported-figure"
  | "position-open"
  | "prices-exact"
  | "agrees"
  | "within-precision-bound"
  | "beyond-precision-bound";

export interface Reconciliation {
  /** Which figure the canonical net P&L is taken from. */
  source: "derived" | "reported";
  /** Added to (gross − fees) to reach the canonical net. Zero unless source is reported. */
  adjustmentMinor: number;
  /** The furthest the published prices could have moved a correct result. */
  boundMinor: number | null;
  /** reported − derived, when both exist. */
  gapMinor: number | null;
  reason: ReconciliationReason;
}

export const DERIVED: Reconciliation = {
  source: "derived",
  adjustmentMinor: 0,
  boundMinor: null,
  gapMinor: null,
  reason: "no-reported-figure",
};

export interface ReconciliationInput {
  derivedNetMinor: number;
  reportedNetMinor: number | null;
  /** Only a finished position has a realised result to compare against. */
  closed: boolean;
  /** The quantity the trade opened, as a canonical decimal string. */
  quantity: string;
  instrument: Instrument;
  currency: string;
  /** Absent for manual entry and for any source that publishes exact prices. */
  precision?: SourcePrecision;
}

/**
 * How far a correct result could sit from ours, given how coarsely prices are published.
 *
 * Both averages are rounded, and each can be wrong by up to half of the last published
 * place in either direction — so the entry and the exit each contribute half a tick, and
 * the position's whole size carries it. Deliberately the worst case: the bound is there
 * to refuse what rounding cannot explain, and a bound that were any tighter would start
 * refusing differences that rounding genuinely did produce.
 */
export function precisionBoundMinor(
  quantity: string,
  priceScale: number,
  instrument: Instrument,
  currency: string,
): number | null {
  const size = parseDecimal(quantity);
  if (size === null || compareDecimal(size, { units: 0n, scale: 0 }) <= 0) return null;
  if (!Number.isSafeInteger(priceScale) || priceScale < 0) return null;

  /* Two half-ticks — one for the entry average, one for the exit — is one whole tick. */
  const tick: Decimal = { units: 1n, scale: priceScale };
  const perUnit = multiplyDecimal(tick, contractMultiplier(instrument));
  const total = multiplyDecimal(perUnit, size);

  const exponent = currencyExponent(currency);
  const minor = Number((total.units * 10n ** BigInt(exponent)) / 10n ** BigInt(total.scale));
  if (!Number.isSafeInteger(minor)) return null;

  /* Rounded up: a bound that excluded its own boundary would refuse an exact half-tick. */
  return Math.ceil(minor);
}

/**
 * Which figure this trade's net P&L should be taken from.
 *
 * Ordered so that every "derived" answer names why it is derived. A trade that simply
 * agrees with its source is not the same fact as one whose source said nothing, and a
 * difference nobody can account for is not the same fact as either.
 */
export function reconcilePnl(input: ReconciliationInput): Reconciliation {
  const { derivedNetMinor, reportedNetMinor, closed, precision } = input;

  if (reportedNetMinor === null) return { ...DERIVED, reason: "no-reported-figure" };
  if (!closed) return { ...DERIVED, reason: "position-open" };

  const gapMinor = reportedNetMinor - derivedNetMinor;

  if (precision === undefined || precision.pricesAreExact) {
    /*
     * The source's prices are the real ones, so our arithmetic over them is the whole
     * truth and a disagreement is not a precision problem. It is still worth carrying the
     * gap so a preview can show it.
     */
    return { source: "derived", adjustmentMinor: 0, boundMinor: null, gapMinor, reason: "prices-exact" };
  }

  if (Math.abs(gapMinor) <= PNL_AGREEMENT_MINOR) {
    return { source: "derived", adjustmentMinor: 0, boundMinor: null, gapMinor, reason: "agrees" };
  }

  const boundMinor = precisionBoundMinor(
    input.quantity,
    precision.priceScale,
    input.instrument,
    input.currency,
  );
  if (boundMinor === null) {
    return { source: "derived", adjustmentMinor: 0, boundMinor: null, gapMinor, reason: "beyond-precision-bound" };
  }

  if (Math.abs(gapMinor) > boundMinor) {
    /* Not rounding. Keep our own figure, and make sure somebody is told. */
    return { source: "derived", adjustmentMinor: 0, boundMinor, gapMinor, reason: "beyond-precision-bound" };
  }

  return {
    source: "reported",
    adjustmentMinor: gapMinor,
    boundMinor,
    gapMinor,
    reason: "within-precision-bound",
  };
}
