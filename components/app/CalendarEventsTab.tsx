"use client";

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import {
  BarChart3,
  CalendarClock,
  CalendarDays,
  Clock,
  Globe,
  LineChart,
  MoreHorizontal,
  Pencil,
  ExternalLink,
  LineChart as TradesIcon,
  Plus,
  Search,
  User,
  X,
} from "lucide-react";

import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { EmptyState } from "@/components/ui/EmptyState";
import { ConfirmDelete } from "@/components/app/ConfirmDelete";
import { CalendarLayout, type CalendarTabLink } from "@/components/app/CalendarLayout";
import { CalendarToolbar, type CalendarToolbarLinks } from "@/components/app/CalendarToolbar";
import {
  addEventAction,
  addNoteAction,
  deleteEventAction,
  deleteNoteAction,
  editEventAction,
} from "@/app/app/calendar/actions";
import {
  EVENT_CATEGORIES,
  EVENT_CATEGORY_LABELS,
  EVENT_IMPORTANCE,
  EVENT_IMPORTANCE_LABELS,
  type CalendarEvent,
  type CalendarNote,
  type EventCategory,
  type EventImportance,
} from "@/lib/trading/calendar-entries";

/**
 * The Events tab: the dates this trader decided to mark.
 *
 * ─── These are the trader's events, not the market's ───────────────────────────────
 *
 * The reference shows a populated economic calendar arriving from somewhere. Vertsai has
 * no such source, and inventing the rows would put figures on the screen that no one can
 * stand behind. So what this builds is the half that is genuinely ours: events a trader
 * creates, stored against their own uid and account, shown on their own days. The model
 * carries a category and an importance precisely so a fetched feed can later be written
 * into the same shape without migrating anything a trader typed by hand.
 *
 * ─── An event belongs to the calendar it was written on ────────────────────────────
 *
 * There is no account picker here, and that is the design rather than an omission. The
 * account is whichever one the Calendar is currently showing, carried as a hidden field and
 * proved on the server; a second control would let a trader file an event against an
 * account they are not looking at, which is a mistake with no upside. Editing an event
 * never sends an account at all, so an edit cannot move one.
 *
 * ─── View details, in place ────────────────────────────────────────────────────────
 *
 * Selecting a row swaps the rail for an inspector rather than navigating: the table stays
 * where it was, the row it belongs to stays highlighted, and closing returns the rail to
 * the month summary and the add form. That keeps "look at this one" from costing the
 * trader their scroll position, their filters and their place in the month.
 *
 * Edit and delete live in that panel rather than in every row. The table's job is to let a
 * trader find an event; two icon buttons on each of forty rows is chrome competing with
 * the content, and destructive ones at that. They are one click away, next to the event
 * they act on, with the full record visible.
 *
 * ─── What the panel shows, and what it refuses to ──────────────────────────────────
 *
 * Only fields a Vertsai event actually has: its title, date, time, category, markets, its
 * importance, and the notes the trader typed. The reference also shows a source, a
 * previous/forecast/actual triplet, a description and an outbound link — Vertsai stores
 * none of those, and rendering placeholders where a released figure belongs would be
 * inventing market data. Each section here is conditional on the field existing, so an
 * event with nothing but a name shows a panel with nothing but a name.
 *
 * ─── Why the filters are client-side ───────────────────────────────────────────────
 *
 * The month is already in memory — the page reads it once, account-scoped, for the whole
 * tab. Narrowing what is already here costs nothing and needs no query; pushing category,
 * market and search into Firestore would mean new composite indexes and a round trip per
 * keystroke to filter a list that is usually a few dozen rows. If a month ever grows past
 * what one read can hold, the page already says so rather than quietly truncating, and
 * that is the signal to move this server-side — not before.
 */

const CATEGORY_ICONS: Record<EventCategory, typeof Globe> = {
  economic: Globe,
  earnings: BarChart3,
  market: LineChart,
  personal: User,
  other: MoreHorizontal,
};

const IMPORTANCE_COLOR: Record<EventImportance, string> = {
  high: "var(--color-error)",
  medium: "var(--color-caution)",
  low: "var(--calendar-flat)",
};

const ALL = "all";

/** The minimum a panel needs to show a trade. Never stored on the event. */
export interface LinkedTrade {
  id: string;
  tradingDay: string;
  symbol: string;
  accountId: string;
}

