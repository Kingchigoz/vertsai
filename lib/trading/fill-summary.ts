import { addDecimal, decimalToString, divideDecimal, multiplyDecimal, normalizeDecimal, parseDecimal, ZERO } from "./decimal.ts";
import { compareExecutions, parseFinancialExecutions, type FinancialExecution } from "./executions.ts";
import { MARKET_SPECS, type Market } from "./markets.ts";
export interface FillSummary {
  count: number; totalBought: string; totalSold: string; averageBuy: string | null; averageSell: string | null;
  fees: { state: "known"; amountMinor: number; knownCount: number; unknownCount: 0 } |
    { state: "unavailable"; reason: "partial"; knownSubtotalMinor: number; knownCount: number; unknownCount: number };
}
export function orderedFills(fills: readonly FinancialExecution[], market: Market): FinancialExecution[] {
  const parsed = parseFinancialExecutions(fills, market);
  if (!parsed.ok) throw new Error("Invalid verified fills.");
  const bySequence = new Map(fills.map(fill => [fill.sequence, fill]));
  return [...parsed.executions].sort(compareExecutions).map(fill => bySequence.get(fill.sequence)!);
}
/** Side averages intentionally differ from the domain's remaining-position basis. */
export function summarizeFills(fills: readonly FinancialExecution[], market: Market): FillSummary {
  let bought = ZERO, sold = ZERO, buyNotional = ZERO, sellNotional = ZERO;
  let feeSubtotal = 0n, knownCount = 0, unknownCount = 0;
  for (const fill of fills) {
    const quantity = parseDecimal(fill.quantity), price = parseDecimal(fill.price);
    if (!quantity || !price || quantity.units <= 0n) throw new Error("Invalid verified fill.");
    const notional = multiplyDecimal(quantity, price);
    if (fill.side === "buy") { bought = addDecimal(bought, quantity); buyNotional = addDecimal(buyNotional, notional); }
    else { sold = addDecimal(sold, quantity); sellNotional = addDecimal(sellNotional, notional); }
    if (fill.feeMinor === null) unknownCount++;
    else { if (!Number.isSafeInteger(fill.feeMinor)) throw new Error("Unsafe fee."); feeSubtotal += BigInt(fill.feeMinor); knownCount++; }
  }
  const amount = Number(feeSubtotal);
  if (!Number.isSafeInteger(amount)) throw new Error("Fill fee subtotal unavailable: exceeds supported minor-unit precision.");
  const average = (notional: typeof ZERO, quantity: typeof ZERO) => quantity.units === 0n ? null : decimalToString(normalizeDecimal(divideDecimal(notional, quantity, MARKET_SPECS[market].priceScale + 6)));
  return { count: fills.length, totalBought: decimalToString(normalizeDecimal(bought)), totalSold: decimalToString(normalizeDecimal(sold)),
    averageBuy: average(buyNotional, bought), averageSell: average(sellNotional, sold),
    fees: unknownCount ? { state: "unavailable", reason: "partial", knownSubtotalMinor: amount, knownCount, unknownCount } : { state: "known", amountMinor: amount, knownCount, unknownCount: 0 } };
}
