import { AppPage } from "@/components/layout/AppPage";

import { CARD } from "./card-styles";

/**
 * The current focus's own shape, with nothing in it (option C, FocusWorkspace): the ring and skill,
 * the goal and rule, Ask Coach and Manage; why; how it's going beside how Vertsai counts it and the
 * recent days. Same frame and grid as the page, so what arrives lands where this stood.
 */
export function DevelopmentSkeleton() {
  /* A slow breath, not a shimmer: the page is reading, and nothing here should look busy. */
  const bar = "bg-surface-raised block rounded-md motion-safe:animate-pulse";
  return (
    <AppPage className="py-6">
      <div aria-hidden="true" className="flex flex-col gap-7">
        <div className="flex flex-wrap items-start justify-between gap-x-10 gap-y-5">
          <div className="max-w-4xl min-w-0 flex-1 basis-[28rem]">
            <div className="flex items-center gap-5">
              <span className="border-line-strong size-[4.5rem] shrink-0 rounded-full border-[6px]" />
              <div className="min-w-0 flex-1">
                <span className={`${bar} h-10 w-56 max-w-full`} />
                <span className={`${bar} mt-3 h-4 w-48 max-w-full`} />
              </div>
            </div>
            <span className={`${bar} mt-6 h-6 w-80 max-w-full`} />
            <span className={`${bar} mt-2 h-5 w-64 max-w-full`} />
            <span className={`${bar} mt-4 h-6 w-36 rounded-full`} />
          </div>
          <div className="flex gap-2">
            <span className={`${bar} h-11 w-48 rounded-xl`} />
            <span className={`${bar} h-11 w-24 rounded-xl`} />
          </div>
        </div>
        <div className={`${CARD} p-6`}>
          <span className={`${bar} h-4 w-32`} />
          <span className={`${bar} mt-4 h-4 w-full max-w-[70ch]`} />
          <span className={`${bar} mt-2 h-4 w-3/5`} />
        </div>
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] 2xl:grid-cols-[minmax(0,1fr)_minmax(0,27rem)]">
          <div className={`${CARD} p-6 sm:p-7`}>
            <span className={`${bar} h-7 w-36 rounded-full`} />
            <div className="mt-6 flex gap-12">
              <span className={`${bar} h-20 w-28`} />
              <span className={`${bar} h-20 w-32`} />
            </div>
            <span className={`${bar} mt-7 h-16 w-full`} />
            <span className={`${bar} mt-8 h-4 w-4/5`} />
          </div>
          <div className="flex min-w-0 flex-col gap-5">
            <div className={`${CARD} p-6`}>
              <span className={`${bar} h-4 w-44`} />
              <span className={`${bar} mt-4 h-4 w-full`} />
              <span className={`${bar} mt-2 h-4 w-4/5`} />
            </div>
            <div className={`${CARD} p-6`}>
              <span className={`${bar} h-4 w-32`} />
              {[0, 1, 2, 3, 4].map((i) => (
                <span key={i} className={`${bar} mt-4 h-5 w-full`} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </AppPage>
  );
}
