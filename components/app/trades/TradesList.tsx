"use client";

import { quantityUnitFor } from "@/lib/trading/execution-language";

import Link from "next/link";

import { newTradeHref } from "@/app/app/trades/trades-loading";
import { cn } from "@/lib/cn";
import { CAPITAL_KIND_LABELS } from "@/lib/trading/accounts";
import type { TradeRowView, TradePageView } from "@/lib/trading/trades-presentation";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { TradesFilters, TradesViewTabs, activeFilterCount, rawFilterParams } from "@/components/app/trades/TradesFilters";
import { TradesPager } from "@/components/app/trades/TradesPager";
import { TradesFirstRun } from "@/components/app/trades/TradesFirstRun";
import { OpenPositionsNote } from "@/components/app/trades/TradesStates";
import { glass } from "@/components/app/trades/glass";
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
                <PnlFigure value={row.net} className="text-[0.9375rem] font-semibold" />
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
            { key: "realized", header: "Realized to date", show: "always", align: "right", cell: (row) => <PnlFigure value={row.net} className="text-[0.9375rem] font-semibold whitespace-nowrap" /> },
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
            { key: "net", header: "Net P&L", show: "always", align: "right", cell: (row) => <PnlFigure value={row.net} className="text-[0.9375rem] font-semibold whitespace-nowrap" /> },
          ];
  /* The ledger groups rows under their day, so the day is a heading, not a column. */
  const ledger = columns.filter((column) => !DAY_KEYS.has(column.key));
  return accountScoped ? ledger.filter((column) => column.key !== "account") : ledger;
}

const DAY_KEYS = new Set(["day", "opened", "closed"]);

/** Rows in list order, cut into runs that share a trading day. */
function byDay(rows: TradeRowView[]): { day: string; rows: TradeRowView[] }[] {
  const groups: { day: string; rows: TradeRowView[] }[] = [];
  for (const row of rows) {
    const last = groups.at(-1);
    if (last && last.day === row.tradingDay) last.rows.push(row);
    else groups.push({ day: row.tradingDay, rows: [row] });
  }
  return groups;
}

function weekday(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  if (!year || !month || !date) return "";
  return new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, date)));
}

/** A day's heading in the ledger: the date large, the weekday and how many trades beside it. */
function DayHeading({ day, count, view }: { day: string; count: number; view: View }) {
  const noun = view === "open" ? (count === 1 ? "position opened" : "positions opened") : view === "closed" ? (count === 1 ? "position closed" : "positions closed") : count === 1 ? "trade" : "trades";
  return (
    <div className="flex items-baseline gap-3">
      <span className="text-text text-[0.9375rem] font-semibold tracking-[-0.01em] tabular-nums">{dayText(day)}</span>
      <span className="text-faint text-[0.75rem]">{weekday(day)} · {count} {noun}</span>
    </div>
  );
}

