import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";

import { LinkPendingIcon } from "@/components/app/LinkPendingIcon";
import { cn } from "@/lib/cn";
import { Dropdown } from "@/components/ui/Dropdown";

/**
 * The month and year, as something a trader can actually move through.
 *
 * ─── Why the panel holds state, and the URL still does too ─────────────────────────
 *
 * It was a <details>, which opens without script — but a disclosure only closes when its
 * own summary is clicked again, and a trader who clicks a day on the calendar expects the
 * month picker to be gone. So the panel is a Dropdown, which dismisses on an outside press
 * and on Escape.
 *
 * The year being browsed still rides in the URL as `picker`. Stepping a year is a real
 * navigation, and the panel has to survive it — the URL is what tells the server to render
 * it open again on the other side. Choosing a month clears `picker` *and* carries
 * data-dismiss, so it closes at once rather than a round trip later.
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
  return (
    <Dropdown
      /* Wide enough for the longest month name, so the arrows either side never move. */
      className="w-[13rem] shrink-0"
      defaultOpen={links.openYear !== null}
      label={`${links.monthLabel}. Choose a different month`}
      trigger={
        <>
          {links.monthLabel}
          <ChevronDown className="text-muted size-4 shrink-0" aria-hidden="true" />
        </>
      }
      triggerClassName={cn(
        "text-text flex w-full cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap",
        "rounded-lg px-2 py-1 text-[1.25rem] font-medium tracking-[-0.01em]",
        "hover:bg-surface-raised ease-out-soft transition-colors duration-150",
        "focus-visible:outline-accent focus-visible:outline-2",
      )}
      /*
       * Absolute, so opening it never reflows the toolbar or the calendar beneath it — and
       * anchored to its right edge on a narrow screen, because the control sits part-way
       * across the toolbar and a panel that always opened rightward would hang off a
       * phone-width viewport.
       */
      panelClassName="border-line bg-surface absolute top-full right-0 z-20 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-xl border p-3 shadow-lg sm:right-auto sm:left-0"
    >
      {/* No data-dismiss on the year arrows: stepping a year keeps the panel open. */}
      <div className="flex items-center justify-between">
          <Link
            href={links.previousYearHref}
            scroll={false}
            aria-label="Previous year"
            className="text-muted hover:text-text hover:bg-surface-raised ease-out-soft inline-flex size-8 items-center justify-center rounded-lg transition-colors duration-150"
          >
            <LinkPendingIcon><ChevronLeft className="size-4" aria-hidden="true" /></LinkPendingIcon>
          </Link>

          <p className="text-text text-[0.9375rem] font-medium tabular-nums">
            {links.openYear ?? links.month.slice(0, 4)}
          </p>

          <Link
            href={links.nextYearHref}
            scroll={false}
            aria-label="Next year"
            className="text-muted hover:text-text hover:bg-surface-raised ease-out-soft inline-flex size-8 items-center justify-center rounded-lg transition-colors duration-150"
          >
            <LinkPendingIcon><ChevronRight className="size-4" aria-hidden="true" /></LinkPendingIcon>
          </Link>
        </div>

        <div className="mt-2 grid grid-cols-3 gap-1">
          {links.months.map((entry) => {
            const active = entry.key === links.month;
            return (
              <Link
                key={entry.key}
                href={entry.href}
                scroll={false}
                data-dismiss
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
    </Dropdown>
  );
}
