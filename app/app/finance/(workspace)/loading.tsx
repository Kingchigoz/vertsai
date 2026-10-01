import { FinanceLoadingLowerRow } from "@/components/app/finance/FinanceLoadingShape";
import { SkeletonLine } from "@/components/ui/FormSkeleton";

/**
 * A tab change inside the Finance workspace: the content only.
 *
 * This boundary sits inside the (workspace) layout, so the mountain, heading, account and
 * period selectors and tab row stay exactly where they are while the next tab's figures are
 * read; only the area beneath the tabs is held by this skeleton. The figures are always read
 * fresh, so this is the honest wait for them, in the footprint they will fill. Entering
 * Finance from elsewhere shows app/app/finance/loading.tsx instead, which draws the whole
 * workspace because the shell is not there yet.
 */
export default function FinanceTabLoading() {
  return (
    <div data-route-loading="Finance content" role="status" aria-live="polite">
      <span className="sr-only">Loading…</span>
      <div aria-hidden="true" className="motion-safe:animate-pulse">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <SkeletonLine key={i} className="h-[5.75rem] rounded-2xl" />
          ))}
        </div>
        <div className="mt-3 grid gap-3 lg:grid-cols-2 xl:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <SkeletonLine className="h-56 rounded-2xl lg:col-span-2 xl:col-span-1" />
          <SkeletonLine className="h-56 rounded-2xl" />
          <SkeletonLine className="h-56 rounded-2xl" />
        </div>
        <FinanceLoadingLowerRow />
      </div>
    </div>
  );
}
