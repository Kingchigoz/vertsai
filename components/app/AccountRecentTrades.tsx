import {financialPnl} from "./FinancialCoverage";
import Link from "next/link";

import { cn } from "@/lib/cn";
import { formatPrice, formatQuantity } from "@/lib/trading/formatting";
import type { Trade } from "@/lib/trading/trades";

/**
 * The last few trades, at a glance.
 *
 * ─── Why this is not the Trades table ──────────────────────────────────────────────
 *
 * That table is a workspace: selection checkboxes, account column, sorting, the machinery
 * of managing hundreds of rows. Dropped onto an account overview it brings all of that and
 * none of it is wanted here, where the question is only "what have I been doing lately"
 * and the answer is five rows and a way through to the real screen.
 *
 * Reusing it was the single decision that made this page still look like the old one. The
 * cost of a second, smaller table is that two components now render trades; the benefit is
 * that neither has to compromise for the other. What they share is the derivation — every
 * figure here is read off the canonical Trade, and none is computed.
 *
 * ─── Colour carries the meaning ────────────────────────────────────────────────────
 *
 * Direction and money are the two things a trader scans for, so they are the two things
 * that carry colour. The side is written as the order that opened the position — a long is
 * a Buy, a short a Sell — because that is the word a trader reads on their broker's fill
 * and on the import they came from, and the page should not make them translate.
 */
/**
 * A trading day, written the way the glance wants it.
 *
 * The Trades workspace prints the ISO day, which is right there: it sorts, it is
 * unambiguous across timezones, and it lines up in a column someone is scanning for a
 * particular date. This is not that screen — five rows answering "what have I been doing
 * lately" — and there the month's name reads faster than its number.
 *
 * Formatted from the parts rather than by parsing: the trading day is a civil date the
 * account's own timezone already decided, and handing it to Date() would re-interpret it
 * in the viewer's, which is how a Monday becomes the Sunday before it.
 */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function readableDay(tradingDay: string): string {
  const [year, month, day] = tradingDay.split("-");
  const name = MONTHS[Number(month) - 1];
  if (!year || !day || !name) return tradingDay;
  return `${name} ${Number(day)}, ${year}`;
}

export function AccountRecentTrades({
  trades,
  setupNames,
}: {
  trades: Trade[];
  /** Setup id → the trader's own name for it. Absent ids simply have no setup. */
  setupNames: Map<string, string>;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[40rem] border-collapse text-[0.75rem] leading-5">
        <thead>
          <tr className="text-muted text-left">
            <th className="px-4 pb-2 font-normal">Date</th>
            <th className="px-3 pb-2 font-normal">Symbol</th>
            <th className="px-3 pb-2 font-normal">Side</th>
            <th className="px-3 pb-2 font-normal">Setup</th>
            <th className="px-3 pb-2 text-right font-normal">Qty</th>
            <th className="px-3 pb-2 text-right font-normal">Entry</th>
            <th className="px-3 pb-2 text-right font-normal">Exit</th>
            <th className="px-4 pb-2 text-right font-normal">P&amp;L</th>
          </tr>
        </thead>
        <tbody>
          {trades.map((trade) => {
            const gain = trade.netPnlMinor!==null && trade.netPnlMinor > 0;
            const flat = trade.netPnlMinor === 0;
            const setup = trade.setup ? setupNames.get(trade.setup.setupId) : null;

            return (
              <tr
                key={trade.id}
                className="border-line/70 hover:bg-surface-raised/60 border-t transition-colors duration-150"
              >
                <td className="px-4 py-[3px] whitespace-nowrap tabular-nums">
                  <Link href={`/app/trades/${trade.id}`} className="hover:text-accent transition-colors duration-150">
                    {readableDay(trade.tradingDay)}
                  </Link>
                </td>
                <td className="px-3 py-[3px] font-medium whitespace-nowrap">{trade.symbol}</td>
                <td className="px-3 py-[3px] whitespace-nowrap">
                  <span className={cn(trade.direction === "long" ? "text-accent" : "text-error")}>
                    {trade.direction === "long" ? "Buy" : "Sell"}
                  </span>
                </td>
                <td className="text-muted max-w-[12rem] truncate px-3 py-[3px]">
                  {setup ?? <span className="text-faint">—</span>}
                </td>
                <td className="px-3 py-[3px] text-right whitespace-nowrap tabular-nums">
                  {formatQuantity(trade.quantity)}
                </td>
                <td className="px-3 py-[3px] text-right whitespace-nowrap tabular-nums">
                  {formatPrice(trade.avgEntry, trade.market, trade.instrument)}
                </td>
                <td className="px-3 py-[3px] text-right whitespace-nowrap tabular-nums">
                  {trade.avgExit
                    ? formatPrice(trade.avgExit, trade.market, trade.instrument)
                    : <span className="text-faint">open</span>}
                </td>
                <td
                  className={cn(
                    "px-4 py-[3px] text-right font-medium whitespace-nowrap tabular-nums",
                    trade.netPnlMinor===null || flat ? "text-muted" : gain ? "text-accent" : "text-error",
                  )}
                >
                  {financialPnl(trade.netPnlMinor,trade.currency)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
