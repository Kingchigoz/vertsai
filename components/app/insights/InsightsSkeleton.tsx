import { AppPage } from "@/components/layout/AppPage";
import { AccountSelectPlaceholder } from "@/components/app/CalendarAccountSelect";
import { glass } from "@/components/app/trades/glass";
import { cn } from "@/lib/cn";

/**
 * The Insights workspace's own shape (redesign "the ledger", 2026-10-14), with nothing in it: the
 * title, the selector's box, the Lately strip and the two columns, so the page that arrives lands
 * where this stood. No mountain, as the page.
 */
export function InsightsSkeleton() {
  /* A slow breath, not a shimmer: the page is reading, and nothing here should look busy. */
  const bar = "bg-surface-raised block rounded-md motion-safe:animate-pulse";
  const row = (i: number) => (
    <div key={i} className={cn("px-5 py-4 sm:px-6", i > 0 && "border-line border-t")}>
      <span className={`${bar} h-3 w-32`} />
      <span className={`${bar} mt-2 h-5 w-4/5`} />
      <span className={`${bar} mt-2 h-3 w-1/2`} />
    </div>
  );
  return (
    <AppPage className="py-6">
      <div aria-hidden="true">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-text text-[clamp(1.75rem,3vw,2.25rem)] leading-tight font-semibold tracking-[-0.03em]">Insights</p>
            <span className={`${bar} mt-2 h-4 w-80 max-w-full`} />
          </div>
          <AccountSelectPlaceholder />
        </div>
        <div className={cn(glass.tile, "mt-6 overflow-hidden")}>
          <p className="text-muted border-line border-b px-5 py-3 text-small font-medium sm:px-6">Lately</p>
          <div className="grid lg:grid-cols-2">{[0].map(row)}</div>
        </div>
        <div className="mt-4 grid items-start gap-4 xl:mt-5 xl:grid-cols-2 xl:gap-5">
          {["Working for you", "Worth a look"].map((title) => (
            <div key={title} className={cn(glass.tile, "overflow-hidden")}>
              <p className={cn("border-line border-b px-5 py-3 text-small font-medium sm:px-6", title === "Working for you" ? "text-accent-ink" : "text-caution")}>{title}</p>
              {[0, 1].map(row)}
            </div>
          ))}
        </div>
      </div>
    </AppPage>
  );
}
