import { SkeletonLine } from "@/components/ui/FormSkeleton";

/** The brief's footprint: a heading, the page of sentences, and the coach's signature beside it. */
export default function CoachBriefLoading() {
  return (
    <div data-route-loading="Coaching brief" role="status" aria-live="polite" className="mx-auto w-full max-w-[75rem] pt-6 lg:pt-10">
      <span className="sr-only">Loading…</span>
      <div aria-hidden="true" className="motion-safe:animate-pulse">
        <div className="mt-4 grid gap-10 lg:mt-8 lg:grid-cols-[minmax(0,1fr)_19rem] xl:grid-cols-[minmax(0,1fr)_21rem] xl:gap-16">
          <div>
            <SkeletonLine className="h-11 w-72" />
            <SkeletonLine className="mt-4 h-4 w-96 max-w-full" />
            <SkeletonLine className="mt-8 h-[26rem] max-w-[44rem] rounded-3xl" />
          </div>
          <div className="lg:pt-24">
            <SkeletonLine className="size-[88px] rounded-full" />
            <SkeletonLine className="mt-5 h-8 w-56" />
            <SkeletonLine className="mt-8 h-16 w-full" />
            <SkeletonLine className="mt-6 h-12 w-full rounded-full" />
          </div>
        </div>
      </div>
    </div>
  );
}
