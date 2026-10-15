import Link from "next/link";

import { cn } from "@/lib/cn";

/**
 * The shape every Calendar tab is laid out in.
 *
 * Calendar and Stats are the same composition with different contents: tabs, a control
 * row, and the tab's main area beneath them. It lives here once, and a tab supplies only
 * what goes in each slot. Each week's result sits inside the calendar itself, beside or
 * beneath its own row (CalendarMonthGrid), so there is no second column to lay out.
 *
 * Stats passes `toolbarInline`, which sets the month controls at the right of the tab row
 * rather than on a row of their own, as its reference draws them.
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
 * rows, taller Stats charts. At 1920 and below it is zero, so the laptop and 1920
 * compositions are exactly what they were; beyond 2560 it stops growing, as the workspace
 * itself does.
 */
const WIDE = "clamp(0px, 100vw - 1920px, 640px)";

/*
 * The two colours Calendar prints as text, readable in both themes.
 *
 * --calendar-emerald is the brand emerald as text (a profit figure, today's date): the
 * accent itself on the night ground, and in daylight the same deep emerald moved a third of
 * the way toward ink that Finance uses for its gains (--fin-gain), because plain emerald
 * measures about 2:1 on a light day and these are small text that needs 4.5:1.
 *
 * --calendar-loss is a loss figure: the error red at night, and in daylight a fifth of the
 * way toward ink, since on a losing day's red ground plain error red falls just short.
 *
 * Neither changes what green or red mean; the profit and loss grounds are untouched.
 */
const TEXT_TONES =
  "[--calendar-emerald:var(--color-accent)] [[data-theme=light]_&]:[--calendar-emerald:color-mix(in_oklab,var(--color-accent-deep)_65%,var(--color-text))] " +
  "[--calendar-loss:var(--color-error)] [[data-theme=light]_&]:[--calendar-loss:color-mix(in_oklab,var(--color-error)_80%,var(--color-text))]";

export function CalendarLayout({
  tabs,
  activeTab,
  toolbar,
  toolbarInline = false,
  children,
}: {
  tabs: readonly CalendarTabLink[];
  activeTab: string;
  toolbar: React.ReactNode;
  /** Sets the control row at the right end of the tab row instead of below it. */
  toolbarInline?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={TEXT_TONES} style={{ "--calendar-wide": WIDE } as React.CSSProperties}>
      <div className="border-line flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b">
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

      {toolbarInline || !toolbar ? null : <div className="pt-4">{toolbar}</div>}

      <div className="min-w-0 pt-5">{children}</div>
    </div>
  );
}
