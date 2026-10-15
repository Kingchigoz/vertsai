import Link from "next/link";
import { AlertTriangle, Info, RotateCw } from "lucide-react";

import { cn } from "@/lib/cn";
import { buttonClassName } from "@/components/ui/Button";
import { SkeletonBar } from "@/components/app/trades/trades-ui";
import { CARDS_CLASS, CARD_WIDE } from "@/components/app/trades/TradesSummaryParts";
import { glass } from "@/components/app/trades/glass";
import { resetTradesPaging, tradesContextHref, type TradesListContext } from "@/lib/trades-navigation";

/*
 * Shared constants and the list's loading and failure states. Deliberately free of client
 * code so the page can draw the skeleton while the results are still being read.
 */

export const FIELD_CLASS =
  "bg-surface border-line text-text hover:border-line-strong focus:border-line-strong h-10 rounded-lg border px-3 text-small transition-colors duration-150 ease-out-soft";

/* The three views are one segmented control: a glass track, the current view lifted onto it. */
export const TAB_NAV_CLASS = "bg-surface/60 shadow-[0_0_0_1px_var(--color-line)] inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-xl p-1 [scrollbar-width:none]";
export const TAB_CLASS = "ease-out-soft inline-flex h-9 items-center rounded-lg px-4 text-[0.875rem] whitespace-nowrap transition-[color,background-color,box-shadow] duration-150 max-md:h-10";
export const TAB_ON = "bg-surface-raised text-text font-medium shadow-[inset_0_1px_0_color-mix(in_oklab,var(--color-text)_8%,transparent),0_0_0_1px_var(--color-line-strong)]";
export const TAB_OFF = "text-muted hover:text-text";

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

/** Open Positions' standing note: there is no price feed, so nothing here is marked to market. */
export function OpenPositionsNote() {
  return (
    <p className="text-muted mt-5 flex items-start gap-2 text-small">
      <Info className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      Vertsai has no live price feed, so open positions show what you recorded: no current price or open profit and loss.
    </p>
  );
}

/** The summary band before it is read: the same three cards, so nothing moves when it lands. */
export function SummarySkeleton({ view }: { view: "open" | "closed" }) {
  const card = (wide?: boolean) => (
    <div className={cn(glass.tile, "px-5 py-5 sm:px-6", wide && CARD_WIDE)}>
      <SkeletonBar className="mb-5 h-4 w-44" />
      <SkeletonBar className="h-[9.5rem] w-full" />
    </div>
  );
  return (
    <section aria-label={view === "open" ? "Open positions summary" : "Closed positions summary"} aria-busy="true" className="mt-6">
      <div role="status" className="mb-3 h-[1.125rem]">
        <span className="sr-only">Loading summary</span>
        <SkeletonBar className="h-3 w-64" />
      </div>
      <div className={CARDS_CLASS}>
        {card()}
        {card()}
        {card(true)}
      </div>
    </section>
  );
}

/** Row heights the real list uses, so the arriving rows land where the placeholders were. */
const DESKTOP_ROW = "md:h-[4.0625rem]";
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
          const classes = cn(TAB_CLASS, current ? TAB_ON : "text-muted");
          return context ? (
            <Link key={tab.view} href={viewTabHref(context, tab.view)} prefetch={false} aria-label={tab.label} aria-current={current ? "page" : undefined} className={cn(classes, !current && "hover:text-text")}>
              <TabLabel tab={tab} />
            </Link>
          ) : (
            <span key={tab.view} className={classes}><TabLabel tab={tab} /></span>
          );
        })}
      </nav>

      {/* Same frame as the list: on desktop a filter rail beside the ledger. */}
      <div className="xl:grid xl:grid-cols-[15rem_minmax(0,1fr)] xl:items-start xl:gap-8 2xl:grid-cols-[16.5rem_minmax(0,1fr)] 2xl:gap-10">
      <div className="mt-5 flex flex-wrap items-center gap-2 md:rounded-2xl md:bg-surface/40 md:p-2 md:shadow-[0_0_0_1px_var(--color-line)] xl:hidden" aria-hidden="true">
        <SkeletonBar className="h-10 w-36 rounded-lg max-md:h-11 max-md:w-28" />
        <SkeletonBar className="hidden h-10 w-32 rounded-lg md:block" />
        <SkeletonBar className="hidden h-10 w-32 rounded-lg md:block" />
        {active === "log" ? <SkeletonBar className="hidden h-10 w-32 rounded-lg md:block" /> : null}
        <SkeletonBar className="hidden h-10 w-[19.25rem] rounded-lg md:block" />
        <SkeletonBar className="ml-auto h-10 w-36 rounded-lg max-md:h-11" />
      </div>
      <div aria-hidden="true" className="bg-surface/40 mt-5 hidden flex-col gap-4 rounded-2xl p-5 shadow-[0_0_0_1px_var(--color-line)] xl:flex">
        <SkeletonBar className="h-4 w-24" />
        {Array.from({ length: active === "log" ? 6 : 5 }, (_, index) => (
          <div key={index} className="space-y-1.5">
            <SkeletonBar className="h-3 w-16" />
            <SkeletonBar className="h-10 w-full rounded-lg" />
          </div>
        ))}
        <div className="border-line space-y-1.5 border-t pt-4">
          <SkeletonBar className="h-3 w-10" />
          <SkeletonBar className="h-10 w-full rounded-lg" />
        </div>
      </div>
      <div className="min-w-0 xl:pt-5 xl:[&>*:first-child]:mt-0">

      {active === "open" ? <OpenPositionsNote /> : null}
      {active !== "log" ? <SummarySkeleton view={active} /> : null}

      <div className={cn(glass.panel, "mt-6 md:overflow-hidden")}>
        <div aria-hidden="true" className="border-line hidden h-[2.75rem] items-center gap-6 border-b px-5 md:flex">
          <SkeletonBar className="h-2.5 w-16" />
          <SkeletonBar className="h-2.5 w-20" />
          <SkeletonBar className="h-2.5 w-12" />
          <SkeletonBar className="ml-auto h-2.5 w-14" />
        </div>
        <ul aria-hidden="true" className="max-md:space-y-2 md:divide-line md:divide-y">
          {Array.from({ length: rows }, (_, index) => (
            <li key={index} className={cn("flex items-center justify-between gap-6 px-4 md:px-5", PHONE_ROW, DESKTOP_ROW, glass.phoneTile)}>
              <div className="flex items-center gap-4">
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
