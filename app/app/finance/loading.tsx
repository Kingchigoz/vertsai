import { cookies } from "next/headers";

import { FinanceMountain } from "@/components/app/finance/FinanceChrome";
import { AppPage } from "@/components/layout/AppPage";
import { SkeletonLine } from "@/components/ui/FormSkeleton";
import { THEME_COOKIE, readTheme } from "@/lib/theme";

/**
 * Finance's loading boundary, in the populated workspace's own footprint.
 *
 * Most visits land on a Finance screen with records, so this stands where that screen
 * will put things: the heading, the account and period selectors, the same five-tab row,
 * then a row of four compact figures and two rows of panels. Nothing here is user data and
 * nothing is a number. A polite status names the destination; the pulse runs only when
 * motion is welcome.
 *
 * The mountain is drawn here too, in the shell's exact geometry, so a cold visit starts its
 * download with the first paint instead of when the page streams in. The plate comes from
 * the theme cookie — the same one the root layout stamped on <html> — and nothing else is
 * read. Without a readable cookie it is left out rather than guessed, so the skeleton can
 * never show the wrong theme's mountain.
 */
export default async function FinanceLoading() {
  const theme = readTheme((await cookies()).get(THEME_COOKIE)?.value);

  return (
    <div data-route-loading="Finance" role="status" aria-live="polite" className="relative isolate -mx-5 px-5 sm:-mx-10 sm:px-10">
      {theme ? <FinanceMountain theme={theme} /> : null}
      <span className="sr-only">Loading Finance…</span>
      <AppPage>
        <div aria-hidden="true" className="motion-safe:animate-pulse">
          <div className="flex flex-col gap-4 pt-6 lg:flex-row lg:items-start lg:justify-between lg:pt-7">
            <div>
              <p className="label text-muted">Finance</p>
              <SkeletonLine className="mt-3 h-8 w-64" />
              <SkeletonLine className="mt-3 h-4 w-96 max-w-full" />
            </div>
            <div className="flex gap-2.5">
              <SkeletonLine className="h-12 w-60 rounded-xl" />
              <SkeletonLine className="hidden h-12 w-60 rounded-xl sm:block" />
            </div>
          </div>
          <div className="border-line mt-5 flex h-11 items-center gap-8 border-b">
            {[0, 1, 2, 3, 4].map((i) => (
              <SkeletonLine key={i} className="h-4 w-20" />
            ))}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <SkeletonLine key={i} className="h-[5.75rem] rounded-2xl" />
            ))}
          </div>
          <div className="mt-3 grid gap-3 lg:grid-cols-2 xl:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <SkeletonLine className="h-56 rounded-2xl lg:col-span-2 xl:col-span-1" />
            <SkeletonLine className="h-56 rounded-2xl" />
            <SkeletonLine className="h-56 rounded-2xl" />
          </div>
          <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <SkeletonLine key={i} className="h-64 rounded-2xl" />
            ))}
          </div>
        </div>
      </AppPage>
    </div>
  );
}
