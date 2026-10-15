"use client";

import { useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";

import { calendarEntryFrame, calendarGridWeeks, calendarTab, utcDay } from "@/app/app/calendar/calendar-loading";
import { AccountSelectPlaceholder } from "@/components/app/CalendarAccountSelect";
import { CALENDAR_HEADER, CalendarHeading, CalendarNoAccount } from "@/components/app/CalendarChrome";
import { CalendarLayout } from "@/components/app/CalendarLayout";
import { DAY_BOX, ROW_COLS, WEEKDAYS, WEEK_CELL, WEEK_HEAD } from "@/components/app/CalendarMonth";
import { glass } from "@/components/app/trades/glass";
import { usePresenceRaw } from "@/components/app/PresenceStamp";
import { AppPage } from "@/components/layout/AppPage";
import { cn } from "@/lib/cn";
import { parsePresence, presenceFor } from "@/lib/presence";

/**
 * Entering Calendar: the frame for the screen that is actually coming.
 *
 * Read in the browser at the moment of the click from the signed-in trader's own
 * presentation hint (lib/presence); a hint stamped for another trader, or any hint when
 * `sessionTag` is unknown, is ignored. calendarEntryFrame decides:
 *
 * - no account: the page's own "add an account" screen, with no mountain behind it;
 * - accounts: the Calendar itself (`workspace`), with only what depends
 *   on the account held;
 * - not known: the page's own ground and nothing on it.
 *
 * Presentation only: the page reads the accounts and the month and decides what shows.
 */
export function CalendarEntryLoading({ presence, sessionTag, workspace }: { presence: string | null; sessionTag: string | null; workspace: React.ReactNode }) {
  const known = presenceFor(parsePresence(usePresenceRaw(presence)), sessionTag);
  const frame = calendarEntryFrame(known.accounts);

  if (frame === "workspace") return workspace;

  if (frame === "no-account") {
    return (
      <div data-route-loading="Calendar">
        <span role="status" aria-live="polite" className="sr-only">Loading Calendar…</span>
        <CalendarNoAccount />
      </div>
    );
  }

  return (
    <div data-route-loading="Calendar" role="status" aria-live="polite">
      <span className="sr-only">Loading Calendar…</span>
    </div>
  );
}

const subscribe = () => () => {};

/**
 * Calendar while the trader's account and month are being read, for a trader known to have
 * an account.
 *
 * The page's own heading, its own Calendar and Stats tabs (the one in the address marked), the
 * weekday names and "Month P&L" — everything that does not depend on the account — and, in
 * the exact boxes the real ones occupy, placeholders for the rest: the account chooser, the
 * month controls and the month's result, and a grid of empty days. No day numbers and no month
 * name: without a month in the address the trader's month is the account's, in its own
 * timezone and trading day, which is not known yet — so the grid has every week the month is
 * known to have, and no more (calendarGridWeeks). Stats keeps the heading, tabs and controls
 * and holds nothing beneath them.
 */
export function CalendarWorkspaceSkeleton({ serverToday }: { serverToday: string }) {
  const params = useSearchParams();
  const today = useSyncExternalStore(subscribe, () => utcDay(new Date()), () => serverToday);
  const tab = calendarTab(params.get("tab"));
  /* Exactly the month's weeks when the address names it; otherwise only the weeks every month the account could be in has. */
  const weeks = calendarGridWeeks(params.get("month"), today);

  /* The real tabs, keeping whatever else is in the address, as the page's own links do. */
  const tabHref = (to: "calendar" | "stats") => {
    const query = new URLSearchParams(params.toString());
    query.delete("picker");
    if (to === "stats") query.set("tab", "stats");
    else query.delete("tab");
    const search = query.toString();
    return search ? `/app/calendar?${search}` : "/app/calendar";
  };
  const tabs = [
    { id: "calendar", label: "Calendar", href: tabHref("calendar") },
    { id: "stats", label: "Stats", href: tabHref("stats") },
  ];

  return (
    <div data-route-loading="Calendar">
      <span role="status" aria-live="polite" className="sr-only">Loading Calendar…</span>
      <AppPage className="flex flex-col gap-5 py-6">
        <header className={CALENDAR_HEADER}>
          <CalendarHeading />
          <div className="motion-safe:animate-pulse w-full sm:w-auto">
            <AccountSelectPlaceholder />
          </div>
        </header>

        <CalendarLayout tabs={tabs} activeTab={tab} toolbar={null}>
          {tab === "calendar" ? <MonthPlaceholder weeks={weeks} /> : <StatsPlaceholder />}
        </CalendarLayout>
      </AppPage>
    </div>
  );
}

/** CalendarToolbar's own row: the two month arrows and the month picker between them. */
function ToolbarPlaceholder() {
  const arrow = "border-line-strong inline-flex size-9 rounded-lg border max-sm:size-11";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="flex shrink-0 items-center gap-1">
        <span className={arrow} />
        <div className="relative w-[13rem] shrink-0">
          <span className="flex w-full items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-[1.25rem] font-medium tracking-[-0.01em] whitespace-nowrap">
            <span className="relative">
              <span className="invisible">September 2026</span>
              <span className="bg-surface absolute inset-x-0 inset-y-1.5 rounded-md" />
            </span>
            <span className="size-4 shrink-0" />
          </span>
        </div>
        <span className={arrow} />
      </div>
    </div>
  );
}

