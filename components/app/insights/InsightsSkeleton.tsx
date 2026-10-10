import { AppPage } from "@/components/layout/AppPage";
import { AccountSelectPlaceholder } from "@/components/app/CalendarAccountSelect";

/**
 * The Insights workspace's own shape, with nothing in it: the title, the selector's box, the stage
 * and the discoveries beside it, so the page that arrives lands where this stood. Drawn inside
 * WorkspaceLoadingBackdrop by the loading boundary, so the mountain is there from the first frame.
 */
export function InsightsSkeleton() {
  /* A slow breath, not a shimmer: the page is reading, and nothing here should look busy. */
  const bar = "bg-surface-raised block motion-safe:animate-pulse";
  const surface = "border-line bg-surface rounded-2xl border";
  return (
    <AppPage className="py-6">
        <div aria-hidden="true" className="flex flex-col gap-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-text text-[2rem] leading-tight font-semibold tracking-[-0.02em]">Insights</p>
              <span className={`${bar} rounded-md mt-2 h-4 w-80 max-w-full`} />
            </div>
            <AccountSelectPlaceholder />
          </div>
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem] 2xl:grid-cols-[minmax(0,1fr)_25rem]">
            <div className="@container">
            <div className={`${surface} grid overflow-hidden @5xl:grid-cols-[minmax(0,34rem)_minmax(0,1fr)]`}>
              <div className="p-6 sm:p-8">
                <span className={`${bar} h-6 w-40 rounded-full`} />
                <span className={`${bar} rounded-md mt-6 h-9 w-4/5`} />
                <span className={`${bar} rounded-md mt-3 h-9 w-3/5`} />
                <span className={`${bar} rounded-md mt-6 h-4 w-full`} />
                <span className={`${bar} rounded-md mt-2 h-4 w-5/6`} />
                <span className={`${bar} rounded-md mt-8 h-16 w-full`} />
                <span className={`${bar} mt-8 h-10 w-52 rounded-full`} />
              </div>
              <div className="border-line border-t p-6 sm:p-8 @5xl:border-t-0 @5xl:border-l">
                <div className="grid grid-cols-2 gap-8">
                  <span className={`${bar} rounded-md h-16`} />
                  <span className={`${bar} rounded-md h-16`} />
                </div>
                <span className={`${bar} rounded-md mt-8 h-48 w-full 2xl:h-60`} />
              </div>
            </div>
            </div>
            {/* The discoveries' own frame: its title row, then findings, two to a row where the real list is (tablet). */}
            <div className={surface}>
              <div className="border-line border-b px-5 py-4">
                <p className="text-text text-[0.9375rem] font-semibold">Discoveries</p>
              </div>
              <div className="grid gap-x-1 px-5 pt-5 pb-6 md:grid-cols-2 xl:grid-cols-1">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className={`flex items-start gap-3 ${i > 0 ? "mt-6" : ""} ${i === 1 ? "md:mt-0 xl:mt-6" : ""}`}>
                    <span className={`${bar} size-6 shrink-0 rounded-full`} />
                    <span className="flex-1">
                      <span className={`${bar} rounded-md h-4 w-5/6`} />
                      <span className={`${bar} rounded-md mt-2 h-3.5 w-1/3`} />
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
    </AppPage>
  );
}
