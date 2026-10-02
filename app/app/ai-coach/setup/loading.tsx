import { SkeletonLine } from "@/components/ui/FormSkeleton";

/**
 * Between setup stages: the shape of a stage, in the footprint it will fill. The coach and
 * the questions are not known here, so nothing is named; the portrait, heading, choices and
 * brief hold their places.
 */
export default function CoachSetupLoading() {
  return (
    <div data-route-loading="Coach setup" role="status" aria-live="polite" className="mx-auto w-full max-w-[75rem] pt-6 lg:pt-10">
      <span className="sr-only">Loading…</span>
      <div aria-hidden="true" className="motion-safe:animate-pulse">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <SkeletonLine className="size-11 rounded-full" />
            <div className="space-y-1.5">
              <SkeletonLine className="h-4 w-16" />
              <SkeletonLine className="h-3 w-28" />
            </div>
          </div>
          <SkeletonLine className="h-7 w-48 rounded-full" />
        </div>
        <SkeletonLine className="mt-6 h-12 rounded-2xl lg:hidden" />
        <div className="mt-8 grid gap-10 lg:mt-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] xl:gap-20">
          <div>
            <SkeletonLine className="h-10 w-4/5 max-w-[30rem]" />
            <SkeletonLine className="mt-4 h-6 w-56" />
            <div className="mt-10 space-y-3">
              <SkeletonLine className="h-5 w-48" />
              <div className="grid gap-2.5 sm:grid-cols-3">
                {[0, 1, 2].map((i) => (
                  <SkeletonLine key={i} className="h-14 rounded-xl" />
                ))}
              </div>
            </div>
          </div>
          <SkeletonLine className="hidden h-80 rounded-3xl lg:block" />
        </div>
      </div>
    </div>
  );
}
