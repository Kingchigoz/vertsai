import Link from "next/link";
import { AlertTriangle, RotateCw } from "lucide-react";

import { cn } from "@/lib/cn";
import { buttonClassName } from "@/components/ui/Button";
import { SkeletonBar } from "@/components/app/trades/trades-ui";
import { resetTradesPaging, tradesContextHref, type TradesListContext } from "@/lib/trades-navigation";

/*
 * Shared constants and the list's loading and failure states. Deliberately free of client
 * code so the page can draw the skeleton while the results are still being read.
 */

export const FIELD_CLASS =
  "bg-surface border-line text-text hover:border-line-strong focus:border-line-strong h-10 rounded-lg border px-3 text-small transition-colors duration-150 ease-out-soft";

export const TAB_NAV_CLASS = "border-line -mx-1 flex items-center gap-1 overflow-x-auto border-b px-1 [scrollbar-width:none]";
export const TAB_CLASS = "ease-out-soft -mb-px border-b-2 px-3 py-2.5 text-[0.9375rem] whitespace-nowrap transition-colors duration-150";

export const VIEW_TABS = [
  { view: "log", label: "Trade Log", short: "Log" },
  { view: "open", label: "Open Positions", short: "Open" },
  { view: "closed", label: "Closed Positions", short: "Closed" },
] as const;

/** Short labels below sm so three tabs fit at 390px; the link keeps the full accessible name. */
export function TabLabel({ tab }: { tab: (typeof VIEW_TABS)[number] }) {
  return (
    <>
      <span aria-hidden="true" className="sm:hidden">{tab.short}</span>
      <span aria-hidden="true" className="max-sm:hidden">{tab.label}</span>
    </>
  );
}

export function viewTabHref(context: TradesListContext, view: TradesListContext["view"]): string {
  return tradesContextHref(view === "log" ? resetTradesPaging(context, { view: "log", status: null }) : resetTradesPaging(context, { view }));
}

/** Row heights the real list uses, so the arriving rows land where the placeholders were. */
const DESKTOP_ROW = "md:h-[3.5625rem]";
const PHONE_ROW = "h-[4.875rem]";

/**
 * The list before its trades are read: tabs, toolbar, ten rows at true height and the pager.
 * With a context the tabs are the real links, so a trader can switch view while it loads.
 */
export function TradesListSkeleton({ view = "log", context, rows = 10 }: { view?: TradesListContext["view"]; context?: TradesListContext; rows?: number }) {
  const active = context?.view ?? view;
  return (
    <div aria-busy="true" data-trades-skeleton>
      <span role="status" className="sr-only">Loading trades</span>
      <nav aria-label="Trade views" aria-hidden={context ? undefined : true} className={TAB_NAV_CLASS}>
        {VIEW_TABS.map((tab) => {
          const current = tab.view === active;
          const classes = cn(TAB_CLASS, current ? "border-accent text-text" : "border-transparent text-muted");
          return context ? (
            <Link key={tab.view} href={viewTabHref(context, tab.view)} prefetch={false} aria-label={tab.label} aria-current={current ? "page" : undefined} className={cn(classes, !current && "hover:text-text")}>
              <TabLabel tab={tab} />
            </Link>
          ) : (
            <span key={tab.view} className={classes}><TabLabel tab={tab} /></span>
          );
        })}
      </nav>

      <div className="mt-5 flex flex-wrap items-center gap-2" aria-hidden="true">
        <SkeletonBar className="h-10 w-36 rounded-lg max-md:h-11 max-md:w-28" />
        <SkeletonBar className="hidden h-10 w-32 rounded-lg md:block" />
        <SkeletonBar className="hidden h-10 w-32 rounded-lg md:block" />
        {active === "log" ? <SkeletonBar className="hidden h-10 w-32 rounded-lg md:block" /> : null}
        <SkeletonBar className="hidden h-10 w-[19.25rem] rounded-lg md:block" />
        <SkeletonBar className="ml-auto h-10 w-36 rounded-lg max-md:h-11" />
      </div>

      <div className="mt-6 md:border-line md:overflow-hidden md:rounded-2xl md:border">
        <div aria-hidden="true" className="bg-surface/40 border-line hidden h-[2.375rem] items-center gap-6 border-b px-4 md:flex">
          <SkeletonBar className="h-2.5 w-16" />
          <SkeletonBar className="h-2.5 w-20" />
          <SkeletonBar className="h-2.5 w-12" />
          <SkeletonBar className="ml-auto h-2.5 w-14" />
        </div>
        <ul aria-hidden="true" className="max-md:space-y-2 md:divide-line md:divide-y">
          {Array.from({ length: rows }, (_, index) => (
            <li key={index} className={cn("max-md:border-line flex items-center justify-between gap-6 px-4 max-md:rounded-2xl max-md:border", PHONE_ROW, DESKTOP_ROW)}>
              <div className="flex items-center gap-5">
                <SkeletonBar className="size-3.5 rounded-[4px]" />
                <div className="space-y-2">
                  <SkeletonBar className="h-3.5 w-24" />
                  <SkeletonBar className="h-3 w-16" />
                </div>
              </div>
              <SkeletonBar className="hidden h-3.5 w-40 md:block" />
              <SkeletonBar className="h-3.5 w-20" />
            </li>
          ))}
        </ul>
        <div aria-hidden="true" className="md:border-line flex items-center justify-between gap-6 px-4 py-3 md:border-t">
          <SkeletonBar className="h-4 w-28" />
          <SkeletonBar className="h-10 w-40 max-md:h-11" />
        </div>
      </div>
    </div>
  );
}

/** The list could not be read. The reason, and a real link that tries again. */
export function TradesListError({ message, retryHref }: { message: string; retryHref: string }) {
  return (
    <div role="alert" className="bg-surface border-line mt-6 flex flex-col items-start gap-4 rounded-2xl border p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
      <div className="flex items-start gap-4">
        <span className="border-line bg-bg/40 text-error mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg border">
          <AlertTriangle className="size-4" strokeWidth={1.75} aria-hidden="true" />
        </span>
        <div>
          <p className="text-body font-medium">Trades could not be loaded</p>
          <p className="text-muted mt-1 max-w-prose text-small">{message}</p>
        </div>
      </div>
      <Link href={retryHref} prefetch={false} className={buttonClassName({ variant: "secondary", size: "md", className: "shrink-0" })}>
        <RotateCw className="size-4" strokeWidth={2} aria-hidden="true" />
        Retry
      </Link>
    </div>
  );
}
