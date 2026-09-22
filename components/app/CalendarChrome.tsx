import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/lib/cn";
import type { TradingAccount } from "@/lib/trading/accounts";
import { CalendarAccountSelect } from "@/components/app/CalendarAccountSelect";
import { CalendarMonthPicker } from "@/components/app/CalendarMonthPicker";

type Href = (
  next: Partial<{
    tab: string;
    month: string;
    day: string;
    account: string;
    picker: string;
  }>,
) => string;

const TABS = [
  { id: "calendar", label: "Calendar View" },
  { id: "events", label: "Events" },
  { id: "notes", label: "Notes" },
] as const;

const SUBTITLES: Record<string, string> = {
  calendar: "Your trading history, events and notes — all in one place.",
  events: "The dates you have marked as worth watching.",
  notes: "What you noticed, kept against the day you noticed it.",
};

/**
 * The header every tab shares: what this is, which account it is about, and where in time.
 *
 * ─── Navigation is links, not state ────────────────────────────────────────────────
 *
 * Tab, month, selected day and account all live in the URL, so every one of these is an
 * anchor and the whole page works with JavaScript disabled. It also means a trader can
 * send someone a link to a specific day of a specific account, which a client-side tab
 * cannot do.
 *
 * ─── Why there is no Month / Week / Day switch ─────────────────────────────────────
 *
 * The reference shows one. Week and Day are not built in this phase, and a control that
 * moves a highlight without changing what is displayed is worse than its absence: it
 * teaches a trader that the product's controls are decorative. The month grid is the
 * complete unit here, and the page is structured so a view parameter can be added beside
 * `month` when the other two are real.
 */
export function CalendarChrome({
  tab,
  accounts,
  account,
  monthLabel,
  month,
  pickerYear,
  href,
  todayHref,
  previousHref,
  nextHref,
}: {
  tab: string;
  accounts: readonly TradingAccount[];
  account: TradingAccount;
  monthLabel: string;
  month: string;
  pickerYear: string;
  href: Href;
  todayHref: string;
  previousHref: string;
  nextHref: string;
}) {
  return (
    <header className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-text text-[2rem] leading-tight font-semibold tracking-[-0.02em]">
            Calendar
          </h1>
          <p className="text-muted mt-1 text-[0.9375rem]">{SUBTITLES[tab]}</p>
        </div>

        <CalendarAccountSelect
          accounts={accounts}
          account={account}
          href={href}
        />
      </div>

      <nav
        className="border-line flex items-center gap-1 border-b"
        aria-label="Calendar sections"
      >
        {TABS.map((item) => {
          const active = item.id === tab;
          return (
            <Link
              key={item.id}
              href={href({ tab: item.id })}
              aria-current={active ? "page" : undefined}
              className={cn(
                "ease-out-soft -mb-px border-b-2 px-3 py-2.5 text-[0.9375rem] transition-colors duration-150",
                active
                  ? "border-accent text-text"
                  : "text-muted hover:text-text border-transparent",
              )}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>

      {/*
       * Left group now, room on the right later. Month / Week / Day belongs at the end of
       * this row — the reference puts it there — and this is written as a two-sided row so
       * that arrives as a sibling rather than a re-layout. Nothing occupies the right side
       * until those views exist, because empty chrome is worse than none.
       */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={todayHref}
            className="border-line-strong text-text hover:bg-surface-raised ease-out-soft inline-flex h-9 items-center rounded-lg border px-3.5 text-[0.875rem] transition-colors duration-150"
          >
            Today
          </Link>

          <div className="flex items-center gap-1">
            <Link
              href={previousHref}
              aria-label="Previous month"
              className="border-line-strong text-muted hover:text-text hover:bg-surface-raised ease-out-soft inline-flex size-9 items-center justify-center rounded-lg border transition-colors duration-150"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </Link>
            <Link
              href={nextHref}
              aria-label="Next month"
              className="border-line-strong text-muted hover:text-text hover:bg-surface-raised ease-out-soft inline-flex size-9 items-center justify-center rounded-lg border transition-colors duration-150"
            >
              <ChevronRight className="size-4" aria-hidden="true" />
            </Link>
          </div>

          <CalendarMonthPicker
            month={month}
            monthLabel={monthLabel}
            pickerYear={pickerYear}
            href={href}
          />
        </div>
      </div>
    </header>
  );
}
