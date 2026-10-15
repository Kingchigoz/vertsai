import { ArrowLeft } from "lucide-react";

import { AppPage } from "@/components/layout/AppPage";
import { CARD } from "@/components/app/development/card-styles";

/*
 * Starting a focus: its own shape while the trades are read for the starting point (option C: the
 * steps, and "Check and start" beside them from xl), in the same frame as the page and with no
 * backdrop, so the Development workspace or first run is never drawn in front of it. Reads nothing.
 */
export default function Loading() {
  const bar = "bg-surface-raised block rounded-md motion-safe:animate-pulse";
  return (
    <AppPage className="py-6">
      <span role="status" aria-live="polite" className="sr-only">Loading…</span>
      <div data-route-loading="Start a focus" aria-hidden="true" className="flex flex-col gap-7">
        {/* The page's own back link, heading and line, so the heading lands where the page puts it. */}
        <div>
          <span className="text-muted -ml-1 inline-flex min-h-10 items-center gap-1.5 px-1 text-small font-medium">
            <ArrowLeft className="size-3.5" strokeWidth={2} />
            Development
          </span>
          <p className="text-text mt-1 text-[2rem] leading-tight font-semibold tracking-[-0.02em]">Start a focus</p>
          <p className="text-muted mt-1 max-w-[62ch] text-[0.9375rem]">Pick one thing to work on. Nothing is saved until you confirm.</p>
        </div>
        <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,27rem)] 2xl:grid-cols-[minmax(0,58rem)_minmax(0,30rem)]">
          <div className="flex min-w-0 flex-col gap-4">
            <span className={`${bar} h-7 w-64`} />
            <span className={`${CARD} block h-28`} />
            <div className="grid gap-2.5 sm:grid-cols-2 2xl:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <span key={i} className={`${CARD} block h-36`} />
              ))}
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <span className={`${bar} h-7 w-44`} />
            <div className={`${CARD} p-6`}>
              <div className="flex items-center gap-4">
                <span className="border-line-strong size-16 shrink-0 rounded-full border-[6px]" />
                <span className={`${bar} h-8 w-40`} />
              </div>
              <span className={`${bar} mt-6 h-5 w-3/4`} />
              <span className={`${bar} mt-3 h-4 w-full`} />
              <span className={`${bar} mt-8 h-10 w-24`} />
              <span className={`${bar} mt-4 h-10 w-full`} />
              <span className={`${bar} mt-8 h-12 w-full rounded-xl`} />
            </div>
          </div>
        </div>
      </div>
    </AppPage>
  );
}
