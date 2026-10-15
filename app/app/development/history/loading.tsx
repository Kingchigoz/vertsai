import { ArrowLeft } from "lucide-react";

import { AppPage } from "@/components/layout/AppPage";
import { CARD } from "@/components/app/development/card-styles";

/* Past focuses: the list's own shape. Reads nothing. */
export default function Loading() {
  return (
    <AppPage className="py-6">
      <span role="status" aria-live="polite" className="sr-only">Loading…</span>
      <div data-route-loading="Past focuses" aria-hidden="true" className="flex flex-col gap-7">
        {/* The page's own back link, heading and line, so the heading lands where the page puts it. */}
        <div>
          <span className="text-muted -ml-1 inline-flex min-h-10 items-center gap-1.5 px-1 text-small font-medium">
            <ArrowLeft className="size-3.5" strokeWidth={2} />
            Development
          </span>
          <p className="text-text mt-1 text-[2rem] leading-tight font-semibold tracking-[-0.02em]">Your past focuses</p>
          <p className="text-muted mt-1 text-[0.9375rem]">Everything you&apos;ve worked on, and how it went. Most recent first.</p>
        </div>
        <div className="flex max-w-6xl flex-col gap-3">
          {[0, 1, 2].map((i) => (
            <span key={i} className={`${CARD} block h-28`} />
          ))}
        </div>
      </div>
    </AppPage>
  );
}
