import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/lib/cn";

/**
 * The month and year, as something a trader can actually move through.
 *
 * ─── Why a disclosure and not a client dropdown ────────────────────────────────────
 *
 * Everything else on this page navigates by URL, and a menu that held its own open/closed
 * state in React would be the one control that stopped working with JavaScript disabled —
 * and the one whose state could disagree with the address bar. <details> gives the same
 * affordance natively, and the year being browsed rides in the URL as `picker`, so
 * stepping a year is an ordinary navigation that leaves the panel open where it was.
 *
 * ─── Why a year stepper and a month grid ───────────────────────────────────────────
 *
 * The complaint this fixes is reaching an older month by clicking the back arrow twelve
 * times. Twelve months as a grid makes any month of a year one click; the year arrows
 * make any year a click each. Nothing here can reach a month that has no data — the
 * calendar is honest about empty months, so being able to land on one is not a problem.
 *
 * ─── Why the links arrive already built ────────────────────────────────────────────
 *
 * They used to be built here from an href() the page passed down. That works only while
 * every ancestor is a server component, and the Events tab now renders this toolbar from
 * inside a client component — a function prop cannot cross that boundary. So the page,
 * which owns every URL this feature emits, computes these fifteen links and hands them
 * over as data. Nothing about the behaviour changes; they are the same URLs, serialisable.
 */

export interface MonthPickerLink {
  /** "YYYY-MM", used as the key and to mark the current month. */
  key: string;
  label: string;
  href: string;
}

export interface MonthPickerLinks {
  /** The month being displayed, "YYYY-MM". */
  month: string;
  monthLabel: string;
  /** The year the panel is browsing. Null when the panel is closed. */
  openYear: number | null;
  previousYearHref: string;
  nextYearHref: string;
  months: MonthPickerLink[];
}

export function CalendarMonthPicker({ links }: { links: MonthPickerLinks }) {
  const open = links.openYear !== null;

  return (
    <details open={open} className="relative">
      <summary
        className={cn(
          "text-text marker:content-none flex cursor-pointer list-none items-center gap-1.5",
          "ml-1 rounded-lg px-2 py-1 text-[1.25rem] font-medium tracking-[-0.01em]",
          "hover:bg-surface-raised ease-out-soft transition-colors duration-150",
          "focus-visible:outline-accent focus-visible:outline-2",
        )}
        aria-label={`${links.monthLabel}. Choose a different month`}
      >
        {links.monthLabel}
        <ChevronDown className="text-muted size-4 shrink-0" aria-hidden="true" />
      </summary>

      {/*
       * Rendered after the summary so it sits under the control. Absolute, so opening it
       * never reflows the toolbar or the calendar beneath it — and anchored to its right
       * edge on a narrow screen, because the control sits part-way across the toolbar and a
       * panel that always opened rightward would hang off a phone-width viewport.
       */}
      <div className="border-line bg-surface absolute top-full right-0 z-20 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-xl border p-3 shadow-lg sm:right-auto sm:left-0">
        <div className="flex items-center justify-between">
          <Link
            href={links.previousYearHref}
            aria-label="Previous year"
            className="text-muted hover:text-text hover:bg-surface-raised ease-out-soft inline-flex size-8 items-center justify-center rounded-lg transition-colors duration-150"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </Link>

          <p className="text-text text-[0.9375rem] font-medium tabular-nums">
            {links.openYear ?? links.month.slice(0, 4)}
          </p>

          <Link
            href={links.nextYearHref}
            aria-label="Next year"
            className="text-muted hover:text-text hover:bg-surface-raised ease-out-soft inline-flex size-8 items-center justify-center rounded-lg transition-colors duration-150"
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="mt-2 grid grid-cols-3 gap-1">
          {links.months.map((entry) => {
            const active = entry.key === links.month;
            return (
              <Link
                key={entry.key}
                href={entry.href}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "ease-out-soft rounded-lg px-2 py-2 text-center text-[0.875rem] transition-colors duration-150",
                  active
                    ? "bg-selected text-text"
                    : "text-muted hover:text-text hover:bg-surface-raised",
                )}
              >
                {entry.label}
              </Link>
            );
          })}
        </div>
      </div>
    </details>
  );
}
