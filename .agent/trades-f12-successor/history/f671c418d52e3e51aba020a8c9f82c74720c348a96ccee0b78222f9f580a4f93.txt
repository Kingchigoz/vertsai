"use client";

import { quantityUnitFor } from "@/lib/trading/execution-language";

import Link from "next/link";
import { Info } from "lucide-react";

import { newTradeHref } from "@/app/app/trades/trades-loading";
import { cn } from "@/lib/cn";
import { CAPITAL_KIND_LABELS } from "@/lib/trading/accounts";
import type { TradeRowView, TradePageView } from "@/lib/trading/trades-presentation";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { TradesFilters, TradesViewTabs, activeFilterCount, rawFilterParams } from "@/components/app/trades/TradesFilters";
import { TradesPager } from "@/components/app/trades/TradesPager";
import {
  AmountFigure, Dash, PnlFigure, SideChip, StatusChip,
  dayText, heldText, marketLabel, priceText, quantityText,
} from "@/components/app/trades/trades-ui";

/*
 * The Trades list: Trade Log, Open Positions and Closed Positions.
 *
 * Presentation only. The controller (TradesNavigation) owns selection, deletion, filtering
 * and navigation; this draws what it is given. Every figure is a field the server already
 * decided, formatted by trades-ui. Nothing here adds, subtracts or converts money.
 */

export interface TradesListViewProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
  page: TradePageView;
  accounts: { id: string; name: string }[];
  pending: boolean;
  actionPending: boolean;
  message: string | null;
  selected: ReadonlySet<string>;
  onToggle: (id: string, checked: boolean) => void;
  onSelectPage: () => void;
  onClearSelection: () => void;
  onDelete: () => void;
  onApplyFilters: (raw: Record<string, string>) => string | null;
  onNavigate: (href: string) => void;
  onLinkClick: (event: React.MouseEvent<HTMLAnchorElement>, href: string, rowId?: string) => void;
  onRowClick: (event: React.MouseEvent<HTMLElement>, row: { id: string; detailHref: string }) => void;
  count?: React.ReactNode;
  summary?: React.ReactNode;
}

type View = TradePageView["context"]["view"];
type Show = "always" | "lg" | "xl" | "2xl";

const SECOND = "text-faint text-[0.75rem] leading-4";

const SHOW_CLASS: Record<Show, string> = {
  always: "",
  lg: "hidden lg:table-cell",
  xl: "hidden xl:table-cell",
  "2xl": "hidden 2xl:table-cell",
};

interface Column {
  key: string;
  header: string;
  show: Show;
  align?: "right";
  cell: (row: TradeRowView) => React.ReactNode;
}

const sizeText = (row: TradeRowView) => `${quantityText(row.openedQuantity)} ${quantityUnitFor(row.openedQuantity, row.quantityUnit)}`;
const fillsText = (row: TradeRowView) => `${row.fillCount.toLocaleString("en-US")} ${row.fillCount === 1 ? "fill" : "fills"}`;

function AccountCell({ row }: { row: TradeRowView }) {
  return (
    <div className="min-w-0 xl:max-w-44 2xl:max-w-72">
      <div className="truncate" title={row.account.name}>{row.account.name}</div>
      <div className={cn(SECOND, "truncate")}>{CAPITAL_KIND_LABELS[row.account.capitalKind]}</div>
    </div>
  );
}

function Stack({ top, bottom }: { top: React.ReactNode; bottom?: React.ReactNode }) {
  return (
    <div className="whitespace-nowrap">
      <div>{top}</div>
      {bottom ? <div className={SECOND}>{bottom}</div> : null}
    </div>
  );
}

