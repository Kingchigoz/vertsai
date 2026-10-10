/* Relative, like lib/trading's own imports, so the node test runner can load this file. */
import { formatMoney } from "../../../../lib/trading/money.ts";

/**
 * The Daily loss limit row in Evaluation Progress: TODAY's realised loss against the
 * configured daily allowance.
 *
 * Four different values, kept apart on purpose: the configured allowance (the row's amount),
 * today's opening balance and today's floor (both drawn on the equity curve), and what is
 * read here, the loss realised so far on the current trading day. `today` is the account's
 * own trading day for "now", from computeTradingDay under the account's timezone and day
 * boundary; a day that has not traded yet has used nothing. The latest day that did trade is
 * not today unless it is, and lifetime P&L never enters it.
 *
 * Realised only: a firm measures this rule against equity through the day, which Vertsai
 * does not keep, so this can only ever understate it, and it says "realised" to say so.
 */
export function dailyLossLine({
  days,
  today,
  dailyLossLimitMinor,
  currency,
}: {
  /** The account's counted trading days, or null where the history could not be read. */
  days: readonly { tradingDay: string; netPnlMinor: number|null }[] | null;
  today: string | null;
  dailyLossLimitMinor: number | null;
  currency: string;
}): { share: number; line: string } | null {
  if (days === null || today === null || dailyLossLimitMinor === null || dailyLossLimitMinor <= 0) {
    return null;
  }

  const current = days.find((day) => day.tradingDay === today) ?? null;
  if(current?.netPnlMinor===null)return null;
  const lossMinor = current && current.netPnlMinor < 0 ? -current.netPnlMinor : 0;
  const share = Math.min(Math.max(lossMinor / dailyLossLimitMinor, 0), 1);

  return {
    share,
    line: `${formatMoney({ minor: lossMinor, currency })} realised today (${Math.round(share * 100)}%)`,
  };
}
