"use client";
import {financialPnl} from "./FinancialCoverage";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { CapitalKindBadge } from "@/components/app/CapitalKindBadge";
import { Checkbox } from "@/components/ui/Checkbox";
import { accountDisplayName, type TradingAccount } from "@/lib/trading/accounts";
import { formatPrice, formatQuantity } from "@/lib/trading/formatting";
import { MARKET_SPECS } from "@/lib/trading/markets";
import type { Trade } from "@/lib/trading/trades";
import type { SetupStatus } from "@/lib/trading/playbook";
import {
  ROW_INTERACTIVE_SELECTOR,
  headerCheckboxState,
  shouldOpenRow,
} from "@/lib/trade-row";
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
 * list filtered to that account is noise. Selection is likewise opt-in: the account
 * overview shows a handful of recent trades and has no use for a checkbox.
 *
 * ─── Opening a trade from anywhere in the row ──────────────────────────────────────
 *
 * A row is one thing, so the whole row opens it. That is done with a click handler on
 * the row rather than by wrapping seven cells in an anchor — a table row cannot legally
 * contain a link around its cells, and stretching an invisible overlay across the row
 * would sit on top of the checkbox.
 *
 * The handler ignores anything that starts inside a control. That is what keeps a
 * checkbox a checkbox, and it is written as "did this click begin inside something
 * interactive" rather than a list of exceptions, so a control added to a row later is
 * safe by default rather than by somebody remembering this file exists.
 *
 * Keyboard access does not depend on any of that: the symbol cell holds a real link, so
 * a trade is reachable and openable by tab and Enter exactly as before, and the row
 * click is a convenience layered on top. A selection is not navigation, so clicking a
 * row never disturbs what is checked.
 */
/**
 * The hit area around a row's checkbox.
 *
 * A fourteen-pixel square is a small thing to ask somebody to hit, so the label carries
 * the cell's padding and the whole of it toggles. It is also a <label>, which the row's
 * interactive check already recognises — so the enlarged target cannot navigate into
 * the trade, which is exactly what a click near a checkbox must not do.
 *
 * Vertical padding is deliberately not set here. The header and the body rows have
 * different rhythms, and two padding utilities on one element would leave the winner to
 * be decided by the order of the compiled stylesheet rather than by this file.
 */
const CHECKBOX_CELL = "flex cursor-pointer items-center pr-2 pl-5";

export interface TradeSelection {
  selected: ReadonlySet<string>;
  onToggle: (tradeId: string, selected: boolean) => void;
  onToggleAll: (selected: boolean) => void;
}

/** The historical setup name for each Trade row, plus the setup's current status. */
export type TradeTableSetups = Map<string, { name: string; status: SetupStatus | null }>;