const ROW_FOCUS = "focus:outline-none focus:bg-surface-raised/50 focus:shadow-[inset_2px_0_0_var(--color-accent)]";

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
  /* The whole log is empty with nothing narrowing it: this trader has not recorded a trade yet. */
  const firstRun = view === "log" && rows.length === 0 && !filtered && !rangeInverted && !page.previousHref;

  const clearAll = () =>
    onApplyFilters(rawFilterParams(context, { account: "", capital: "", market: "", status: "", from: "", to: "" }));

  const symbol = (row: TradeRowView) => (
    <div className="min-w-0">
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
    </div>
  );

  const rowLabel = (row: TradeRowView) => `Select ${row.symbol} trade from ${dayText(row.tradingDay)}`;

  return (
    <div ref={containerRef} aria-busy={pending} className="pb-8">
      <TradesViewTabs context={context} onLinkClick={onLinkClick} />
      {/* No trades at all yet: the first-run screen stands in for the filters and the ledger. */}
      {firstRun ? (
        <div className="mt-8">
          <TradesFirstRun variant="no-trades" addTradeHref={newTradeHref(context.account)} importHref="/app/trades/import" />
        </div>
      ) : (
      <>
      {/* Desktop: the filters stand as a rail on the left and the ledger takes the rest of the width. */}
      <div className="xl:grid xl:grid-cols-[15rem_minmax(0,1fr)] xl:items-start xl:gap-8 2xl:grid-cols-[16.5rem_minmax(0,1fr)] 2xl:gap-10">
      <div className="xl:sticky xl:top-6">
        <TradesFilters context={context} accounts={accounts} onApplyFilters={onApplyFilters} hideClear={rows.length === 0 && filtered && !rangeInverted} />
      </div>
      <div className="min-w-0 xl:pt-5 xl:[&>*:first-child]:mt-0">

      {view === "open" ? <OpenPositionsNote /> : null}

      {/* The summary describes the same scope as the table, so it leads the page and dims with it while a new scope loads. */}
      {props.summary ? (
        <div inert={pending} className={cn("transition-opacity duration-150", pending && "opacity-60 delay-150")}>
          {props.summary}
        </div>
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
          glass.panel, "relative mt-6 transition-opacity duration-150 md:overflow-hidden",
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
              <thead className="border-line border-b">
                <tr>
                  <th scope="col" className="w-12 p-0">
                    <label className="flex h-11 w-12 cursor-pointer items-center justify-center pl-1">
                      <span className="sr-only">Select all trades on this page</span>
                      <Checkbox
                        checked={allSelected}
                        ref={(element) => { if (element) element.indeterminate = someSelected; }}
                        onChange={() => (allSelected ? onClearSelection() : onSelectPage())}
                      />
                    </label>
                  </th>
                  <th scope="col" className="label text-faint py-3 pr-3 pl-1 font-normal">Symbol</th>
                  {columns.map((column) => <Header key={column.key} column={column} />)}
                </tr>
              </thead>
              {byDay(rows).map((group) => (
              <tbody key={group.day} className="border-line border-t first:border-t-0">
                <tr>
                  <th scope="rowgroup" colSpan={99} className="bg-bg/30 px-5 pt-5 pb-2.5 text-left font-normal">
                    <DayHeading day={group.day} count={group.rows.length} view={view} />
                  </th>
                </tr>
                {group.rows.map((row) => {
                  const isSelected = selected.has(row.id);
                  return (
                    <tr
                      key={row.id}
                      data-trade-id={row.id}
                      tabIndex={-1}
                      onClick={(event) => onRowClick(event, row)}
                      className={cn("group border-line ease-out-soft cursor-pointer border-t transition-colors duration-150 first:border-t-0", ROW_FOCUS, isSelected ? "bg-accent/[0.06]" : "hover:bg-surface-raised/40")}
                    >
                      <td className="relative w-12 p-0">
                        {/* The trade's direction as a rail down its left edge: emerald long, red short. */}
                        <span aria-hidden="true" className={cn("absolute inset-y-2.5 left-0 w-[3px] rounded-r-full", row.direction === "long" ? "bg-accent/70" : "bg-error/70")} />
                        <label className="flex h-full min-h-16 w-12 cursor-pointer items-center justify-center pl-1">
                          <span className="sr-only">{rowLabel(row)}</span>
                          <Checkbox checked={isSelected} onChange={(event) => onToggle(row.id, event.target.checked)} />
                        </label>
                      </td>
                      <td className="py-3 pr-3 pl-1 align-middle">{symbol(row)}</td>
                      {columns.map((column) => (
                        <td key={column.key} className={cn("px-3 py-3.5 align-middle last:pr-5", column.align === "right" && "text-right", SHOW_CLASS[column.show])}>
                          {column.cell(row)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
              ))}
            </table>
            </div>

            {/* Phones: stacked rows, not squeezed columns. */}
            <div className="space-y-6 md:hidden">
            {byDay(rows).map((group) => (
            <section key={group.day} aria-label={dayText(group.day)}>
            <DayHeading day={group.day} count={group.rows.length} view={view} />
            <ul className="mt-2.5 space-y-2.5">
                {group.rows.map((row) => {
                  const isSelected = selected.has(row.id);
                  return (
                    <li
                      key={row.id}
                      data-trade-id={row.id}
                      tabIndex={-1}
                      onClick={(event) => onRowClick(event, row)}
                      className={cn(glass.phoneTile, "relative ease-out-soft cursor-pointer overflow-hidden py-3 pr-4 pl-1 transition-colors duration-150", ROW_FOCUS, isSelected && "bg-accent/[0.06]")}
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
                          <PnlFigure value={row.net} className="font-semibold" />
                          {row.status === "open" ? <div className={SECOND}>Realized to date</div> : null}
                        </div>
                      </div>
                      <p className={cn(SECOND, "line-clamp-2 pl-11")}>
                          {!accountScoped ? `${row.account.name} · ` : ""}
                        {`${sizeText(row)} @ ${priceText(row.entryBasis, row.market)}`}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </section>
            ))}
            </div>

            <TradesPager page={page} onApplyFilters={onApplyFilters} onLinkClick={onLinkClick} count={count} className="md:border-line max-md:mt-3 max-md:px-0 md:border-t md:px-5" />
          </>
        )}
      </div>

      </div>
      </div>
      </>
      )}
    </div>
  );
}

function Header({ column, className }: { column: Column; className?: string }) {
  return (
    <th scope="col" className={cn("label text-faint px-3 py-3 font-normal whitespace-nowrap last:pr-5", column.align === "right" && "text-right", SHOW_CLASS[column.show], className)}>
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
    <div className={cn(glass.phoneTile, "px-6 py-14 sm:px-10")}>
      <p className="text-title">{title}</p>
      <p className="text-muted mt-3 max-w-prose text-small">{description}</p>
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}