export function CalendarEventsTab({
  events,
  accountId,
  defaultDate,
  monthLabel,
  tabs,
  toolbarLinks,
  selectedEvent,
  selectedEventNotes,
  selectedEventTrades,
  linkableTrades,
  detailsHrefs,
  closeDetailsHref,
}: {
  events: readonly CalendarEvent[];
  /** The account this calendar is showing. New events are written against it. */
  accountId: string;
  defaultDate: string;
  monthLabel: string;
  tabs: readonly CalendarTabLink[];
  toolbarLinks: CalendarToolbarLinks;
  /**
   * The event the inspector is open on, already resolved by the page against this
   * account's own month. Null when the panel is closed.
   */
  selectedEvent: CalendarEvent | null;
  /** Notes written against the selected event, from this account's own month. */
  selectedEventNotes: readonly CalendarNote[];
  /** The selected event's linked trades, as they currently stand. */
  selectedEventTrades: readonly LinkedTrade[];
  /** This month's trades on this account — the choices offered when linking. */
  linkableTrades: readonly LinkedTrade[];
  /**
   * One link per event, built by the page.
   *
   * A record rather than a function because this is a client component and a function
   * cannot cross that boundary — the same reason the toolbar's links arrive already built.
   */
  detailsHrefs: Readonly<Record<string, string>>;
  closeDetailsHref: string;
}) {
  const [category, setCategory] = useState<string>(ALL);
  const [market, setMarket] = useState<string>(ALL);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(false);

  /* The markets actually named by this month's events — never a fixed list of guesses. */
  const markets = useMemo(() => {
    const found = new Set<string>();
    for (const event of events) {
      for (const token of splitMarkets(event.markets)) found.add(token);
    }
    return [...found].sort((a, b) => a.localeCompare(b));
  }, [events]);

  const needle = query.trim().toLowerCase();
  const visible = events.filter((event) => {
    if (category !== ALL && event.category !== category) return false;
    if (market !== ALL && !splitMarkets(event.markets).includes(market)) return false;
    if (needle && !`${event.title} ${event.notes ?? ""}`.toLowerCase().includes(needle)) {
      return false;
    }
    return true;
  });

  const filtered = category !== ALL || market !== ALL || needle !== "";

  const byDay = visible.reduce<Map<string, CalendarEvent[]>>((days, event) => {
    const list = days.get(event.date);
    if (list) list.push(event);
    else days.set(event.date, [event]);
    return days;
  }, new Map());

  return (
    <CalendarLayout
      tabs={tabs}
      activeTab="events"
      toolbar={
        <CalendarToolbar links={toolbarLinks}>
          <FilterSelect
            label="Category"
            value={category}
            onChange={setCategory}
            allLabel="All Categories"
            options={EVENT_CATEGORIES.map((id) => ({
              value: id,
              label: EVENT_CATEGORY_LABELS[id],
            }))}
          />
          <FilterSelect
            label="Market"
            value={market}
            onChange={setMarket}
            allLabel="All Markets"
            options={markets.map((name) => ({ value: name, label: name }))}
          />
          <label className="relative">
            <span className="sr-only">Search events</span>
            <Search
              className="text-faint pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search events…"
              className="border-line-strong bg-surface text-text placeholder:text-faint focus-visible:border-accent h-9 w-full rounded-lg border pl-9 text-[0.875rem] outline-none sm:w-52"
            />
          </label>
        </CalendarToolbar>
      }
      rail={
        /*
         * While the inspector is open the rail is gone entirely, as the approved design
         * shows: the month summary and the add form are what the trader was doing before
         * they asked about one event, and leaving them beside the panel would be two
         * contexts competing for the same edge of the screen.
         */
        selectedEvent ? undefined : (
          <>
            <MonthSummary events={events} monthLabel={monthLabel} />
            <AddEvent accountId={accountId} defaultDate={defaultDate} />
          </>
        )
      }
    >
      <div className="border-line bg-surface/40 overflow-hidden rounded-2xl border">
        {events.length === 0 ? (
          <div className="p-8">
            <EmptyState
              icon={CalendarClock}
              title="No events this month"
              description="Mark the dates that matter — a release you trade around, an earnings print, a day you are away. They appear on the calendar and beside the day you select."
            />
          </div>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center gap-3 p-10 text-center">
            <p className="text-muted text-[0.875rem]">
              None of this month&rsquo;s events match these filters.
            </p>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setCategory(ALL);
                setMarket(ALL);
                setQuery("");
              }}
            >
              Clear filters
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            {/*
             * Fixed layout, so the declared column widths are honoured and the long cells
             * actually truncate: in an auto-layout table a wide Market(s) value simply
             * pushes the row past its container, which is what made this scroll beside the
             * inspector. The min-width keeps it readable on a narrow screen, where the
             * container scrolls it instead.
             */}
            <table className="w-full min-w-[44rem] table-fixed text-left text-[0.875rem]">
              <thead className="border-line text-muted border-b">
                <tr>
                  <Th className="w-[5rem]">Date</Th>
                  <Th className="w-[4.5rem]">Time</Th>
                  <Th className="w-[5.5rem]">Impact</Th>
                  <Th>Event</Th>
                  <Th className="w-[6rem]">Category</Th>
                  <Th className="w-[7.5rem]">Market(s)</Th>
                  <Th className="w-[6.5rem] text-right">
                    <span className="sr-only">Actions</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {[...byDay.entries()].map(([date, list]) => (
                  <DayRows
                    key={date}
                    date={date}
                    events={list}
                    selectedId={selectedEvent?.id ?? null}
                    detailsHrefs={detailsHrefs}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {filtered && visible.length > 0 ? (
        <p className="text-faint mt-2 px-1 text-[0.75rem]">
          Showing {visible.length} of {events.length} {events.length === 1 ? "event" : "events"}{" "}
          this month.
        </p>
      ) : null}

      {selectedEvent ? (
        <EventDetails
          event={selectedEvent}
          notes={selectedEventNotes}
          trades={selectedEventTrades}
          linkableTrades={linkableTrades}
          accountId={accountId}
          editing={editing}
          defaultDate={defaultDate}
          closeHref={closeDetailsHref}
          onEdit={() => setEditing(true)}
          onDoneEditing={() => setEditing(false)}
        />
      ) : null}
    </CalendarLayout>
  );
}

/** "USD, Indices" → ["USD", "Indices"]. Free text the trader typed, never parsed further. */
function splitMarkets(markets: string | null): string[] {
  if (!markets) return [];
  return markets
    .split(",")
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
}

function Th({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <th scope="col" className={cn("px-3 py-2 font-medium", className)}>
      {children}
    </th>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  allLabel,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  allLabel: string;
  options: readonly { value: string; label: string }[];
}) {
  return (
    <label>
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={options.length === 0}
        className="border-line-strong bg-surface text-text focus-visible:border-accent h-9 rounded-lg border px-3 text-[0.875rem] outline-none disabled:opacity-45"
      >
        <option value={ALL}>{allLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/* ────────────────────────────────────────────────────────────────── the table ───── */

function DayRows({
  date,
  events,
  selectedId,
  detailsHrefs,
}: {
  date: string;
  events: readonly CalendarEvent[];
  selectedId: string | null;
  detailsHrefs: Readonly<Record<string, string>>;
}) {
  const at = new Date(`${date}T00:00:00Z`);
  const band = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(at);
  const short = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(at);

  return (
    <>
      <tr className="bg-surface-raised/50">
        <th scope="colgroup" colSpan={7} className="text-text px-3 py-2 text-left font-medium">
          {band}
        </th>
      </tr>

      {events.map((event) => {
        const active = event.id === selectedId;
        return (
          <tr
            key={event.id}
            aria-selected={active}
            className={cn(
              "border-line border-b last:border-b-0",
              active ? "bg-selected border-l-accent border-l-2" : "hover:bg-surface",
            )}
          >
            <td className="text-muted px-3 py-2 whitespace-nowrap tabular-nums">{short}</td>
            <td className="text-muted px-3 py-2 whitespace-nowrap tabular-nums">
              {event.time ?? "All day"}
            </td>
            <td className="px-3 py-2">
              <span className="text-muted inline-flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full"
                  style={{ background: IMPORTANCE_COLOR[event.importance] }}
                />
                {EVENT_IMPORTANCE_LABELS[event.importance]}
              </span>
            </td>
            <td className="text-text px-3 py-2">
              <span className="flex items-start gap-2">
                <CategoryIcon category={event.category} />
                <span className="min-w-0 truncate">{event.title}</span>
              </span>
            </td>
            <td className="text-muted px-3 py-2 whitespace-nowrap">
              {EVENT_CATEGORY_LABELS[event.category]}
            </td>
            <td className="text-muted truncate px-3 py-2">{event.markets ?? "—"}</td>
            <td className="px-3 py-1.5 text-right">
              <Link
                href={detailsHrefs[event.id] ?? "#"}
                scroll={false}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "border-line-strong text-text ease-out-soft inline-flex h-7 items-center rounded-lg border px-2.5 text-[0.75rem] whitespace-nowrap transition-colors duration-150",
                  active ? "border-accent text-accent" : "hover:bg-surface-raised",
                )}
              >
                View details
              </Link>
            </td>
          </tr>
        );
      })}
    </>
  );
}

function CategoryIcon({ category }: { category: EventCategory }) {
  const Icon = CATEGORY_ICONS[category];
  return <Icon className="text-faint mt-0.5 size-4 shrink-0" aria-hidden="true" />;
}

/* ──────────────────────────────────────────────────────── the event inspector ───── */

/**
 * One event, in full, in a panel attached to the side of the application.
 *
 * ─── Why this is not another card in the rail ──────────────────────────────────────
 *
 * Because it is not more context beside the table — it is the thing the trader is now
 * reading. The approved design makes that structural: the panel runs the full height of
 * the viewport, squared off against its right edge, and the page narrows to give it room
 * rather than the panel floating over what it covers. A card in the rail would inherit the
 * rail's width and its top, and would be a footnote to a table the trader has stopped
 * looking at.
 *
 * It is fixed to the viewport at xl and above, where there is room for two columns; below
 * that it is an ordinary block at the end of the flow, because a fixed panel on a phone is
 * a panel covering the only column there is.
 *
 * ─── What it shows, and what it will not invent ────────────────────────────────────
 *
 * Only fields a Vertsai event actually has. The reference additionally shows a source and
 * an Actual/Forecast/Previous triplet; the product stores neither, and a released figure
 * is the last thing to render a placeholder for, so those sections are absent rather than
 * empty. Every section present is conditional on its field holding something.
 */
function EventDetails({
  event,
  notes,
  trades,
  linkableTrades,
  accountId,
  editing,
  defaultDate,
  closeHref,
  onEdit,
  onDoneEditing,
}: {
  event: CalendarEvent;
  notes: readonly CalendarNote[];
  trades: readonly LinkedTrade[];
  linkableTrades: readonly LinkedTrade[];
  accountId: string;
  editing: boolean;
  defaultDate: string;
  closeHref: string;
  onEdit: () => void;
  onDoneEditing: () => void;
}) {
  const [pane, setPane] = useState<"notes" | "trades">("notes");
  const [adding, setAdding] = useState(false);
  const Icon = CATEGORY_ICONS[event.category];
  const dayLabel = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${event.date}T00:00:00Z`));

  return (
    <aside
      aria-label="Event details"
      className={cn(
        "border-line bg-surface mt-6 flex flex-col overflow-hidden rounded-2xl border",
        "xl:fixed xl:inset-y-0 xl:right-0 xl:z-30 xl:mt-0 xl:w-[27rem] xl:rounded-none xl:border-y-0 xl:border-r-0",
      )}
    >
      <header className="border-line flex shrink-0 items-center justify-between gap-3 border-b px-5 py-4">
        <h2 className="text-text text-[1.125rem] font-semibold">Event details</h2>
        <Link
          href={closeHref}
          scroll={false}
          aria-label="Close event details"
          className="text-faint hover:text-text ease-out-soft inline-flex size-8 items-center justify-center rounded-lg transition-colors duration-150"
        >
          <X className="size-5" aria-hidden="true" />
        </Link>
      </header>

      {/* The panel scrolls, not the page: a long description must not lengthen the month. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {editing ? (
          <EventForm
            event={event}
            defaultDate={defaultDate}
            linkableTrades={linkableTrades}
            linkedTrades={trades}
            onDone={onDoneEditing}
          />
        ) : (
          <>
            <div className="flex items-start gap-3">
              <span className="bg-surface-raised text-muted inline-flex size-10 shrink-0 items-center justify-center rounded-xl">
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <h3 className="text-text min-w-0 flex-1 text-[1.0625rem] leading-snug font-semibold break-words">
                {event.title}
              </h3>
              <ImpactBadge importance={event.importance} />
            </div>

            <div className="text-muted mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[0.875rem]">
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="text-faint size-4" aria-hidden="true" />
                {dayLabel}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="text-faint size-4" aria-hidden="true" />
                {event.time ?? "All day"}
              </span>
            </div>

            <dl className="border-line mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t pt-4 text-[0.875rem]">
              <Detail label="Category">
                <span className="inline-flex items-center gap-1.5">
                  <Icon className="text-faint size-4 shrink-0" aria-hidden="true" />
                  {EVENT_CATEGORY_LABELS[event.category]}
                </span>
              </Detail>
              {event.markets ? (
                <Detail label="Market(s) affected">
                  <span className="inline-flex items-center gap-1.5">
                    <BarChart3 className="text-faint size-4 shrink-0" aria-hidden="true" />
                    {event.markets}
                  </span>
                </Detail>
              ) : null}
            </dl>

            {event.description ? (
              <section className="mt-5">
                <h4 className="text-text text-[0.9375rem] font-semibold">Event description</h4>
                <p className="text-muted mt-2 text-[0.875rem] leading-relaxed break-words whitespace-pre-line">
                  {event.description}
                </p>
              </section>
            ) : null}

            {/*
             * A destination the product does not control: opened in its own tab with the
             * opener severed, and shown by host so the trader can see where it goes before
             * they go there. The scheme was proved http or https on the way in and again on
             * the way out of storage.
             */}
            {event.link ? (
              <a
                href={event.link}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="text-accent ease-out-soft mt-3 inline-flex max-w-full items-center gap-1.5 text-[0.875rem] hover:underline"
              >
                <span className="truncate">View on {hostOf(event.link)}</span>
                <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
              </a>
            ) : null}

            {/*
             * The event's own older free-text field, kept because events written before
             * notes could point at an event still carry it. New observations go in the
             * notes below, which are records in their own right.
             */}
            {event.notes ? (
              <section className="border-line mt-5 border-t pt-4">
                <h4 className="text-text text-[0.9375rem] font-semibold">Event note</h4>
                <p className="text-muted mt-2 text-[0.875rem] leading-relaxed break-words whitespace-pre-line">
                  {event.notes}
                </p>
              </section>
            ) : null}

            <section className="border-line mt-5 border-t pt-4">
              <div className="flex items-center gap-4" role="tablist" aria-label="Event context">
                <PaneTab
                  active={pane === "notes"}
                  onClick={() => setPane("notes")}
                  label={`My notes (${notes.length})`}
                />
                <PaneTab
                  active={pane === "trades"}
                  onClick={() => setPane("trades")}
                  label={`Related trades (${trades.length})`}
                />
              </div>

              {pane === "notes" ? (
                <div className="mt-3">
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      variant={adding ? "secondary" : "accent-subtle"}
                      onClick={() => setAdding((open) => !open)}
                    >
                      {adding ? (
                        "Cancel"
                      ) : (
                        <>
                          <Plus className="size-3.5" aria-hidden="true" />
                          Add note
                        </>
                      )}
                    </Button>
                  </div>

                  {adding ? (
                    <AddEventNote
                      accountId={accountId}
                      eventId={event.id}
                      date={event.date}
                      onDone={() => setAdding(false)}
                    />
                  ) : null}

                  {notes.length > 0 ? (
                    <ul className="mt-3 flex flex-col gap-2">
                      {notes.map((note) => (
                        <li
                          key={note.id}
                          className="bg-surface-raised flex items-start gap-2.5 rounded-xl px-3 py-2.5"
                        >
                          <span
                            aria-hidden="true"
                            className="mt-1.5 size-2 shrink-0 rounded-full"
                            style={{ background: "var(--calendar-note)" }}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-faint text-[0.75rem]">{writtenAt(note.createdAt)}</p>
                            <p className="text-text mt-1 text-[0.875rem] leading-relaxed break-words whitespace-pre-line">
                              {note.body}
                            </p>
                          </div>
                          <ConfirmDelete
                            action={deleteNoteAction}
                            idName="noteId"
                            id={note.id}
                            label="Delete note"
                            question="Delete this note?"
                            consequence="This will remove the note from your Calendar. The event is not affected."
                          />
                        </li>
                      ))}
                    </ul>
                  ) : adding ? null : (
                    <p className="text-faint mt-3 text-[0.875rem]">
                      Nothing written about this event yet.
                    </p>
                  )}
                </div>
              ) : (
                <div className="mt-3">
                  {trades.length > 0 ? (
                    <ul className="flex flex-col gap-2">
                      {trades.map((trade) => (
                        <li key={trade.id}>
                          <Link
                            href={`/app/trades/${trade.id}`}
                            className="bg-surface-raised hover:bg-selected ease-out-soft flex items-center gap-2.5 rounded-xl px-3 py-2.5 transition-colors duration-150"
                          >
                            <TradesIcon className="text-faint size-4 shrink-0" aria-hidden="true" />
                            <span className="text-text min-w-0 flex-1 truncate text-[0.875rem]">
                              {trade.symbol}
                            </span>
                            <span className="text-faint shrink-0 text-[0.75rem] tabular-nums">
                              {trade.tradingDay}
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  {/*
                   * Links whose trade no longer resolves. Reported rather than hidden: the
                   * event still names them, and silently dropping one would make a deleted
                   * trade look like a link the trader never made.
                   */}
                  {event.tradeIds.length > trades.length ? (
                    <p className="text-faint mt-2 text-[0.8125rem]">
                      {event.tradeIds.length - trades.length} linked{" "}
                      {event.tradeIds.length - trades.length === 1 ? "trade is" : "trades are"} no
                      longer available.
                    </p>
                  ) : null}

                  {event.tradeIds.length === 0 ? (
                    <p className="text-faint text-[0.875rem]">
                      No trades linked to this event yet. Use Edit event to link this month&rsquo;s
                      trades.
                    </p>
                  ) : null}
                </div>
              )}
            </section>

            {/*
             * Destructive, and therefore neither of the two actions at the foot of the
             * panel: it sits at the end of the content, labelled, behind a confirmation.
             */}
            <section className="border-line mt-5 flex items-center justify-between gap-3 border-t pt-4">
              <p className="text-faint text-[0.8125rem]">Remove this event from your Calendar.</p>
              <ConfirmDelete
                action={deleteEventAction}
                idName="eventId"
                id={event.id}
                label={`Delete ${event.title}`}
                question="Delete this event?"
                consequence="This will remove this event from your Calendar. Notes written about it are kept."
              />
            </section>
          </>
        )}
      </div>

      {editing ? null : (
        <footer className="border-line flex shrink-0 items-center gap-2 border-t px-5 py-4">
          <Button
            type="button"
            size="sm"
            onClick={() => setPane("trades")}
            className="flex-1"
          >
            <TradesIcon className="size-3.5" aria-hidden="true" />
            View related trades
          </Button>
          <Button type="button" variant="primary" size="sm" onClick={onEdit} className="flex-1">
            <Pencil className="size-3.5" aria-hidden="true" />
            Edit event
          </Button>
        </footer>
      )}
    </aside>
  );
}

/**
 * Which trades this event is about.
 *
 * The choices are this month's trades on this account — the only ones the page has read,
 * and the only ones the server will accept. Links to trades outside the month are kept
 * checked so that editing an event does not quietly drop them, and one whose trade no
 * longer resolves says so rather than disappearing.
 */
function TradeLinks({
  event,
  linkableTrades,
  linkedTrades,
}: {
  event: CalendarEvent;
  linkableTrades: readonly LinkedTrade[];
  linkedTrades: readonly LinkedTrade[];
}) {
  const offered = new Set(linkableTrades.map((trade) => trade.id));
  const linked = new Set(event.tradeIds);
  const resolved = new Map(linkedTrades.map((trade) => [trade.id, trade]));
  const outsideMonth = event.tradeIds.filter((id) => !offered.has(id));

  return (
    <fieldset>
      <legend className="text-muted mb-1.5 text-[0.8125rem]">
        Related trades <span className="text-faint">(optional)</span>
      </legend>

      {linkableTrades.length === 0 && outsideMonth.length === 0 ? (
        <p className="text-faint text-[0.8125rem]">No trades in this month to link to.</p>
      ) : (
        <div className="border-line-strong max-h-40 overflow-y-auto rounded-lg border">
          {linkableTrades.map((trade) => (
            <label
              key={trade.id}
              className="hover:bg-surface-raised flex cursor-pointer items-center gap-2.5 px-3 py-2 text-[0.8125rem]"
            >
              <input
                type="checkbox"
                name="tradeIds"
                value={trade.id}
                defaultChecked={linked.has(trade.id)}
                className="accent-accent size-4"
              />
              <span className="text-text">{trade.symbol}</span>
              <span className="text-faint ml-auto tabular-nums">{trade.tradingDay}</span>
            </label>
          ))}

          {outsideMonth.map((tradeId) => {
            const trade = resolved.get(tradeId);
            return (
              <label
                key={tradeId}
                className="hover:bg-surface-raised flex cursor-pointer items-center gap-2.5 px-3 py-2 text-[0.8125rem]"
              >
                <input
                  type="checkbox"
                  name="tradeIds"
                  value={tradeId}
                  defaultChecked
                  className="accent-accent size-4"
                />
                <span className={trade ? "text-text" : "text-faint italic"}>
                  {trade?.symbol ?? "Linked trade unavailable"}
                </span>
                {trade ? (
                  <span className="text-faint ml-auto tabular-nums">{trade.tradingDay}</span>
                ) : null}
              </label>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}

function PaneTab({
  active,
  onClick,
  label,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "ease-out-soft -mb-px border-b-2 pb-2 text-[0.875rem] transition-colors duration-150",
        active ? "border-accent text-text" : "text-muted hover:text-text border-transparent",
      )}
    >
      {label}
    </button>
  );
}

/**
 * A note written from the event's own panel.
 *
 * It reuses addNoteAction — there is one place a note is created — and carries the account
 * and the event as hidden fields, both of which the server proves. The date defaults to the
 * event's own, which is what makes the note land on the day it is about without asking.
 */
function AddEventNote({
  accountId,
  eventId,
  date,
  onDone,
}: {
  accountId: string;
  eventId: string;
  date: string;
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState(addNoteAction, {});

  return (
    <form action={formAction} className="border-line mt-3 rounded-xl border p-3">
      <input type="hidden" name="accountId" value={accountId} />
      <input type="hidden" name="eventId" value={eventId} />
      <input type="hidden" name="date" value={date} />

      <label htmlFor="event-note-body" className="sr-only">
        Note
      </label>
      <textarea
        id="event-note-body"
        name="body"
        rows={3}
        required
        maxLength={2000}
        placeholder="What you noticed about this event"
        className="border-line-strong bg-bg text-text placeholder:text-faint focus-visible:border-accent w-full rounded-lg border px-3 py-2 text-[0.875rem] outline-none"
      />

      {state.error ? (
        <p role="alert" className="text-error mt-2 text-[0.8125rem]">
          {state.error}
        </p>
      ) : null}

      <div className="mt-2 flex items-center gap-2">
        <Button type="submit" variant="primary" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save note"}
        </Button>
        <Button type="button" size="sm" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** When a note was written, for the line above its body. */
function writtenAt(instant: string): string {
  const at = new Date(instant);
  return Number.isNaN(at.getTime())
    ? ""
    : new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(at);
}

/** The host of a stored link, for a label that says where it goes. */
function hostOf(link: string): string {
  try {
    return new URL(link).host.replace(/^www\./u, "");
  } catch {
    return "this link";
  }
}

function Detail({
  label,
  wide,
  children,
}: {
  label: string;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("min-w-0", wide && "col-span-2")}>
      <dt className="text-faint text-[0.75rem]">{label}</dt>
      <dd className="text-text mt-0.5 break-words">{children}</dd>
    </div>
  );
}

/** Importance at a glance, in the same three colours the table uses. */
function ImpactBadge({ importance }: { importance: EventImportance }) {
  const color = IMPORTANCE_COLOR[importance];
  return (
    <span
      className="shrink-0 rounded-md px-2 py-0.5 text-[0.75rem] whitespace-nowrap"
      style={{ color, background: `color-mix(in oklab, ${color} 14%, transparent)` }}
    >
      {EVENT_IMPORTANCE_LABELS[importance]}
    </span>
  );
}

/* ─────────────────────────────────────────────────────────────────── the rail ───── */

/**
 * What this month holds, counted from the month already on screen.
 *
 * Every figure is derived from the same account-scoped list the table renders, so the
 * summary cannot disagree with the rows beneath it — and an empty month reads as four
 * zeroes because that is what it is, not because anything failed.
 */
function MonthSummary({
  events,
  monthLabel,
}: {
  events: readonly CalendarEvent[];
  monthLabel: string;
}) {
  const count = (importance: EventImportance) =>
    events.filter((event) => event.importance === importance).length;

  return (
    <section className="bg-surface border-line rounded-2xl border p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-text flex items-center gap-2 text-[0.875rem] font-semibold">
          <CalendarClock className="text-muted size-4 shrink-0" aria-hidden="true" />
          This month&rsquo;s events
        </h2>
        <p className="text-faint shrink-0 text-[0.75rem]">{monthLabel}</p>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-3">
        <Metric label="Total events" value={events.length} />
        <Metric label="High impact" value={count("high")} tone="var(--color-error)" />
        <Metric label="Medium impact" value={count("medium")} tone="var(--color-caution)" />
        <Metric label="Low impact" value={count("low")} />
      </dl>
    </section>
  );
}

function Metric({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div>
      <dd
        className="text-text text-[1.625rem] leading-none font-semibold tabular-nums"
        style={tone ? { color: tone } : undefined}
      >
        {value}
      </dd>
      <dt className="text-muted mt-1 text-[0.75rem]">{label}</dt>
    </div>
  );
}

function AddEvent({ accountId, defaultDate }: { accountId: string; defaultDate: string }) {
  const [state, formAction, pending] = useActionState(addEventAction, {});

  return (
    <form
      action={formAction}
      className="bg-surface border-line flex h-fit flex-col gap-3 rounded-2xl border p-4"
    >
      <h2 className="text-text text-[0.875rem] font-semibold">Add event</h2>

      {/* The page's own selection, re-proved against this trader's accounts server-side. */}
      <input type="hidden" name="accountId" value={accountId} />
      <EventFields defaultDate={defaultDate} />

      {state.error ? (
        <p role="alert" className="text-error text-[0.8125rem]">
          {state.error}
        </p>
      ) : null}

      <div className="mt-1 flex items-center gap-2">
        {/*
         * Reset, not dismiss. The reference's panel can be closed because it sits over the
         * table; this one is the rail's own card and has nowhere to go, so the honest
         * meaning of Cancel here is "clear what I typed".
         */}
        <Button type="reset" size="sm" className="flex-1">
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="sm" disabled={pending} className="flex-1">
          {pending ? "Adding…" : "Add event"}
        </Button>
      </div>
    </form>
  );
}

function EventFields({ defaultDate, event }: { defaultDate: string; event?: CalendarEvent }) {
  const key = event ? `edit-${event.id}` : "new";

  return (
    <>
      <Field id={`${key}-title`} label="Event name">
        <Input
          id={`${key}-title`}
          name="title"
          required
          maxLength={120}
          defaultValue={event?.title}
          placeholder="What is happening"
          className="h-9 rounded-lg px-3 text-[0.875rem]"
        />
      </Field>

      {/* The date needs the wider half: a native date input has a whole format to show. */}
      <div className="grid grid-cols-[1.15fr_1fr] gap-2">
        <Field id={`${key}-date`} label="Date">
          <Input
            id={`${key}-date`}
            name="date"
            type="date"
            required
            defaultValue={event?.date ?? defaultDate}
            className="h-9 rounded-lg px-2 text-[0.875rem]"
          />
        </Field>
        <Field id={`${key}-time`} label="Time (optional)">
          <Input
            id={`${key}-time`}
            name="time"
            type="time"
            defaultValue={event?.time ?? ""}
            className="h-9 rounded-lg px-2 text-[0.875rem]"
          />
        </Field>
      </div>

      <Chips legend="Category">
        {EVENT_CATEGORIES.map((category, index) => {
          const Icon = CATEGORY_ICONS[category];
          return (
            <Chip
              key={category}
              name="category"
              value={category}
              defaultChecked={event ? event.category === category : index === 0}
            >
              <Icon className="size-3.5 shrink-0" aria-hidden="true" />
              {EVENT_CATEGORY_LABELS[category]}
            </Chip>
          );
        })}
      </Chips>

      <Field id={`${key}-markets`} label="Market or symbols (optional)">
        <Input
          id={`${key}-markets`}
          name="markets"
          maxLength={80}
          defaultValue={event?.markets ?? ""}
          placeholder="Indices, FX, a ticker you trade"
          className="h-9 rounded-lg px-3 text-[0.875rem]"
        />
      </Field>

      <Chips legend="Importance">
        {EVENT_IMPORTANCE.map((importance) => (
          <Chip
            key={importance}
            name="importance"
            value={importance}
            defaultChecked={(event?.importance ?? "medium") === importance}
          >
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full"
              style={{ background: IMPORTANCE_COLOR[importance] }}
            />
            {EVENT_IMPORTANCE_LABELS[importance]}
          </Chip>
        ))}
      </Chips>

      <Field id={`${key}-notes`} label="Notes (optional)">
        <textarea
          id={`${key}-notes`}
          name="notes"
          rows={2}
          maxLength={2000}
          defaultValue={event?.notes ?? ""}
          placeholder="Anything you want to remember about it"
          className="border-line-strong bg-bg text-text placeholder:text-faint focus-visible:border-accent w-full rounded-lg border px-3 py-2 text-[0.875rem] outline-none"
        />
      </Field>

      {/*
       * Folded away by default. Both are genuinely optional and most events are a name, a
       * date and a time — putting four more rows in front of that would make the common
       * case slower to serve the rare one. <details> keeps them one click away, in the
       * form, and submitted whether or not it was ever opened.
       */}
      <details className="group">
        <summary className="text-muted hover:text-text marker:content-none ease-out-soft cursor-pointer list-none text-[0.8125rem] transition-colors duration-150">
          More about this event
          <span className="text-faint ml-1 group-open:hidden">(description, link)</span>
        </summary>

        <div className="mt-3 flex flex-col gap-3">
          <Field id={`${key}-description`} label="Description (optional)">
            <textarea
              id={`${key}-description`}
              name="description"
              rows={3}
              maxLength={2000}
              defaultValue={event?.description ?? ""}
              placeholder="What this event is, and why it matters"
              className="border-line-strong bg-bg text-text placeholder:text-faint focus-visible:border-accent w-full rounded-lg border px-3 py-2 text-[0.875rem] outline-none"
            />
          </Field>

          <Field id={`${key}-link`} label="Link (optional)">
            <Input
              id={`${key}-link`}
              name="link"
              type="url"
              inputMode="url"
              maxLength={500}
              defaultValue={event?.link ?? ""}
              placeholder="https://"
              className="h-9 rounded-lg px-3 text-[0.875rem]"
            />
          </Field>
        </div>
      </details>
    </>
  );
}

/**
 * A radio group that looks like the reference's chips and behaves like a radio group.
 *
 * The visible control is a <span>, but the thing being operated is a real radio input: it
 * keyboards as one group, it submits without JavaScript, and it is announced correctly.
 * Buttons styled to look selected would have none of that.
 */
function Chips({ legend, children }: { legend: string; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="text-muted mb-1.5 text-[0.8125rem]">{legend}</legend>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </fieldset>
  );
}

function Chip({
  name,
  value,
  defaultChecked,
  children,
}: {
  name: string;
  value: string;
  defaultChecked: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="cursor-pointer">
      <input
        type="radio"
        name={name}
        value={value}
        defaultChecked={defaultChecked}
        className="peer sr-only"
      />
      <span className="border-line-strong text-muted peer-checked:border-accent peer-checked:text-text peer-checked:bg-selected peer-focus-visible:outline-accent ease-out-soft inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[0.8125rem] transition-colors duration-150 peer-focus-visible:outline-2">
        {children}
      </span>
    </label>
  );
}

function EventForm({
  event,
  defaultDate,
  linkableTrades = [],
  linkedTrades = [],
  onDone,
}: {
  event: CalendarEvent;
  defaultDate: string;
  linkableTrades?: readonly LinkedTrade[];
  linkedTrades?: readonly LinkedTrade[];
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState(editEventAction, {});

  return (
    <form action={formAction} className="flex flex-col gap-3">
      {/* No accountId: an edit changes the event, never which calendar it belongs to. */}
      <input type="hidden" name="eventId" value={event.id} />
      <div className="flex flex-col gap-3">
        <EventFields defaultDate={defaultDate} event={event} />
        <TradeLinks
          event={event}
          linkableTrades={linkableTrades}
          linkedTrades={linkedTrades}
        />
      </div>

      {state.error ? (
        <p role="alert" className="text-error text-[0.8125rem]">
          {state.error}
        </p>
      ) : null}

      <div className="flex items-center gap-2">
        <Button type="submit" variant="primary" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save changes"}
        </Button>
        <Button type="button" size="sm" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
