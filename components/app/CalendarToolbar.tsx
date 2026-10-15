import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { LinkPendingIcon } from "@/components/app/LinkPendingIcon";
import { CalendarMonthPicker, type MonthPickerLinks } from "@/components/app/CalendarMonthPicker";

/**
 * The control row: where in time this tab is looking, and what it is filtering by.
 *
 * A step back, the month itself as a picker, a step forward — the same control on both
 * tabs, because "which month am I looking at" is the one question they share. The month
 * sits between the arrows in a fixed-width slot, so stepping from May to September never
 * moves the arrow under the pointer. Whatever a tab adds of its own goes on the right
 * through `children`.
 *
 * Every month link here turns off Link's scroll handling. A new ?month= is a new Page to the router,
 * and Next's default is to scroll to that Page's first element whenever its top is out of
 * view, which is to say: any step taken while scrolled even slightly down sent the trader
 * back to the top of the page. Changing month is looking at the same view of a different
 * month, so the page stays where the trader left it.
 */

export interface CalendarToolbarLinks {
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
      <div className="flex shrink-0 items-center gap-1">
        <Link
          href={links.previousHref}
          scroll={false}
          aria-label="Previous month"
          className="border-line-strong text-muted hover:text-text hover:bg-surface-raised ease-out-soft inline-flex size-9 items-center justify-center rounded-lg border transition-colors duration-150 max-sm:size-11"
        >
          <LinkPendingIcon><ChevronLeft className="size-4" aria-hidden="true" /></LinkPendingIcon>
        </Link>
        <CalendarMonthPicker links={links.picker} />
        <Link
          href={links.nextHref}
          scroll={false}
          aria-label="Next month"
          className="border-line-strong text-muted hover:text-text hover:bg-surface-raised ease-out-soft inline-flex size-9 items-center justify-center rounded-lg border transition-colors duration-150 max-sm:size-11"
        >
          <LinkPendingIcon><ChevronRight className="size-4" aria-hidden="true" /></LinkPendingIcon>
        </Link>
      </div>

      {children ? <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  );
}