/**
 * CalendarMonth while it arrives (redesign, 2026-10-14): its slim bar (the month controls, "Show
 * day details" and the Month P&L label) and its grid with the Week column, in the month's own
 * classes, with nothing in the days.
 */
function MonthPlaceholder({ weeks }: { weeks: number }) {
  return (
    <section aria-hidden="true" className="relative motion-safe:animate-pulse">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <ToolbarPlaceholder />
        <div className="flex items-end gap-5">
          <span className="border-line-strong inline-flex h-9 w-[10.5rem] rounded-full border" />
          <div className="sm:text-right">
            <p className="text-faint text-[0.75rem] leading-none">Month P&amp;L</p>
            <span className="relative mt-1.5 block text-[1.75rem] leading-none font-semibold tracking-[-0.03em]">
              <span className="invisible">$0,000.00</span>
              <span className="bg-surface absolute inset-0 rounded-md" />
            </span>
          </div>
        </div>
      </div>
      <div className={cn(glass.tile, "mt-4 overflow-hidden")}>
        <div className={cn("border-line text-muted border-b", ROW_COLS)}>
          {[...WEEKDAYS, "Week"].map((w) => (
            <span key={w} className={cn("py-2.5 text-center text-[0.75rem] font-medium sm:text-[0.8125rem]", w === "Week" && WEEK_HEAD)}>
              {w}
            </span>
          ))}
        </div>
        {Array.from({ length: weeks }, (_, week) => (
          <div key={week} className={cn(ROW_COLS, week < weeks - 1 && "border-line border-b")}>
            {WEEKDAYS.map((weekday, column) => (
              <div key={weekday} className={cn(DAY_BOX, column < 6 && "border-line border-r")} />
            ))}
            <div className={cn("border-line-strong flex min-w-0 flex-col justify-center gap-0.5 max-lg:hidden", WEEK_CELL)}>
              <span className="invisible text-[0.6875rem]">Week</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Stats (redesign E) while it arrives: its control bar and the two months' figures, held, with nothing in them. */
function StatsPlaceholder() {
  const line = (w: string, h = "h-3") => <span className={cn("bg-surface block rounded-md", w, h)} />;
  return (
    <section aria-hidden="true" className="relative pb-16 motion-safe:animate-pulse">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between xl:gap-8">
        <div className="flex min-w-0 items-center gap-3 xl:order-1">
          <p className="text-faint shrink-0 text-[0.8125rem]">Against</p>
          <div className="flex gap-2">
            {[0, 1, 2].map((i) => (
              <span key={i} className="bg-surface h-8 w-11 rounded-full" />
            ))}
          </div>
        </div>
        <div className="order-first flex shrink-0 items-center gap-1 xl:order-2">
          <span className="border-line-strong inline-flex size-8 rounded-full border" />
          <span className="flex w-[10rem] justify-center">{line("w-28", "h-5")}</span>
          <span className="border-line-strong inline-flex size-8 rounded-full border" />
        </div>
      </div>
      {/* The same heights as the face-off's figures (CalendarFaceOff Figure: mt-5, the figure, its count line). */}
      <div className="mt-2 grid gap-x-8 gap-y-6 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:items-end">
        <div className="order-3 mt-5 grid gap-2 md:order-1">
          {line("w-24", "h-[1.6rem]")}
          {line("w-48", "h-[clamp(2rem,3.6vw,3rem)]")}
          {line("w-36", "h-5")}
        </div>
        <div className="order-1 mt-5 grid justify-items-start gap-2 md:order-3 md:justify-items-end">
          {line("w-56", "h-[clamp(2.5rem,5vw,4rem)]")}
          {line("w-36", "h-5")}
        </div>
        <div className="order-2 md:order-2 md:w-44 md:pb-3">{line("w-32 md:mx-auto", "h-8")}</div>
      </div>
      {/* mt-9, not the page's mt-8: the placeholders' line boxes are 4px shorter than the figures' text. */}
      <div className={cn(glass.tile, "mt-9 h-72")} />
    </section>
  );
}
