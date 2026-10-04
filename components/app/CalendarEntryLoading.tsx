"use client";

import { useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";

import { calendarEntryFrame, calendarGridWeeks, calendarTab, utcDay } from "@/app/app/calendar/calendar-loading";
import { AccountSelectPlaceholder } from "@/components/app/CalendarAccountSelect";
import { CALENDAR_HEADER, CalendarHeading, CalendarNoAccount } from "@/components/app/CalendarChrome";
import { CalendarLayout } from "@/components/app/CalendarLayout";
import { DAY_CELL, GRID_CARD, ROW, WEEKDAYS, WEEKDAY_CELL, WEEKDAY_ROW, WEEK_HEADING } from "@/components/app/CalendarMonthGrid";
import { WEEK_BAND } from "@/components/app/CalendarMonthStats";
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
 * - accounts: the Calendar itself (`workspace`, under the mountain), with only what depends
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

        <CalendarLayout tabs={tabs} activeTab={tab} toolbarInline={tab === "stats"} toolbar={<ToolbarPlaceholder result={tab === "calendar"} />}>
          {tab === "calendar" ? <GridPlaceholder weeks={weeks} /> : null}
        </CalendarLayout>
      </AppPage>
    </div>
  );
}

/** CalendarToolbar's own row: the two month arrows, the month picker between them, the month's result at the right. */
function ToolbarPlaceholder({ result }: { result: boolean }) {
  const arrow = "border-line-strong inline-flex size-9 rounded-lg border max-sm:size-11";
  return (
    <div aria-hidden="true" className="motion-safe:animate-pulse flex flex-wrap items-center gap-x-3 gap-y-2">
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
      {result ? (
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <p className="flex items-baseline gap-2.5">
            <span className="text-muted text-[0.8125rem]">Month P&amp;L</span>
            <span className="relative text-[1.125rem] leading-none font-semibold tracking-[-0.01em] tabular-nums">
              <span className="invisible">$0.00</span>
              <span className="bg-surface absolute inset-0 rounded-md" />
            </span>
          </p>
        </div>
      ) : null}
    </div>
  );
}

/** CalendarMonthGrid's own card, weekday row, day cells and week bands, with nothing in the days. */
function GridPlaceholder({ weeks }: { weeks: number }) {
  return (
    <div aria-hidden="true" className={GRID_CARD}>
      <div className={cn(ROW, WEEKDAY_ROW)}>
        {WEEKDAYS.map((weekday) => (
          <div key={weekday} className={WEEKDAY_CELL}>
            {weekday}
          </div>
        ))}
        <div className={WEEK_HEADING}>Week</div>
      </div>
      {Array.from({ length: weeks }, (_, week) => (
        <div key={week} className={ROW}>
          {WEEKDAYS.map((weekday, column) => (
            <div key={weekday} className={cn(DAY_CELL, column < 6 && "border-r")} />
          ))}
          {/* The band's own three lines of type, unseen, so it is exactly as tall as the real one. */}
          <div className={WEEK_BAND}>
            <span className="invisible text-[0.8125rem] leading-none">Week</span>
            <span className="invisible text-[0.75rem] leading-none whitespace-nowrap xl:order-3">No trades</span>
            <span className="invisible ml-auto text-[0.9375rem] leading-none font-semibold xl:order-2 xl:mt-1 xl:ml-0 xl:text-[1rem]">0</span>
          </div>
        </div>
      ))}
    </div>
  );
}
