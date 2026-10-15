import { AppPage } from "@/components/layout/AppPage";
import { glass } from "@/components/app/trades/glass";

/* The same glass card the live form draws each section in. */
const TRADE_FORM_CARD = `${glass.tile} px-5 py-6 sm:px-6`;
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
      <div className="w-full max-w-[70rem] pb-4">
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

        <div role="status" aria-live="polite" className="grid grid-cols-[minmax(0,1fr)] items-start gap-8 motion-safe:animate-pulse xl:grid-cols-[13rem_minmax(0,52rem)] 2xl:gap-12">
          <div aria-hidden="true" className="hidden space-y-3 xl:block">
            {[0, 1, 2, 3].map((step) => (
              <div key={step} className="flex items-center gap-3 py-1">
                <span className="bg-surface-raised/70 block size-[1.875rem] shrink-0 rounded-full" />
                <SkeletonLine className="h-3.5 w-24" />
              </div>
            ))}
          </div>
          <div className="min-w-0 space-y-5">
          <span className="sr-only">Loading the trade editor…</span>
          <div className={TRADE_FORM_CARD}><SkeletonSection legend="w-28">
            <div className="grid gap-6 sm:grid-cols-2">
              <SkeletonField label="w-16" />
              <SkeletonField label="w-20" />
            </div>
          </SkeletonSection></div>
          <div className={TRADE_FORM_CARD}><SkeletonSection legend="w-28">
            <div className="grid gap-6 sm:grid-cols-2">
              <SkeletonField label="w-14" />
              <SkeletonField label="w-20" />
            </div>
          </SkeletonSection></div>
          <div className={TRADE_FORM_CARD}><SkeletonSection legend="w-24">
            <SkeletonLine className="h-11 w-full rounded-xl" />
            <SkeletonLine className="mt-3 h-11 w-full rounded-xl" />
          </SkeletonSection></div>
          <SkeletonActions />
          </div>
        </div>
      </div>
    </AppPage>
  );
}
