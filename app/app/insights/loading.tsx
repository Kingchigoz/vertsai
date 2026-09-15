import { SectionLabel } from "@/components/ui/SectionLabel";
import { SkeletonLine } from "@/components/ui/FormSkeleton";

/**
 * Insights, while the evidence is being read.
 *
 * ─── Why this route in particular ──────────────────────────────────────────────────
 *
 * A dynamic route has nothing to prefetch without a loading boundary — Next prefetches down
 * to the nearest one — and a cache miss here costs a page of trades, a batched read of their
 * reviews and a count. With this in place the masthead and the register's footprint are
 * already in the browser when a trader arrives or moves between chapters, and only the
 * evidence is still on its way.
 *
 * ─── What is real, and what is stood in for ────────────────────────────────────────
 *
 * The masthead is real, word for word, so nothing in it moves when the page resolves. So is
 * the register's shape: five cells at the same size, in the same grid, on the same rule, so
 * the navigation does not jump under the cursor of somebody who is mid-click. What is stood
 * in for is only what genuinely is not known — the figures, and whatever fills the room.
 *
 * Nothing stands in for a particular chapter's contents. Which room is about to open depends
 * on the account, and drawing one room's shape before another resolves would make four
 * chapters out of five settle by rearranging themselves.
 */
export default function LoadingInsights() {
  return (
    <div className="mx-auto w-full max-w-[82rem] pb-24" role="status" aria-live="polite">
      <span className="sr-only">Reading the evidence for this account…</span>

      <header className="flex flex-col gap-8 pt-12 sm:flex-row sm:items-start sm:justify-between sm:gap-10 lg:pt-14">
        <div className="min-w-0">
          <SectionLabel as="p">Insights</SectionLabel>
          <h1 className="mt-5 max-w-[22ch] text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-light tracking-[-0.032em] text-balance">
            The trader your record describes
          </h1>
        </div>

        {/* The picker's own footprint: the h-10 control and the line beneath it. */}
        <div className="shrink-0 sm:text-right" aria-hidden="true">
          <div className="flex items-center gap-3 sm:justify-end">
            <SkeletonLine className="h-[0.6875rem] w-14" />
            <div className="border-line bg-surface/40 h-10 w-44 rounded-xl border" />
          </div>
          <div className="mt-3 flex h-[1.3rem] items-center sm:justify-end">
            <SkeletonLine className="h-3 w-40" />
          </div>
        </div>
      </header>

      {/*
       * The register's own shape, at its own size, so the navigation cannot jump under the
       * cursor of somebody mid-click — including the primary chapter's row, which is a
       * different object from the four beneath it.
       */}
      {/* The register's own grid, at its own size, so the navigation cannot jump. */}
      <div
        className="mt-8 grid grid-cols-2 gap-2 motion-safe:animate-pulse sm:grid-cols-3 lg:grid-cols-5"
        aria-hidden="true"
      >
        {[0, 1, 2, 3, 4].map((cell) => (
          <div key={cell} className="rounded-xl border border-transparent px-4 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="bg-line-strong size-1.5 shrink-0 rounded-full" />
              <SkeletonLine className="h-[0.6875rem] w-full max-w-[7rem]" />
            </div>
            <SkeletonLine className="mt-3 h-3 w-20" />
          </div>
        ))}
      </div>

      <div
        className="border-line mt-10 border-t pt-10 motion-safe:animate-pulse sm:mt-12 sm:pt-12"
        aria-hidden="true"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-10">
          <SkeletonLine className="h-6 w-44" />
          <SkeletonLine className="h-3 w-full max-w-[26rem]" />
        </div>

        <div className="mt-12 grid gap-4 xl:grid-cols-2">
          {[0, 1].map((panel) => (
            <div key={panel} className="bg-surface border-line rounded-2xl border p-6 sm:p-8">
              <SkeletonLine className="h-4 w-full max-w-[20rem]" />
              <SkeletonLine className="mt-4 h-3 w-full max-w-[16rem]" />
              <SkeletonLine className="mt-8 h-6 w-full max-w-[22rem]" />
              <div className="mt-11 flex flex-wrap gap-x-16 gap-y-8">
                {[0, 1].map((side) => (
                  <div key={side}>
                    {/* The field standing empty, in the page's own mark and spacing. */}
                    <span
                      className="grid w-fit gap-[5px]"
                      style={{ gridTemplateColumns: "repeat(6, 7px)" }}
                    >
                      {Array.from({ length: 18 }, (_, index) => (
                        <span
                          key={index}
                          className="border-line size-[7px] rounded-full border"
                        />
                      ))}
                    </span>
                    <SkeletonLine className="mt-6 h-3 w-24" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
