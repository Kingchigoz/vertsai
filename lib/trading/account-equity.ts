import type { Money } from "./money.ts";

/**
 * What an account has been worth, day by day.
 *
 * ─── What this curve is, and what it is not ────────────────────────────────────────
 *
 * It is realised, and it moves once per trading day. Vertsai records what a closed trade
 * made and which day it belongs to; it does not price open positions and has no tick data,
 * so there is no intraday shape here and no unrealised value. A day the trader did not
 * trade is not a point — the line simply carries across it, which is the truth: nothing
 * happened to the realised balance.
 *
 * Saying that plainly matters more than it looks. An equity curve is the figure a trader
 * is most likely to read as fact, and one drawn from guessed intraday points would be a
 * picture of something Vertsai has never known.
 *
 * ─── Why balance is optional ───────────────────────────────────────────────────────
 *
 * An account whose opening balance was never recorded has no balance to plot: adding its
 * profits to nothing would state an opening figure the trader never gave. Such an account
 * gets the same curve measured from nought, which is its cumulative realised P&L — a
 * different quantity, and the caller is told which it received.
 */

export interface EquityPoint {
  tradingDay: string;
  /** The account's realised value at the end of that day, in minor units. */
  valueMinor: number;
  /** What that day itself contributed. */
  changeMinor: number;
  trades: number;
}

export type EquityBasis =
  /** Points are balances: the opening balance plus realised profit to date. */
  | "balance"
  /** Points are cumulative realised P&L, because no opening balance was recorded. */
  | "cumulative-pnl";

export interface EquityCurve {
  financialComplete?:boolean;
  unavailableFrom?:string|null;
  basis: EquityBasis;
  currency: string;
  points: EquityPoint[];
  /** The lowest and highest values in `points`, for drawing. Null when there are none. */
  low: number | null;
  high: number | null;
  /** True where older days exist than the ones shown. */
  truncated: boolean;
}

export interface DayTotal {
  tradingDay: string;
  netPnlMinor: number|null;
  trades: number;
}

/**
 * The running value of an account across the days it traded.
 *
 * Days are summed in date order and never sorted by value, so a rollup arriving out of
 * order cannot bend the curve. Anything that is not a whole number of minor units stops
 * the curve rather than rounding into it.
 */
export function equityCurve(
  days: readonly DayTotal[],
  opening: Money | null,
  currency: string,
  truncated = false,
): EquityCurve {
  const basis: EquityBasis = opening === null ? "cumulative-pnl" : "balance";
  const ordered = [...days].sort((a, b) => a.tradingDay.localeCompare(b.tradingDay));

  const points: EquityPoint[] = [];
  let running = opening?.minor ?? 0;

  for (const day of ordered) {
    if (day.netPnlMinor===null || !Number.isSafeInteger(day.netPnlMinor)) break;
    running += day.netPnlMinor;
    if (!Number.isSafeInteger(running)) break;
    points.push({
      tradingDay: day.tradingDay,
      valueMinor: running,
      changeMinor: day.netPnlMinor,
      trades: day.trades,
    });
  }

  const values = points.map((point) => point.valueMinor);

  return {
    basis,
    currency,
    points,
    low: values.length === 0 ? null : Math.min(...values),
    high: values.length === 0 ? null : Math.max(...values),
    truncated,
    ...(ordered.some(day=>day.netPnlMinor===null)?{financialComplete:false,unavailableFrom:ordered.find(day=>day.netPnlMinor===null)!.tradingDay}:{}),
  };
}

export const EQUITY_RANGES = ["1W", "1M", "3M", "All"] as const;
export type EquityRange = (typeof EQUITY_RANGES)[number];

const RANGE_DAYS: Record<Exclude<EquityRange, "All">, number> = {
  "1W": 7,
  "1M": 30,
  "3M": 91,
};

/**
 * The curve narrowed to a window, measured back from its own last day.
 *
 * Back from the record rather than from today on purpose: a trader opening an account they
 * have not touched for a fortnight should still see their last week of trading, not an
 * empty panel proving they were away. The window is calendar days, so a week means a week
 * whether or not every day in it was traded.
 *
 * The opening value is not recomputed. A narrowed curve still plots the account's real
 * value on those days, not a curve restarted from nought at the window's edge.
 */
export function withinRange(curve: EquityCurve, range: EquityRange): EquityCurve {
  if (range === "All" || curve.points.length === 0) return curve;

  const last = curve.points[curve.points.length - 1]!.tradingDay;
  const cutoff = new Date(`${last}T00:00:00Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - (RANGE_DAYS[range] - 1));
  const from = cutoff.toISOString().slice(0, 10);

  const points = curve.points.filter((point) => point.tradingDay >= from);
  const values = points.map((point) => point.valueMinor);

  return {
    ...curve,
    points,
    low: values.length === 0 ? null : Math.min(...values),
    high: values.length === 0 ? null : Math.max(...values),
    /* Narrowing always hides earlier days; say so with the same flag the cap uses. */
    truncated: curve.truncated || points.length < curve.points.length,
  };
}

/**
 * The shape as SVG path data, in a unit box the caller scales.
 *
 * Returned as a path rather than drawn, so the arithmetic that places a point is testable
 * without a DOM. A single point has no line: it is returned as a flat one across the box,
 * because a curve of one day is a fact about having traded once, not a rise or a fall.
 */
export function equityPath(
  curve: EquityCurve,
  width: number,
  height: number,
  /**
   * Room kept clear above and below the line, in the same units as `height`.
   *
   * The line is drawn inside the band this leaves; the area still closes on the box's own
   * floor. That difference is the point of it — a curve whose lowest day sits exactly on the
   * bottom edge reads as resting on the card's rim, while a fill that stops short of it
   * draws a second edge across the panel. The design does both at once: the line floats, the
   * colour beneath it runs out.
   */
  inset: { top?: number; bottom?: number } = {},
): {
  line: string;
  area: string;
  /** Every point placed, so a caller may mark the days rather than only the line. */
  dots: { x: number; y: number }[];
  last: { x: number; y: number };
} | null {
  const { points, low, high } = curve;
  if (points.length === 0 || low === null || high === null) return null;

  const top = inset.top ?? 0;
  const floor = height - (inset.bottom ?? 0);
  const band = floor - top;

  /* A flat curve would divide by nothing; it is drawn down the middle of the band instead. */
  const span = high - low;
  const x = (index: number) =>
    points.length === 1 ? width : (index / (points.length - 1)) * width;
  const y = (value: number) =>
    span === 0 ? top + band / 2 : floor - ((value - low) / span) * band;

  const steps = points.map((point, index) => `${x(index).toFixed(2)},${y(point.valueMinor).toFixed(2)}`);
  const line = points.length === 1
    ? `M0,${y(points[0]!.valueMinor).toFixed(2)} L${width},${y(points[0]!.valueMinor).toFixed(2)}`
    : `M${steps.join(" L")}`;

  const area = `${line} L${width},${height} L0,${height} Z`;

  const dots = points.map((point, index) => ({
    x: points.length === 1 ? width : x(index),
    y: y(point.valueMinor),
  }));

  return {
    line,
    area,
    dots,
    last: dots[dots.length - 1]!,
  };
}
