import { ArrowLeft } from "lucide-react";

import { AppPage } from "@/components/layout/AppPage";
import { CARD } from "@/components/app/development/card-styles";

/* Reviewing a focus: the review's own shape (what changed, and the decision beside it from xl). Reads nothing. */
export default function Loading() {
  const bar = "bg-surface-raised block rounded-md motion-safe:animate-pulse";
  return (
    <AppPage className="py-6">
      <span role="status" aria-live="polite" className="sr-only">Loading…</span>
      <div data-route-loading="Review" aria-hidden="true" className="flex flex-col gap-7">
        {/* The page's own back link (ReviewWorkspace), so the heading row lands where the page puts it. */}
        <span className="text-muted -mb-3 -ml-1 inline-flex min-h-10 w-fit items-center gap-1.5 px-1 text-small font-medium">
          <ArrowLeft className="size-3.5" strokeWidth={2} />
          Your focus
        </span>
        <div className="flex items-center gap-5">
          <span className="border-line-strong size-[4.5rem] shrink-0 rounded-full border-[6px]" />
          <div className="min-w-0 flex-1">
            <span className={`${bar} h-4 w-28`} />
            <span className={`${bar} mt-2 h-10 w-56 max-w-full`} />
            <span className={`${bar} mt-3 h-4 w-96 max-w-full`} />
          </div>
        </div>
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,27rem)]">
          <div className={`${CARD} p-6 sm:p-7`}>
            <span className={`${bar} h-4 w-28`} />
            <span className={`${bar} mt-6 h-20 w-72 max-w-full`} />
            <span className={`${bar} mt-7 h-16 w-full`} />
            <span className={`${bar} mt-8 h-4 w-4/5`} />
          </div>
          <div className={`${CARD} p-6`}>
            <span className={`${bar} h-4 w-48`} />
            {[0, 1, 2].map((i) => (
              <span key={i} className={`${bar} mt-4 h-16 w-full rounded-xl`} />
            ))}
            <span className={`${bar} mt-5 h-12 w-full rounded-xl`} />
          </div>
        </div>
      </div>
    </AppPage>
  );
}
