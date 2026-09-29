import Link from "next/link";

import { cn } from "@/lib/cn";

/**
 * The shape every Calendar tab is laid out in.
 *
 * ─── One grid, four placements ─────────────────────────────────────────────────────
 *
 * Calendar and Stats are the same composition with different contents: tabs, a control
 * row, a dominant main area, and (for Calendar) a narrow rail of context beside it. It lives
 * here once, and a tab supplies only what goes in each slot.
 *
 * Stats passes `toolbarInline`, which sets the month controls at the right of the tab row
 * rather than on a row of their own, as its reference draws them.
 *
 * ─── When the two columns share rows ───────────────────────────────────────────────
 *
 * Calendar View passes `weekRows`, and the grid then gets a track per week: tabs, control
 * row, weekday header, one per week, legend. The calendar card and the rail both become
 * subgrids of those tracks, so week three of the month and the summary of week three sit on
 * the same track and line up because they are the same row — not because their heights were
 * matched. A track is as tall as the taller of its two sides, so neither column can drift.
 *
 * Row gaps are zero in that mode, because a bordered calendar cannot have gaps between its
 * own rows; the spacing that used to come from the gap now sits inside the cells above.
 *
 * Stats passes no week count and keeps the plain three-row shape.
 *
 * ─── Where the rail starts ─────────────────────────────────────────────────────────
 *
 * At the very top of this block, beside the tabs — not below them. The month's figures are
 * the page's other half rather than a footnote to its calendar, and starting them level
 * with the first thing in the main column is what lets the whole screen be read at once
 * instead of scrolled through.
 *
 * That is placement, not a nudge: three explicit rows, the tabs and the control row each
 * occupying one of them in the main column alone, and the rail spanning all three in the
 * second column with no padding of its own. Everything in the main column is pushed down
 * by its own row's top padding; the rail has none, so it begins where the grid does. No
 * margin, no translate, nothing positioned out of flow.
 *
 * ─── And why there is no hairline between the columns ──────────────────────────────
 *
 * There was one, and it was wrong: the design separates the calendar from its context with
 * empty space, not with a rule. A column gap does that, so the gap is the only separator and
 * the tabs' underline simply ends where the main column ends.
 *
 * Below xl there is no second column: the grid collapses and everything stacks in source
 * order — tabs, controls, content, then the rail underneath, which is also the order a
 * screen reader has always read them in.
 */

export interface CalendarTabLink {
  id: string;
  label: string;
  href: string;
}

/*
 * How far past 1920px the window is, from 0 up to 640px at 2560.
 *
 * Every large-screen proportion on both tabs is a multiple of this one length: taller day
 * rows, a slightly wider week rail, taller Stats charts. At 1920 and below it is zero, so
 * the laptop and 1920 compositions are exactly what they were; beyond 2560 it stops
 * growing, as the workspace itself does.
 */
const WIDE = "clamp(0px, 100vw - 1920px, 640px)";

export function CalendarLayout({
  tabs,
  activeTab,
  toolbar,
  rail,
  railWidth = "compact",
  weekRows,
  toolbarInline = false,
  children,
}: {
  tabs: readonly CalendarTabLink[];
  activeTab: string;
  toolbar: React.ReactNode;
  /** The contextual column. Omitted entirely by a tab that has no context to show. */
  rail?: React.ReactNode;
  /**
   * How many week rows the calendar is showing, when it is showing one.
   *
   * A count, not a measurement: it decides how many tracks the shared grid has, and the
   * tracks size themselves. Absent for the tabs that have no calendar.
   */
  weekRows?: number;
  /**
   * How much room the rail takes. "compact" is the standing width — a margin note beside
   * the main area. "wide" is for an inspector: a panel the trader is reading *as* the
   * content, which borrows width from the main column for as long as it is open.
   */
  railWidth?: "compact" | "wide";
  /** Sets the control row at the right end of the tab row instead of below it. */
  toolbarInline?: boolean;
  children: React.ReactNode;
}) {
  const columns = !rail
    ? "xl:grid-cols-[minmax(0,1fr)]"
    : railWidth === "wide"
      ? "xl:grid-cols-[minmax(0,1fr)_26rem]"
      : "xl:grid-cols-[minmax(0,1fr)_var(--calendar-rail)]";

  /* tabs · control row · weekday header · one per week · legend. */
  const aligned = weekRows !== undefined && weekRows > 0;

  return (
    <div
      className={cn(
        "xl:grid xl:items-start xl:gap-x-5",
        columns,
        aligned
          ? "xl:gap-y-0 xl:[grid-template-rows:var(--calendar-tracks)]"
          : "xl:grid-rows-[auto_auto_1fr]",
      )}
      style={
        {
          "--calendar-wide": WIDE,
          "--calendar-rail": "calc(19rem + var(--calendar-wide) * 0.05)",
          ...(aligned ? { "--calendar-tracks": `auto auto auto repeat(${weekRows}, auto) auto` } : {}),
        } as React.CSSProperties
      }
    >
      <div
        className={cn(
          "border-line flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b xl:col-start-1 xl:row-start-1",
        )}
      >
      <nav aria-label="Calendar sections" className="flex items-center gap-1">
        {tabs.map((item) => {
          const active = item.id === activeTab;
          return (
            <Link
              key={item.id}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "ease-out-soft -mb-px border-b-2 px-3 py-2.5 text-[0.9375rem] transition-colors duration-150",
                active ? "border-accent text-text" : "text-muted hover:text-text border-transparent",
              )}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
      {toolbarInline ? <div className="pb-2">{toolbar}</div> : null}
      </div>

      {toolbarInline ? null : (
        <div className={cn("pt-4 xl:col-start-1 xl:row-start-2", aligned && "xl:pb-4")}>
          {toolbar}
        </div>
      )}

      {/*
       * In aligned mode this wrapper steps out of the box tree so the calendar card becomes
       * a direct item of the shared grid — the spacing it used to provide moved up to the
       * control row above.
       */}
      <div
        className={cn(
          "min-w-0 pt-4 xl:col-start-1",
          aligned ? "xl:contents" : toolbarInline ? "xl:row-start-2" : "xl:row-start-3",
        )}
      >
        {children}
      </div>

      {rail ? (
        <aside
          className={cn(
            "mt-6 flex flex-col gap-3 xl:col-start-2 xl:row-start-1 xl:mt-0",
            aligned
              ? "xl:grid xl:grid-rows-subgrid xl:gap-y-0 xl:[grid-row:1/-1]"
              : "xl:row-span-3",
          )}
        >
          {rail}
        </aside>
      ) : null}
    </div>
  );
}
