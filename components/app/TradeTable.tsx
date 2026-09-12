import Link from "next/link";

import { CapitalKindBadge } from "@/components/app/CapitalKindBadge";
import { accountDisplayName, type TradingAccount } from "@/lib/trading/accounts";
import { formatPrice, formatQuantity } from "@/lib/trading/formatting";
import { MARKET_SPECS } from "@/lib/trading/markets";
import { formatPnl } from "@/lib/trading/money";
import type { Trade } from "@/lib/trading/trades";
import { cn } from "@/lib/cn";

/**
 * A list of trades, wherever one is shown.
 *
 * Defined once and mounted by both the Trades workspace and an account's overview. The
 * account overview does not own a second, smaller idea of what a trade row looks like —
 * it owns a shorter list of the same rows, which is why its figures can never drift
 * from the ones on the Trades screen.
 *
 * Nothing here sums a column. Two rows may be denominated in different currencies and
 * may represent different kinds of money, so each figure stands alone and no total is
 * offered.
 *
 * The account column can be turned off, because repeating one account's name down a
 * list filtered to that account is noise.
 */
export function TradeTable({
  trades,
  accounts,
  showAccount = true,
}: {
  trades: Trade[];
  accounts: Map<string, TradingAccount>;
  /** Off when every row is already known to belong to the same account. */
  showAccount?: boolean;
}) {
  return (
    <div className="border-line -mx-5 overflow-x-auto border-y sm:mx-0 sm:rounded-2xl sm:border">
      <table className="w-full min-w-[48rem] border-collapse text-small">
        <thead>
          <tr className="border-line bg-surface/40 border-b">
            <th scope="col" className="label text-faint px-5 py-3 text-left">Day</th>
            <th scope="col" className="label text-faint px-5 py-3 text-left">Symbol</th>
            {showAccount ? (
              <th scope="col" className="label text-faint px-5 py-3 text-left">Account</th>
            ) : null}
            <th scope="col" className="label text-faint px-5 py-3 text-left">Side</th>
            <th scope="col" className="label text-faint px-5 py-3 text-right">Size</th>
            <th scope="col" className="label text-faint px-5 py-3 text-right">In / out</th>
            <th scope="col" className="label text-faint px-5 py-3 text-right">Net P&amp;L</th>
          </tr>
        </thead>
        <tbody className="divide-line divide-y">
          {trades.map((trade) => {
            const account = accounts.get(trade.accountId);
            const open = trade.status === "open";

            return (
              <tr key={trade.id} className="hover:bg-surface/50 transition-colors duration-150">
                <td className="px-5 py-3.5 whitespace-nowrap">
                  <Link href={`/app/trades/${trade.id}`} className="hover:text-accent block transition-colors duration-150">
                    {trade.tradingDay}
                  </Link>
                </td>

                <td className="px-5 py-3.5">
                  <Link href={`/app/trades/${trade.id}`} className="group block">
                    <span className="group-hover:text-accent block transition-colors duration-150">
                      {trade.symbol}
                    </span>
                    <span className="text-faint block">
                      {MARKET_SPECS[trade.market].label}
                    </span>
                  </Link>
                </td>

                {showAccount ? (
                  <td className="px-5 py-3.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-muted">
                        {account ? accountDisplayName(account) : trade.accountId}
                      </span>
                      <CapitalKindBadge capitalKind={trade.capitalKind} />
                    </span>
                  </td>
                ) : null}

                <td className="px-5 py-3.5 whitespace-nowrap">
                  <span className="text-muted">
                    {trade.direction === "long" ? "Long" : "Short"}
                  </span>
                  {open ? (
                    <span className="text-accent block">Open</span>
                  ) : null}
                </td>

                <td className="px-5 py-3.5 text-right whitespace-nowrap tabular-nums">
                  {formatQuantity(trade.quantity)}
                  <span className="text-faint block">{trade.quantityUnit}</span>
                </td>

                <td className="px-5 py-3.5 text-right whitespace-nowrap tabular-nums">
                  {formatPrice(trade.avgEntry, trade.market, trade.instrument)}
                  <span className="text-faint block">
                    {trade.avgExit
                      ? formatPrice(trade.avgExit, trade.market, trade.instrument)
                      : open
                        ? "still open"
                        : "—"}
                  </span>
                </td>

                {/*
                 * An open trade has no realised result and Vertsai does not price one,
                 * so the cell says what it is rather than showing a zero that would read
                 * as break-even.
                 */}
                <td className="px-5 py-3.5 text-right whitespace-nowrap tabular-nums">
                  {open ? (
                    <span className="text-faint">—</span>
                  ) : (
                    <span
                      className={cn(
                        trade.netPnlMinor > 0 && "text-accent",
                        trade.netPnlMinor < 0 && "text-text",
                      )}
                    >
                      {formatPnl({ minor: trade.netPnlMinor, currency: trade.currency })}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
