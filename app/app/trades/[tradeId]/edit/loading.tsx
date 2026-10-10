import { AppPage } from "@/components/layout/AppPage";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { SkeletonActions, SkeletonField, SkeletonLine, SkeletonSection } from "@/components/ui/FormSkeleton";

/**
 * Edit a trade, while it is still arriving: the same column, title and form geometry the
 * editor resolves to (it is the New Trade form), so nothing moves when it lands. The
 * symbol is not known yet, so the breadcrumb names the route rather than the trade.
 */
export default function TradeEditLoading() {
  return (
    <AppPage>
      <div className="w-full max-w-3xl pb-4">
        <header className="pt-12 pb-10 lg:pt-14">
          <SectionLabel as="p">
            Trades
            <span className="text-faint mx-2" aria-hidden="true">›</span>
            Edit
          </SectionLabel>
          <h1 className="mt-5 text-[clamp(1.625rem,3vw,2.25rem)] leading-[1.08] font-semibold tracking-[-0.03em]">
            Edit trade
          </h1>
          <SkeletonLine className="mt-4 h-4 w-full max-w-xl" />
        </header>

        <div role="status" aria-live="polite" className="max-w-3xl motion-safe:animate-pulse">
          <span className="sr-only">Loading the trade editor…</span>
          <SkeletonSection legend="w-28">
            <div className="grid gap-6 sm:grid-cols-2">
              <SkeletonField label="w-16" />
              <SkeletonField label="w-20" />
            </div>
          </SkeletonSection>
          <SkeletonSection legend="w-28" className="mt-10">
            <div className="grid gap-6 sm:grid-cols-2">
              <SkeletonField label="w-14" />
              <SkeletonField label="w-20" />
            </div>
          </SkeletonSection>
          <SkeletonSection legend="w-24" className="mt-10">
            <SkeletonLine className="h-11 w-full rounded-xl" />
            <SkeletonLine className="mt-3 h-11 w-full rounded-xl" />
          </SkeletonSection>
          <SkeletonActions />
        </div>
      </div>
    </AppPage>
  );
}