function buildColumns(view: View, accountScoped: boolean): Column[] {
  const account: Column = { key: "account", header: "Account", show: "xl", cell: (row) => <AccountCell row={row} /> };
  const entry = (row: TradeRowView) => priceText(row.entryBasis, row.market);
  const exit = (row: TradeRowView) => (row.exitBasis ? priceText(row.exitBasis, row.market) : null);
  const setup = (row: TradeRowView) => (row.setup ? <span className="block max-w-36 truncate" title={row.setup.name}>{row.setup.name}</span> : <Dash label="No setup" />);

  const columns: Column[] =
    view === "log"
      ? [
          { key: "day", header: "Day", show: "always", cell: (row) => <span className="whitespace-nowrap tabular-nums">{dayText(row.tradingDay)}</span> },
          { key: "side", header: "Side", show: "always", cell: (row) => <SideChip direction={row.direction} /> },
          { key: "status", header: "Status", show: "always", cell: (row) => <StatusChip status={row.status} /> },
          account,
          { key: "size", header: "Size", show: "lg", align: "right", cell: (row) => <Stack top={<span className="tabular-nums">{sizeText(row)}</span>} bottom={<span className="2xl:hidden">{fillsText(row)}</span>} /> },
          { key: "entry", header: "Entry / Exit", show: "xl", align: "right", cell: (row) => <Stack top={<span className="tabular-nums">{entry(row)}</span>} bottom={<span className="tabular-nums">{exit(row) ?? "Open"}</span>} /> },
          { key: "fills", header: "Fills", show: "2xl", align: "right", cell: (row) => <span className="tabular-nums">{row.fillCount.toLocaleString("en-US")}</span> },
          { key: "costs", header: "Costs", show: "xl", align: "right", cell: (row) => <AmountFigure value={row.totalCosts} className="text-muted whitespace-nowrap" /> },
          {
            key: "result", header: "Result", show: "always", align: "right",
            cell: (row) => (
              <div className="whitespace-nowrap">
                <PnlFigure value={row.net} />
                {row.status === "open" ? <div className={SECOND}>Realized to date</div> : null}
              </div>
            ),
          },
        ]
      : view === "open"
        ? [
            { key: "opened", header: "Opened", show: "always", cell: (row) => <span className="whitespace-nowrap tabular-nums">{dayText(row.tradingDay)}</span> },
              { key: "side", header: "Side", show: "always", cell: (row) => <SideChip direction={row.direction} /> },
            account,
            {
              key: "position", header: "Position", show: "always",
              cell: (row) => <Stack top={<span className="tabular-nums">{quantityText(row.remainingQuantity)} of {sizeText(row)}</span>} bottom={<span className="2xl:hidden">{fillsText(row)}</span>} />,
            },
            { key: "entry", header: "Entry basis", show: "xl", align: "right", cell: (row) => <Stack top={<span className="tabular-nums">{entry(row)}</span>} bottom={<span className="2xl:hidden">{exit(row) ? `Partial exit ${exit(row)}` : "No exits yet"}</span>} /> },
            { key: "exits", header: "Partial exits", show: "2xl", align: "right", cell: (row) => (exit(row) ? <span className="tabular-nums">{exit(row)}</span> : <span className="text-faint">None yet</span>) },
            { key: "fills", header: "Fills", show: "2xl", align: "right", cell: (row) => <span className="tabular-nums">{row.fillCount.toLocaleString("en-US")}</span> },
            { key: "setup", header: "Setup", show: "2xl", cell: setup },
            { key: "realized", header: "Realized to date", show: "always", align: "right", cell: (row) => <PnlFigure value={row.net} className="whitespace-nowrap" /> },
          ]
        : [
            { key: "closed", header: "Closed", show: "always", cell: (row) => <span className="whitespace-nowrap tabular-nums">{dayText(row.tradingDay)}</span> },
              { key: "side", header: "Side", show: "always", cell: (row) => <SideChip direction={row.direction} /> },
            { key: "setup", header: "Setup", show: "2xl", cell: setup },
            account,
            { key: "entry", header: "Entry / Exit", show: "lg", align: "right", cell: (row) => <Stack top={<span className="tabular-nums">{entry(row)}</span>} bottom={exit(row) ? <span className="tabular-nums">{exit(row)}</span> : <Dash label="No exit price" />} /> },
            { key: "size", header: "Size", show: "always", align: "right", cell: (row) => <Stack top={<span className="whitespace-nowrap tabular-nums">{sizeText(row)}</span>} bottom={heldText(row.openedAt, row.closedAt) ? <span className="2xl:hidden">Held {heldText(row.openedAt, row.closedAt)}</span> : null} /> },
            { key: "held", header: "Held", show: "2xl", align: "right", cell: (row) => <span className="whitespace-nowrap tabular-nums">{heldText(row.openedAt, row.closedAt) ?? <Dash label="Unknown" />}</span> },
            { key: "costs", header: "Costs", show: "2xl", align: "right", cell: (row) => <AmountFigure value={row.totalCosts} className="text-muted whitespace-nowrap" /> },
            { key: "net", header: "Net P&L", show: "always", align: "right", cell: (row) => <PnlFigure value={row.net} className="whitespace-nowrap" /> },
          ];
  return accountScoped ? columns.filter((column) => column.key !== "account") : columns;
}

