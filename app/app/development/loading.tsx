import { SectionLabel } from "@/components/ui/SectionLabel";
import { SkeletonLine } from "@/components/ui/FormSkeleton";

/**
 * Development, while the record is being read.
 *
 * ─── Why this route has one at all ─────────────────────────────────────────────────
 *
 * Not because the read is slow — it is two flat documents, the cheapest page in the
 * product. A dynamic route has nothing to prefetch without a loading boundary, because Next
 * prefetches down to the nearest one, and this route is linked from the rail and from Home.
 * With this in place the shell is already in the browser when a trader clicks.
 *
 * ─── What is real, and what is stood in for ────────────────────────────────────────
 *
 * The eyebrow is real. Nothing else can be: the headline on this page is the trader's own
 * words when something is running and the product's argument when nothing is, and standing
 * in for one would mean the wrong sentence appearing for an instant. So the heading is a
 * measured space rather than a guess, and the instrument is drawn as its own empty shape —
 * which is what it looks like anyway before there is a reading on it.
 */
export default function LoadingDevelopment() {
  return (
    <div className="mx-auto w-full max-w-[72rem] pb-24" role="status" aria-live="polite">
      <span className="sr-only">Reading what you are working on…</span>

      <header className="pt-12 lg:pt-14" aria-hidden="true">
        <SectionLabel as="p">Development</SectionLabel>

        <div className="motion-safe:animate-pulse">
          <SkeletonLine className="mt-7 h-7 w-full max-w-[26rem]" />
          <SkeletonLine className="mt-4 h-3 w-full max-w-[18rem]" />
        </div>
      </header>

      {/* The instrument's own footprint, so the page does not jump as it settles. */}
      <div className="border-line mt-12 border-t pt-12" aria-hidden="true">
        <div className="border-line grid overflow-hidden rounded-2xl border motion-safe:animate-pulse sm:grid-cols-2">
          <div className="bg-hero-ground flex flex-col p-6 sm:p-8">
            <SkeletonLine className="h-[0.6875rem] w-16" />
            <SkeletonLine className="mt-7 h-9 w-24" />
            <SkeletonLine className="mt-5 h-3 w-32" />
          </div>
          <div className="bg-surface border-line flex flex-col border-t p-6 sm:border-t-0 sm:border-l sm:p-8">
            <SkeletonLine className="h-[0.6875rem] w-28" />
            <SkeletonLine className="mt-7 h-9 w-24" />
            <SkeletonLine className="mt-5 h-3 w-32" />
          </div>
        </div>

        <SkeletonLine className="mt-10 h-4 w-full max-w-[30rem] motion-safe:animate-pulse" />
      </div>
    </div>
  );
}