export function TradeTable({
  trades,
  accounts,
  setups,
  showAccount = true,
  selection,
}: {
  trades: Trade[];
  accounts: Map<string, TradingAccount>;
  /**
   * Joined in rather than copied onto each trade: a setup's name is a label the trader
   * will reword, and a stale copy of it in every row would be wrong the moment they did.
   * Absent means this table does not show setups at all.
   */
  setups?: TradeTableSetups;
  /** Off when every row is already known to belong to the same account. */
  showAccount?: boolean;
  /** Provided only where selecting trades is useful. Absent means no checkboxes. */
  selection?: TradeSelection;
}) {
  const router = useRouter();

  const openTrade = (event: React.MouseEvent<HTMLTableRowElement>, tradeId: string) => {
    const target = event.target as HTMLElement | null;

    const open = shouldOpenRow({
      startedInsideControl: !!target?.closest(ROW_INTERACTIVE_SELECTOR),
      // A modified click keeps its usual meaning — a new tab, a new window.
      modifierKey: event.metaKey || event.ctrlKey || event.shiftKey || event.altKey,
      // Never navigate out from under somebody selecting text in a cell.
      hasTextSelection: (window.getSelection()?.toString().length ?? 0) > 0,
    });

    if (open) router.push(`/app/trades/${tradeId}`);
  };

  const pageIds = trades.map((trade) => trade.id);
  const headerState = selection
    ? headerCheckboxState(pageIds, selection.selected)
    : "none";

  return (
    <div className="border-line -mx-5 overflow-x-auto border-y sm:mx-0 sm:rounded-2xl sm:border">
      <table className="w-full min-w-[51rem] border-collapse text-small">
        <thead>
          <tr className="border-line bg-surface/40 border-b">
            {selection ? (
              <th scope="col" className="w-10 p-0 align-middle">
                <label className={`${CHECKBOX_CELL} py-3`}>
                  <Checkbox
                    checked={headerState === "all"}
                    ref={(node) => {
                      // The third state: some of this page is selected, not all of it.
                      if (node) node.indeterminate = headerState === "some";
                    }}
                    onChange={(event) => selection.onToggleAll(event.target.checked)}
                    aria-label={
                      headerState === "all"
                        ? "Clear selection"
                        : "Select every trade on this page"
                    }
                  />
                </label>
              </th>
            ) : null}
            <th scope="col" className="label text-faint px-5 py-3 text-left">Day</th>
            <th scope="col" className="label text-faint px-5 py-3 text-left">Symbol</th>
            {/*
              * Its own column from md up, where there is room for one, and folded into
              * the Symbol cell below that. The table is already 48rem wide inside a
              * horizontal scroller on a phone; an eighth column would have made that
              * worse to reach the same information, so on small screens the information
              * moves rather than the table.
              */}
            {setups ? (
              <th scope="col" className="label text-faint hidden px-5 py-3 text-left md:table-cell">
                Setup
              </th>
            ) : null}
            {showAccount ? (
              <th scope="col" className="label text-faint px-5 py-3 text-left">Account</th>
            ) : null}
            <th scope="col" className="label text-faint px-5 py-3 text-left">Side</th>
            <th scope="col" className="label text-faint px-5 py-3 text-right">Size</th>
            {/*
              * How many executions this one trade took.
              *
              * Not a count of trades — the row is the trade. Scaling into a position
              * with three sells and covering it with one buy is four fills and still one
              * row, which is exactly the distinction a broker statement loses. A second
              * trade only ever begins after the position has been flat and is opened
              * again, and Vertsai has already split those into separate rows by then.
              */}
            <th scope="col" className="label text-faint px-5 py-3 text-right">Fills</th>
            <th scope="col" className="label text-faint px-5 py-3 text-right">In / out</th>
            <th scope="col" className="label text-faint px-5 py-3 text-right">Net P&amp;L</th>
          </tr>
        </thead>
        <tbody className="divide-line divide-y">
          {trades.map((trade) => {
            const account = accounts.get(trade.accountId);
            const open = trade.status === "open";
            const checked = selection?.selected.has(trade.id) ?? false;

            return (
              <tr
                key={trade.id}
                onClick={(event) => openTrade(event, trade.id)}
                className={cn(
                  "cursor-pointer transition-colors duration-150",
                  checked ? "bg-accent/[0.06] hover:bg-accent/[0.09]" : "hover:bg-surface/50",
                )}
              >
                {selection ? (
                  <td className="w-10 p-0 align-middle">
                    <label className={`${CHECKBOX_CELL} py-3.5`}>
                      <Checkbox
                        checked={checked}
                        onChange={(event) => selection.onToggle(trade.id, event.target.checked)}
                        aria-label={`Select the ${trade.direction} ${trade.symbol} trade on ${trade.tradingDay}`}
                      />
                    </label>
                  </td>
                ) : null}

                <td className="px-5 py-3.5 whitespace-nowrap">{trade.tradingDay}</td>

                <td className="px-5 py-3.5">
                  {/*
                   * The row's keyboard entry point, and the reason this table needs no
                   * ARIA to be operable: a real link, focusable and openable with Enter.
                   */}
                  <Link
                    href={`/app/trades/${trade.id}`}
                    className="group block focus-visible:outline-none"
                  >
                    <span className="group-hover:text-accent group-focus-visible:text-accent block transition-colors duration-150">
                      {trade.symbol}
                    </span>
                    <span className="text-faint block">
                      {MARKET_SPECS[trade.market].label}
                    </span>
                    {setups && trade.setup ? (
                      <span className="text-muted block md:hidden">
                        {setups.get(trade.id)?.name ?? "Setup unavailable"}
                      </span>
                    ) : null}
                  </Link>
                </td>

                {setups ? (
                  <td className="hidden px-5 py-3.5 md:table-cell">
                    {trade.setup ? (
                      <>
                        <span className="text-muted block">
                          {setups.get(trade.id)?.name ?? "Setup unavailable"}
                        </span>
                        {setups.get(trade.id)?.status === "archived" ? (
                          <span className="text-faint block">Archived</span>
                        ) : null}
                      </>
                    ) : (
                      <span className="text-faint">—</span>
                    )}
                  </td>
                ) : null}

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
                  {open ? <span className="text-accent block">Open</span> : null}
                </td>

                <td className="px-5 py-3.5 text-right whitespace-nowrap tabular-nums">
                  {formatQuantity(trade.quantity)}
                  <span className="text-faint block">{trade.quantityUnit}</span>
                </td>

                {/* Read off the stored fills, never recorded separately. */}
                <td className="px-5 py-3.5 text-right whitespace-nowrap tabular-nums">
                  {trade.executions.length}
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
                        trade.netPnlMinor!==null && trade.netPnlMinor > 0 && "text-accent",
                        trade.netPnlMinor!==null && trade.netPnlMinor < 0 && "text-text",
                      )}
                    >
                      {financialPnl(trade.netPnlMinor,trade.currency)}
                    </span>
                  )}
                  {trade.financial?.groupRef?<span className="text-faint block text-xs">Individual result unavailable</span>:null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
