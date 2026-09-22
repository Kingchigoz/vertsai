import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/lib/cn";
import { CalendarMonthPicker, type MonthPickerLinks } from "@/components/app/CalendarMonthPicker";

/**
 * The control row: where in time this tab is looking, and what it is filtering by.
 *
 * Today, a step back, a step forward, and the month itself as a picker — the same four on
 * every tab, because "which month am I looking at" is the one question all three share.
 * Whatever a tab adds of its own goes on the right through `children`: the view switch on
 * Calendar View, the category, market and search filters on Events.
 */

export interface CalendarToolbarLinks {
  todayHref: string;
  previousHref: string;
  nextHref: string;
  picker: MonthPickerLinks;
}

export function CalendarToolbar({
  links,
  children,
}: {
  links: CalendarToolbarLinks;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <Link
        href={links.todayHref}
        className="border-line-strong text-text hover:bg-surface-raised ease-out-soft inline-flex h-9 shrink-0 items-center rounded-lg border px-3.5 text-[0.875rem] transition-colors duration-150"
      >
        Today
      </Link>

      <div className="flex shrink-0 items-center gap-1">
        <Link
          href={links.previousHref}
          aria-label="Previous month"
          className="border-line-strong text-muted hover:text-text hover:bg-surface-raised ease-out-soft inline-flex size-9 items-center justify-center rounded-lg border transition-colors duration-150"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
        </Link>
        <Link
          href={links.nextHref}
          aria-label="Next month"
          className="border-line-strong text-muted hover:text-text hover:bg-surface-raised ease-out-soft inline-flex size-9 items-center justify-center rounded-lg border transition-colors duration-150"
        >
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      </div>

      <CalendarMonthPicker links={links.picker} />

      {children ? <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  );
}

/**
 * Month, Week, Day — with only Month built.
 *
 * ─── Why the other two are shown at all ────────────────────────────────────────────
 *
 * Because the approved design puts them here, and leaving the row empty until they exist
 * would mean re-composing this toolbar twice. They are real <button disabled> elements: a
 * disabled control is honest in a way a dead link is not — it cannot be clicked, it is
 * announced as unavailable rather than as a destination, and the title says when it will
 * mean something. What it must never become is a control that *looks* live and changes
 * nothing, which is why neither is a link and neither carries a view parameter.
 */
export function CalendarViewSwitch() {
  return (
    <div
      role="group"
      aria-label="Calendar view"
      className="border-line-strong bg-surface flex items-center gap-0.5 rounded-lg border p-0.5"
    >
      <span
        aria-current="true"
        className="bg-accent text-on-accent inline-flex h-8 items-center rounded-md px-3.5 text-[0.8125rem] font-medium"
      >
        Month
      </span>
      {["Week", "Day"].map((view) => (
        <button
          key={view}
          type="button"
          disabled
          title={`${view} view is not built yet`}
          className={cn(
            "text-faint inline-flex h-8 cursor-not-allowed items-center rounded-md px-3.5",
            "text-[0.8125rem]",
          )}
        >
          {view}
        </button>
      ))}
    </div>
  );
}