const ROW_FOCUS = "focus:outline-none focus:bg-surface/60 focus:shadow-[inset_2px_0_0_var(--color-accent)]";

export function TradesListView(props: TradesListViewProps) {
  const { containerRef, page, accounts, pending, actionPending, message, selected, onToggle, onSelectPage, onClearSelection, onDelete, onApplyFilters, onLinkClick, onRowClick, count } = props;
  const { context, rows } = page;
  const view = context.view;
  const accountScoped = Boolean(context.account);
  const busy = pending || actionPending;
  const filtered = activeFilterCount(context) > 0;
  const columns = buildColumns(view, accountScoped);
  const allSelected = rows.length > 0 && rows.every((row) => selected.has(row.id));
  const someSelected = !allSelected && rows.some((row) => selected.has(row.id));
  /* The inverted-range message is shown under the date field, not repeated here. */
  const visibleMessage = message && message !== "End day must be on or after start day." ? message : null;

  const rangeInverted = Boolean(context.from && context.to && context.from > context.to);

  const clearAll = () =>
    onApplyFilters(rawFilterParams(context, { account: "", capital: "", market: "", status: "", from: "", to: "" }));

  const symbol = (row: TradeRowView) => (
    <div className="max-w-44 min-w-0 2xl:max-w-56">
      <Link
        href={row.detailHref}
        prefetch={false}
        onClick={(event) => onLinkClick(event, row.detailHref, row.id)}
        className="group-hover:text-accent ease-out-soft font-medium transition-colors duration-150"
      >
        {row.symbol}
      </Link>
      <div className={cn(SECOND, "truncate")} title={[marketLabel(row.market), !accountScoped ? row.account.name : null, view !== "log" ? row.setup?.name : null].filter(Boolean).join(" · ")}>
        {marketLabel(row.market)}
        {!accountScoped ? <span className="xl:hidden"> · {row.account.name}</span> : null}
        {view !== "log" && row.setup ? <span className="2xl:hidden"> · {row.setup.name}</span> : null}
      </div>
    </div>
  );

  const rowLabel = (row: TradeRowView) => `Select ${row.symbol} trade from ${dayText(row.tradingDay)}`;

  return (
    <div ref={containerRef} aria-busy={pending} className="pb-8">
      <TradesViewTabs context={context} onLinkClick={onLinkClick} />
      <TradesFilters context={context} accounts={accounts} onApplyFilters={onApplyFilters} hideClear={rows.length === 0 && filtered && !rangeInverted} />

      {view === "open" ? (
        <p className="text-muted mt-5 flex items-start gap-2 text-small">
          <Info className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          Vertsai has no live price feed, so open positions show what you recorded: no current price or open profit and loss.
        </p>
      ) : null}

      {page.cursorReset ? <p role="status" className="text-muted mt-4 text-small">This list changed, so the first page is shown.</p> : null}
      <div role="status" aria-live="polite" className={cn("text-muted text-small", visibleMessage && "mt-4")}>{visibleMessage}</div>

      {selected.size > 0 ? (
        <div className="border-accent/30 bg-accent/[0.06] mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5">
          <span className="text-small tabular-nums">{selected.size} selected</span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClearSelection} className="text-muted hover:text-text ease-out-soft h-10 cursor-pointer rounded-lg px-3 text-small transition-colors duration-150">
              Clear
            </button>
            <Button variant="secondary" size="md" disabled={actionPending} onClick={onDelete}>
              {actionPending ? "Deleting…" : "Delete selected"}
            </Button>
          </div>
        </div>
      ) : null}

      <div
        inert={busy}
        className={cn(
          "border-line relative mt-5 transition-opacity duration-150 md:overflow-hidden md:rounded-2xl md:border",
          busy && "opacity-60 delay-150",
        )}
      >
        {busy ? (
          <>
            <div aria-hidden="true" className="absolute inset-x-0 top-0 z-10 h-0.5 transition-opacity delay-150 duration-150 starting:opacity-0"><div className="bg-accent h-full motion-safe:animate-pulse" /></div>
            <span role="status" className="sr-only">Loading results</span>
          </>
        ) : null}

        {rows.length === 0 ? (
          rangeInverted ? null : <EmptyBlock view={view} filtered={filtered} context={context} accounts={accounts} onClear={clearAll} />
        ) : (
          <>
            {/* Tablet and up: a table. */}
            {/* Never clip a column: if a row ever outgrows the column it scrolls instead. */}
            <div className="hidden md:block md:overflow-x-auto">
            <table className="w-full text-left text-small leading-5">
              <caption className="sr-only">{view === "log" ? "Trade log" : view === "open" ? "Open positions" : "Closed positions"}</caption>
              <thead className="bg-surface/40 border-line border-b">
                <tr>
                  <th scope="col" className="w-11 p-0">
                    <label className="flex h-10 w-11 cursor-pointer items-center justify-center">
                      <span className="sr-only">Select all trades on this page</span>
                      <Checkbox
                        checked={allSelected}
                        ref={(element) => { if (element) element.indeterminate = someSelected; }}
                        onChange={() => (allSelected ? onClearSelection() : onSelectPage())}
                      />
                    </label>
                  </th>
                  {columns.slice(0, 1).map((column) => <Header key={column.key} column={column} className="pl-1" />)}
                  <th scope="col" className="label text-faint px-3 py-2.5 font-normal">Symbol</th>
                  {columns.slice(1).map((column) => <Header key={column.key} column={column} />)}
                </tr>
              </thead>
              <tbody className="divide-line divide-y">
                {rows.map((row) => {
                  const isSelected = selected.has(row.id);
                  return (
                    <tr
                      key={row.id}
                      data-trade-id={row.id}
                      tabIndex={-1}
                      onClick={(event) => onRowClick(event, row)}
                      className={cn("group ease-out-soft cursor-pointer transition-colors duration-150", ROW_FOCUS, isSelected ? "bg-accent/[0.06]" : "hover:bg-surface/50")}
                    >
                      <td className="w-11 p-0">
                        <label className="flex h-full min-h-12 w-11 cursor-pointer items-center justify-center">
                          <span className="sr-only">{rowLabel(row)}</span>
                          <Checkbox checked={isSelected} onChange={(event) => onToggle(row.id, event.target.checked)} />
                        </label>
                      </td>
                      {columns.slice(0, 1).map((column) => <td key={column.key} className={cn("py-2.5 pr-3 pl-1 align-middle", SHOW_CLASS[column.show])}>{column.cell(row)}</td>)}
                      <td className="px-3 py-2.5 align-middle">{symbol(row)}</td>
                      {columns.slice(1).map((column) => (
                        <td key={column.key} className={cn("px-3 py-2.5 align-middle last:pr-4", column.align === "right" && "text-right", SHOW_CLASS[column.show])}>
                          {column.cell(row)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>

            {/* Phones: stacked rows, not squeezed columns. */}
            <ul className="space-y-2 md:hidden">
              {rows.map((row) => {
                const isSelected = selected.has(row.id);
                return (
                  <li
                    key={row.id}
                    data-trade-id={row.id}
                    tabIndex={-1}
                    onClick={(event) => onRowClick(event, row)}
                    className={cn("border-line ease-out-soft cursor-pointer rounded-2xl border py-2 pr-4 pl-1 transition-colors duration-150", ROW_FOCUS, isSelected ? "bg-accent/[0.06]" : "bg-surface/30")}
                  >
                    <div className="flex items-center gap-1">
                      <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center">
                        <span className="sr-only">{rowLabel(row)}</span>
                        <Checkbox checked={isSelected} onChange={(event) => onToggle(row.id, event.target.checked)} />
                      </label>
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <Link href={row.detailHref} prefetch={false} onClick={(event) => onLinkClick(event, row.detailHref, row.id)} className="min-w-0 truncate font-medium">
                          {row.symbol}
                        </Link>
                        <SideChip direction={row.direction} />
                        {view === "log" ? <StatusChip status={row.status} /> : null}
                      </div>
                      <div className="shrink-0 text-right whitespace-nowrap">
                        <PnlFigure value={row.net} />
                        {row.status === "open" ? <div className={SECOND}>Realized to date</div> : null}
                      </div>
                    </div>
                    <p className={cn(SECOND, "line-clamp-2 pl-11")}>
                      {dayText(row.tradingDay)}
                      {!accountScoped ? ` · ${row.account.name}` : ""}
                      {` · ${sizeText(row)} @ ${priceText(row.entryBasis, row.market)}`}
                    </p>
                  </li>
                );
              })}
            </ul>

            <TradesPager page={page} onApplyFilters={onApplyFilters} onLinkClick={onLinkClick} count={count} className="md:border-line max-md:mt-2 max-md:px-0 md:border-t" />
          </>
        )}
      </div>

      {/* The summary describes the same scope as the table, so it dims with it while a new scope loads. */}
      {props.summary ? (
        <div inert={pending} className={cn("transition-opacity duration-150", pending && "opacity-60 delay-150")}>
          {props.summary}
        </div>
      ) : null}
    </div>
  );
}

function Header({ column, className }: { column: Column; className?: string }) {
  return (
    <th scope="col" className={cn("label text-faint px-3 py-2.5 font-normal whitespace-nowrap", column.align === "right" && "text-right", SHOW_CLASS[column.show], className)}>
      {column.header}
    </th>
  );
}

function filteredDescription(context: TradePageView["context"], accounts: { id: string; name: string }[]): string {
  const parts: string[] = [];
  if (context.account) parts.push(`in ${accounts.find((a) => a.id === context.account)?.name ?? "this account"}`);
  if (context.capital) parts.push(`in ${CAPITAL_KIND_LABELS[context.capital]} accounts`);
  const status = context.view === "log" ? context.status : null;
  const market = context.market ? marketLabel(context.market) : null;
  const subject = [status, market].filter(Boolean).join(" ");
  const where = parts.join(" ");
  let range = "";
  if (context.from && context.to) range = ` between ${dayText(context.from)} and ${dayText(context.to)}`;
  else if (context.from) range = ` from ${dayText(context.from)}`;
  else if (context.to) range = ` up to ${dayText(context.to)}`;
  const noun = context.view === "open" ? "open positions" : context.view === "closed" ? "closed positions" : "trades";
  const lead = subject ? `No ${subject} ${noun}` : `No ${noun}`;
  return `${lead}${where ? ` ${where}` : ""}${range} match.`;
}

function EmptyBlock({ view, filtered, context, accounts, onClear }: { view: View; filtered: boolean; context: TradePageView["context"]; accounts: { id: string; name: string }[]; onClear: () => void }) {
  const account = context.account;
  let title: string;
  let description: string;
  let action: React.ReactNode = null;
  if (filtered) {
    title = "Nothing matches these filters";
    description = filteredDescription(context, accounts);
    action = <Button variant="secondary" size="md" onClick={onClear}>Clear filters</Button>;
  } else if (view === "open") {
    title = "No open positions";
    description = "Every recorded position is flat.";
  } else if (view === "closed") {
    title = "No closed positions";
    description = "Trades you close will be listed here.";
  } else {
    title = "No trades yet";
    description = "Import a broker export or record a trade by hand, and it will be listed here.";
    action = (
      <div className="flex flex-wrap items-center gap-3">
        <ButtonLink href="/app/trades/import" variant="secondary" size="md">Import trades</ButtonLink>
        <ButtonLink href={newTradeHref(account)} variant="primary" size="md">Add trade</ButtonLink>
      </div>
    );
  }
  return (
    <div className="max-md:border-line px-6 py-14 max-md:rounded-2xl max-md:border sm:px-10">
      <p className="text-title">{title}</p>
      <p className="text-muted mt-3 max-w-prose text-small">{description}</p>
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}
